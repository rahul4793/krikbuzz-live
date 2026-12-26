import http from 'node:http';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import express from 'express';
import cors from 'cors';
import { config } from './config.js';
import { createDatabase } from './db/database.js';
import { createPubSub } from './realtime/pubsub.js';
import { attachWebSocketHub } from './realtime/wsHub.js';
import { MatchSimulator } from './simulator/matchSimulator.js';
import { createAuthRouter } from './routes/authRoutes.js';
import { createMatchRouter } from './routes/matchRoutes.js';

const __dirname = path.dirname(fileURLToPath(import.meta.url));

export function createApp({
  dbPath = config.dbPath,
  redisUrl = config.redisUrl,
  simulatorIntervalMs = config.simulatorIntervalMs,
  autoStartDemo = true
} = {}) {
  const db = createDatabase(dbPath);
  const pubsub = createPubSub(redisUrl);
  const app = express();
  const server = http.createServer(app);

  app.use(cors({ origin: config.corsOrigin }));
  app.use(express.json());

  const wsHub = attachWebSocketHub({ server, db, pubsub });
  const simulator = new MatchSimulator({ db, wsHub, intervalMs: simulatorIntervalMs });

  app.get('/api/health', (req, res) => {
    res.json({ status: 'ok', pubsub: pubsub.mode });
  });

  app.use('/api/auth', createAuthRouter(db));
  app.use('/api/matches', createMatchRouter({ db, wsHub, simulator }));

  const clientDist = path.resolve(__dirname, '../../client/dist');
  if (fs.existsSync(clientDist)) {
    app.use(express.static(clientDist));
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api') || req.path.startsWith('/ws')) {
        return next();
      }
      return res.sendFile(path.join(clientDist, 'index.html'));
    });
  }

  if (autoStartDemo) {
    simulator.startDemoLoop();
  }

  async function close() {
    simulator.stopDemoLoop();
    for (const client of wsHub.wss.clients) {
      client.terminate();
    }
    wsHub.wss.close();
    await pubsub.close();
    await new Promise((resolve) => server.close(resolve));
    db.close();
  }

  return { app, server, db, pubsub, wsHub, simulator, close };
}
