import { WebSocketServer, WebSocket } from 'ws';

export function attachWebSocketHub({ server, db, pubsub }) {
  const wss = new WebSocketServer({ noServer: true });
  const matchClients = new Map();
  const unsubscribers = new Map();

  function ensureMatchSubscription(matchId) {
    if (unsubscribers.has(matchId)) return;
    const channel = `match:${matchId}`;
    const unsub = pubsub.subscribe(channel, (event) => {
      const clients = matchClients.get(matchId);
      if (!clients) return;
      for (const client of clients) {
        if (client.ws.readyState !== WebSocket.OPEN) continue;
        if (event.type === 'ball') {
          if (client.replaying) {
            client.buffer.push(event);
          } else if (event.seq > client.lastSentSeq) {
            client.lastSentSeq = event.seq;
            client.ws.send(JSON.stringify(event));
          }
        } else {
          client.ws.send(JSON.stringify(event));
        }
      }
    });
    unsubscribers.set(matchId, unsub);
  }

  server.on('upgrade', (request, socket, head) => {
    const url = new URL(request.url, `http://${request.headers.host || 'localhost'}`);
    if (url.pathname !== '/ws') {
      socket.destroy();
      return;
    }

    const matchId = url.searchParams.get('matchId') || 'demo';
    const sinceRaw = url.searchParams.get('since');
    const since = sinceRaw !== null && !Number.isNaN(Number(sinceRaw)) ? Number(sinceRaw) : 0;

    wss.handleUpgrade(request, socket, head, (ws) => {
      wss.emit('connection', ws, { matchId, since });
    });
  });

  wss.on('connection', (ws, { matchId, since }) => {
    ensureMatchSubscription(matchId);

    const clientState = {
      ws,
      matchId,
      replaying: true,
      lastSentSeq: since,
      buffer: []
    };

    if (!matchClients.has(matchId)) {
      matchClients.set(matchId, new Set());
    }
    matchClients.get(matchId).add(clientState);

    const missedBalls = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(matchId, since);

    for (const ball of missedBalls) {
      if (ws.readyState !== WebSocket.OPEN) break;
      const msg = formatBallMessage(ball);
      clientState.lastSentSeq = Math.max(clientState.lastSentSeq, msg.seq);
      ws.send(JSON.stringify(msg));
    }

    clientState.buffer.sort((a, b) => a.seq - b.seq);
    for (const buffered of clientState.buffer) {
      if (ws.readyState !== WebSocket.OPEN) break;
      if (buffered.seq > clientState.lastSentSeq) {
        clientState.lastSentSeq = buffered.seq;
        ws.send(JSON.stringify(buffered));
      }
    }
    clientState.buffer = [];
    clientState.replaying = false;

    ws.on('close', () => {
      const set = matchClients.get(matchId);
      if (set) {
        set.delete(clientState);
        if (set.size === 0) {
          matchClients.delete(matchId);
          const unsub = unsubscribers.get(matchId);
          if (unsub) {
            unsub();
            unsubscribers.delete(matchId);
          }
        }
      }
    });
  });

  return {
    wss,
    async broadcast(matchId, event) {
      await pubsub.publish(`match:${matchId}`, event);
    },
    getConnectionCount(matchId) {
      return matchClients.get(matchId)?.size || 0;
    }
  };
}

export function formatBallMessage(ball) {
  return {
    type: 'ball',
    seq: ball.seq,
    matchId: ball.match_id,
    innings: ball.innings,
    over: ball.over_num,
    ballInOver: ball.ball_in_over,
    batsman: ball.batsman,
    nonStriker: ball.non_striker,
    bowler: ball.bowler,
    runsBatsman: ball.runs_batsman,
    extras: ball.extras,
    extraType: ball.extra_type,
    isLegal: Boolean(ball.is_legal),
    isWicket: Boolean(ball.is_wicket),
    wicketType: ball.wicket_type,
    dismissedBatsman: ball.dismissed_batsman,
    totalRuns: ball.total_runs,
    totalWickets: ball.total_wickets,
    legalBallsInnings: ball.legal_balls_innings,
    commentary: ball.commentary,
    createdAt: ball.created_at
  };
}
