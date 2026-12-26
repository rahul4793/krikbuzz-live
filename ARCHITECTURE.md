# Krikbuzz Live Architecture

## System Diagram

```mermaid
flowchart LR
  Client["Mobile / Desktop PWA Client"] -->|HTTP REST + Bearer JWT| API["Express API (:3001)"]
  Client -->|WS /ws?matchId=demo&since=seq| WSHub["WebSocket Hub"]
  API --> Auth["JWT Auth & Role Guard"]
  API --> MatchSvc["Match Stats & Predictions"]
  API --> AISvc["AI Service (Commentary / Moderation / Grounded QA)"]
  Sim["Match Simulator (2.5s loop)"] --> DB[("SQLite (WAL Mode)")]
  Sim --> PubSub["Pub/Sub Bus (In-Memory or Redis)"]
  API --> DB
  API --> PubSub
  PubSub --> WSHub
  WSHub --> Client
```

## Data Model

- **`users`**: `id`, `email` (unique), `name`, `password_hash`, `role` (`fan` | `admin`), `created_at`
- **`matches`**: `id`, `title`, `team_a`, `team_b`, `total_overs`, `status`, `current_innings`, `batting_team`, `bowling_team`, `target`, `result_text`, `innings1_summary`, `innings2_summary`
- **`balls`**: `id`, `match_id`, `seq` (unique per match, strictly increasing), `innings`, `over_num`, `ball_in_over`, `batsman`, `non_striker`, `bowler`, `runs_batsman`, `extras`, `extra_type`, `is_legal`, `is_wicket`, `wicket_type`, `dismissed_batsman`, `total_runs`, `total_wickets`, `legal_balls_innings`, `commentary`
- **`predictions`**: `id`, `match_id`, `user_id`, `innings`, `over_num`, `bucket` (`0-5` | `6-10` | `11+`), `actual_runs`, `actual_bucket`, `points`, `scored` — `UNIQUE(match_id, user_id, innings, over_num)`
- **`chat_messages`**: `id`, `match_id`, `user_id`, `user_name`, `user_role`, `text`, `created_at`

## Key Design Decisions & Walkthrough Answers

### 1. How a Reconnecting Fan Gets Missed Balls Without Gaps or Duplicates
When a client connects or reconnects to `/ws?matchId=<id>&since=<seq>`:
1. The server marks the socket as `replaying = true` and registers it in the match room.
2. Any live `ball` events arriving during replay are pushed into `clientState.buffer` instead of being sent immediately.
3. The server queries `SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC` and streams every missed ball in strict sequence order, updating `lastSentSeq`.
4. The server sorts `clientState.buffer` by `seq`, sends only events with `seq > lastSentSeq`, clears the buffer, and sets `replaying = false`.
5. Live balls thereafter are sent only if `event.seq > clientState.lastSentSeq`.

### 2. How We Stop the AI from Inventing Stats
- `answerMatchQuestion` computes all match totals, batter stats, bowler figures, and recent balls directly from SQLite via `getMatchSnapshot`.
- Only that verified JSON payload is passed to the LLM with a strict system prompt forbidding extrapolation and instructing refusal (`"I cannot answer that from the stored match data."`) for unanswerable questions.
- When no LLM key is configured (or on timeout), a deterministic structured QA engine answers directly from the computed stats and refuses out-of-scope queries.
- Ball commentary is generated synchronously from the single-ball record so the live feed is never blocked by LLM latency.

### 3. What Breaks First at 100,000 Concurrent Fans (and How We Scale)
1. **Single-process WebSocket & Event Loop limits**: One Node.js process holding 100k TLS/WS sockets hits file-descriptor limits (`ulimit -n`), memory overhead (~10-20 KB/socket), and single-thread JSON serialization CPU bottlenecks. **Fix**: Terminate TLS at an L7 load balancer (Nginx/Envoy), run multiple stateless WS gateway instances connected via **Redis Pub/Sub** (already implemented in `server/src/realtime/pubsub.js`), and pre-serialize each broadcast JSON string once per room rather than per socket.
2. **SQLite write/read contention**: Under 100k fans reconnecting simultaneously (`GET /balls?since=...` + `POST /predictions`), SQLite's single-writer lock and local disk I/O would bottleneck. **Fix**: Move primary storage to **PostgreSQL** with read replicas, cache recent match balls (`seq > N`) in **Redis Sorted Sets** so reconnect replays never hit the database, and batch/async-write prediction scoring.
3. **In-memory chat rate-limiter**: The per-process `chatRateMap` wouldn't enforce limits across multiple instances. **Fix**: Move the sliding-window rate limiter to Redis (`INCR` + `EXPIRE` or Lua script).
