# Krikbuzz Live

Real-time mobile-first cricket match centre with WebSocket ball-by-ball streaming, gap-free reconnect replay, over predictions with live leaderboard, AI-moderated fan chat, grounded "Ask the Match" AI, and offline PWA scorecard support.

- **Live App (Vercel)**: https://krikbuzz-live-dusky.vercel.app
- **Live API & WebSocket (Render)**: https://krikbuzz-live-api-gj7a.onrender.com ([Health Check](https://krikbuzz-live-api-gj7a.onrender.com/api/health))

## Quick Setup

```bash
# 1. Install dependencies (root, server, client)
npm run install:all

# 2. Configure environment
cp .env.example .env

# 3. Run in development (API on :3001, Vite client on :5173)
npm run dev

# 4. Or build client and run unified production server on :3001
npm run build && npm start
```

## Environment Variables (`.env.example`)

| Variable | Description | Default |
|---|---|---|
| `PORT` | HTTP & WebSocket server port | `3001` |
| `JWT_SECRET` | Secret key for signing Bearer JWT tokens | dev fallback |
| `DB_PATH` | SQLite database file path | `./server/data/krikbuzz.db` |
| `REDIS_URL` | Optional Redis URL for multi-instance WS pub/sub | empty (in-memory) |
| `GEMINI_API_KEY` | Optional Gemini / OpenAI-compatible API key | empty (deterministic fallback) |
| `LLM_BASE_URL` | OpenAI-compatible LLM endpoint | Gemini OpenAI endpoint |
| `LLM_MODEL` | Model identifier | `gemini-2.0-flash` |
| `SIMULATOR_INTERVAL_MS` | Demo match ball interval in ms | `2500` |
| `CORS_ORIGIN` | Allowed CORS origin | `http://localhost:5173` |

## Test Logins

Seeded automatically on startup:

- **Admin**: `admin@krikbuzz.live` / `AdminPass123!`
- **Fan**: `fan@krikbuzz.live` / `FanPass123!`

## Running Tests

```bash
npm test
```

## Feature Status

| Requirement | Status | Notes |
|---|---|---|
| M1 Auth & Roles | Done | JWT Bearer auth, server-enforced `fan` and `admin` roles |
| M2 Live Feed & Scorecard | Done | Sequenced deliveries, legal-ball overs, CRR, batter/bowler tables |
| M3 Realtime & Replay | Done | `/ws?matchId=<id>&since=<seq>` ordered replay + buffer deduplication |
| M4 Predictions & Leaderboard | Done | `0-5`, `6-10`, `11+` buckets, over-start locking, 10/3/0 scoring |
| M5 Fan Chat | Done | Realtime broadcast, 5 msgs/10s rate limit (429), AI moderation (422) |
| M6 AI Commentary & Ask | Done | Non-blocking ball commentary + strictly grounded match Q&A |
| M7 Product Quality | Done | Mobile-first responsive UI, loading/empty/error states, ARIA labels |
| G1 Redis Pub/Sub Scaling | Done | `ioredis` Pub/Sub adapter when `REDIS_URL` is set |
| G2 AI Innings Summary | Done | 3-highlight summary emitted at innings end |
| Bonus: Wicket Push Alerts | Done | Browser Notification toggle for wicket deliveries |
| Bonus: PWA Offline Scorecard | Done | `manifest.webmanifest`, `sw.js`, and `localStorage` scorecard cache |
| Bonus: Voice Ask the Match | Done | Web Speech API mic input + speech synthesis answer readout |

## AI Usage Log

- **Commentary Generation**: Non-blocking commentary generated synchronously from ball data, optionally enriched asynchronously via LLM (`generateAICommentaryAsync`) without delaying WebSocket fan-out.
- **Chat Moderation**: Regex toxicity pre-filter combined with optional LLM `"ALLOW"`/`"BLOCK"` classifier returning HTTP `422` on violations.
- **Ask the Match**: Grounded strictly in live SQLite-derived match JSON (`getMatchSnapshot`), refusing out-of-scope questions.
- **Development Assistance**: Used AI coding assistant to scaffold boilerplate, design tests, and review edge cases; all contract behavior verified via automated tests.
