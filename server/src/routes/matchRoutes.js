import express from 'express';
import { requireAuth, requireRole } from '../middleware/auth.js';
import { getMatchSnapshot } from '../services/matchStats.js';
import { formatBallMessage } from '../realtime/wsHub.js';
import { answerMatchQuestion, moderateChatMessage } from '../services/aiService.js';

const VALID_BUCKETS = new Set(['0-5', '6-10', '11+']);

export function createMatchRouter({ db, wsHub, simulator }) {
  const router = express.Router();
  const chatRateMap = new Map();

  router.get('/', (req, res) => {
    const rows = db.prepare('SELECT id FROM matches ORDER BY created_at ASC').all();
    const matches = rows.map((r) => getMatchSnapshot(db, r.id));
    return res.json({ matches });
  });

  router.get('/:id', (req, res) => {
    const snapshot = getMatchSnapshot(db, req.params.id);
    if (!snapshot) {
      return res.status(404).json({ error: 'Match not found' });
    }
    return res.json(snapshot);
  });

  router.get('/:id/balls', (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const sinceRaw = req.query.since;
    const since = sinceRaw !== undefined && !Number.isNaN(Number(sinceRaw)) ? Number(sinceRaw) : 0;

    const rows = db
      .prepare('SELECT * FROM balls WHERE match_id = ? AND seq > ? ORDER BY seq ASC')
      .all(req.params.id, since);

    return res.json({ balls: rows.map(formatBallMessage) });
  });

  router.get('/:id/predictions', requireAuth, (req, res) => {
    const rows = db
      .prepare(
        'SELECT id, innings, over_num AS over, bucket, actual_runs AS actualRuns, actual_bucket AS actualBucket, points, scored, created_at AS createdAt FROM predictions WHERE match_id = ? AND user_id = ? ORDER BY innings ASC, over_num ASC'
      )
      .all(req.params.id, req.user.id);
    return res.json({ predictions: rows });
  });

  router.post('/:id/predictions', requireAuth, (req, res) => {
    const match = db.prepare('SELECT * FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    if (match.status === 'completed') {
      return res.status(409).json({ error: 'Match has already completed' });
    }

    const innings = Number(req.body?.innings);
    const over = Number(req.body?.over);
    const bucket = String(req.body?.bucket || '').trim();

    if (!Number.isInteger(innings) || (innings !== 1 && innings !== 2)) {
      return res.status(400).json({ error: 'innings must be 1 or 2' });
    }
    if (!Number.isInteger(over) || over < 1 || over > match.total_overs) {
      return res.status(400).json({ error: `over must be between 1 and ${match.total_overs}` });
    }
    if (!VALID_BUCKETS.has(bucket)) {
      return res.status(400).json({ error: 'bucket must be 0-5, 6-10, or 11+' });
    }

    if (innings < match.current_innings) {
      return res.status(409).json({ error: 'Predictions for a completed innings are locked' });
    }

    if (innings === match.current_innings) {
      const started = db
        .prepare('SELECT 1 FROM balls WHERE match_id = ? AND innings = ? AND over_num >= ? LIMIT 1')
        .get(match.id, innings, over);
      if (started) {
        return res.status(409).json({ error: `Over ${over} has already started and is locked` });
      }
    }

    const existing = db
      .prepare('SELECT id FROM predictions WHERE match_id = ? AND user_id = ? AND innings = ? AND over_num = ?')
      .get(match.id, req.user.id, innings, over);
    if (existing) {
      return res.status(409).json({ error: 'You already submitted a prediction for this over' });
    }

    const createdAt = new Date().toISOString();
    const info = db
      .prepare(
        'INSERT INTO predictions (match_id, user_id, innings, over_num, bucket, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(match.id, req.user.id, innings, over, bucket, createdAt);

    return res.status(201).json({
      prediction: {
        id: Number(info.lastInsertRowid),
        matchId: match.id,
        userId: req.user.id,
        innings,
        over,
        bucket,
        points: 0,
        scored: false,
        createdAt
      }
    });
  });

  router.get('/:id/leaderboard', (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const leaderboard = simulator.getLeaderboard(req.params.id);
    return res.json({ leaderboard });
  });

  router.get('/:id/chat', (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const rows = db
      .prepare(
        'SELECT id, match_id AS matchId, user_id AS userId, user_name AS userName, user_role AS userRole, text, created_at AS createdAt FROM chat_messages WHERE match_id = ? ORDER BY id DESC LIMIT 50'
      )
      .all(req.params.id);
    return res.json({ messages: rows.reverse() });
  });

  router.post('/:id/chat', requireAuth, async (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const now = Date.now();
    const key = `${req.params.id}:${req.user.id}`;
    const timestamps = (chatRateMap.get(key) || []).filter((t) => now - t < 10_000);
    if (timestamps.length >= 5) {
      chatRateMap.set(key, timestamps);
      return res.status(429).json({ error: 'Rate limit exceeded: max 5 messages per 10 seconds' });
    }

    const text = String(req.body?.text || '').trim();
    if (!text) {
      return res.status(400).json({ error: 'text is required' });
    }
    if (text.length > 400) {
      return res.status(400).json({ error: 'Message too long (max 400 chars)' });
    }

    const mod = await moderateChatMessage(text);
    if (!mod.allowed) {
      return res.status(422).json({ error: mod.reason || 'Message blocked by AI moderation' });
    }

    timestamps.push(now);
    chatRateMap.set(key, timestamps);

    const createdAt = new Date().toISOString();
    const info = db
      .prepare(
        'INSERT INTO chat_messages (match_id, user_id, user_name, user_role, text, created_at) VALUES (?, ?, ?, ?, ?, ?)'
      )
      .run(req.params.id, req.user.id, req.user.name, req.user.role, text, createdAt);

    const message = {
      id: Number(info.lastInsertRowid),
      matchId: req.params.id,
      userId: req.user.id,
      userName: req.user.name,
      userRole: req.user.role,
      text,
      createdAt
    };

    await wsHub.broadcast(req.params.id, { type: 'chat', message });
    return res.status(201).json({ message });
  });

  router.post('/:id/ask', async (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }
    const question = String(req.body?.question || '').trim();
    if (!question) {
      return res.status(400).json({ error: 'question is required' });
    }

    const result = await answerMatchQuestion(db, req.params.id, question);
    return res.json(result);
  });

  router.post('/:id/simulate', requireAuth, requireRole('admin'), async (req, res) => {
    const match = db.prepare('SELECT id FROM matches WHERE id = ?').get(req.params.id);
    if (!match) {
      return res.status(404).json({ error: 'Match not found' });
    }

    const action = String(req.body?.action || 'step');
    if (action === 'pause') {
      simulator.pausedMatches.add(req.params.id);
      return res.json({ status: 'paused', matchId: req.params.id });
    }
    if (action === 'resume') {
      simulator.pausedMatches.delete(req.params.id);
      return res.json({ status: 'resumed', matchId: req.params.id });
    }
    if (action === 'reset') {
      const snapshot = await simulator.resetMatch(req.params.id);
      return res.json({ status: 'reset', snapshot });
    }

    const result = await simulator.stepMatch(req.params.id);
    return res.json({ status: 'stepped', ...result });
  });

  return router;
}
