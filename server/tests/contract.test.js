import { describe, it, before, after } from 'node:test';
import assert from 'node:assert/strict';
import WebSocket from 'ws';
import { createApp } from '../src/app.js';

let instance;
let baseUrl;
let wsBaseUrl;
let fanToken;
let adminToken;

async function req(path, { method = 'GET', body, token } = {}) {
  const headers = {};
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  if (token) headers.Authorization = `Bearer ${token}`;
  const res = await fetch(`${baseUrl}${path}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined
  });
  const data = await res.json().catch(() => ({}));
  return { status: res.status, data };
}

function connectWs(path) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(`${wsBaseUrl}${path}`);
    ws.received = [];
    ws.on('message', (raw) => {
      try {
        ws.received.push(JSON.parse(raw.toString()));
      } catch {
        // ignore
      }
    });
    ws.once('open', () => resolve(ws));
    ws.once('error', reject);
  });
}

describe('Krikbuzz Live Contract & Integration Tests', () => {
  before(async () => {
    instance = createApp({
      dbPath: ':memory:',
      redisUrl: '',
      autoStartDemo: false
    });
    await new Promise((resolve) => {
      instance.server.listen(0, '127.0.0.1', resolve);
    });
    const { port } = instance.server.address();
    baseUrl = `http://127.0.0.1:${port}`;
    wsBaseUrl = `ws://127.0.0.1:${port}`;
  });

  after(async () => {
    await instance.close();
  });

  it('GET /api/health returns status ok', async () => {
    const res = await req('/api/health');
    assert.equal(res.status, 200);
    assert.equal(res.data.status, 'ok');
  });

  it('Auth signup, login, and server-enforced roles work', async () => {
    const signup = await req('/api/auth/signup', {
      method: 'POST',
      body: {
        email: 'rohit.fan@example.com',
        password: 'Password123!',
        name: 'Rohit Fan',
        role: 'admin'
      }
    });
    assert.equal(signup.status, 201);
    assert.ok(signup.data.token);
    assert.equal(signup.data.user.role, 'fan');
    fanToken = signup.data.token;

    const adminLogin = await req('/api/auth/login', {
      method: 'POST',
      body: { email: 'admin@krikbuzz.live', password: 'AdminPass123!' }
    });
    assert.equal(adminLogin.status, 200);
    assert.equal(adminLogin.data.user.role, 'admin');
    adminToken = adminLogin.data.token;
  });

  it('POST /api/matches/:id/simulate enforces admin role', async () => {
    const unauth = await req('/api/matches/demo/simulate', { method: 'POST' });
    assert.equal(unauth.status, 401);

    const asFan = await req('/api/matches/demo/simulate', { method: 'POST', token: fanToken });
    assert.equal(asFan.status, 403);
  });

  it('Predictions lock when over starts, prevent duplicates, and score on over completion', async () => {
    const pred1 = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '6-10' }
    });
    assert.equal(pred1.status, 201);

    const dup = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: fanToken,
      body: { innings: 1, over: 1, bucket: '0-5' }
    });
    assert.equal(dup.status, 409);

    const step1 = await req('/api/matches/demo/simulate', { method: 'POST', token: adminToken });
    assert.equal(step1.status, 200);
    assert.equal(step1.data.ball.seq, 1);

    const lockedUser = await req('/api/auth/signup', {
      method: 'POST',
      body: { email: 'late.fan@example.com', password: 'Password123!', name: 'Late Fan' }
    });
    const latePred = await req('/api/matches/demo/predictions', {
      method: 'POST',
      token: lockedUser.data.token,
      body: { innings: 1, over: 1, bucket: '0-5' }
    });
    assert.equal(latePred.status, 409);

    let safety = 0;
    while (safety < 15) {
      const snap = await req('/api/matches/demo');
      if (snap.data.scoreboard.legalBalls >= 6) break;
      await req('/api/matches/demo/simulate', { method: 'POST', token: adminToken });
      safety += 1;
    }

    const lb = await req('/api/matches/demo/leaderboard');
    assert.equal(lb.status, 200);
    assert.ok(lb.data.leaderboard.length >= 1);
  });

  it('GET /api/matches/:id/balls?since=<seq> replays missed balls in order', async () => {
    const res = await req('/api/matches/demo/balls?since=1');
    assert.equal(res.status, 200);
    assert.ok(res.data.balls.length >= 5);
    assert.equal(res.data.balls[0].seq, 2);
    for (let i = 1; i < res.data.balls.length; i++) {
      assert.ok(res.data.balls[i].seq > res.data.balls[i - 1].seq);
    }
  });

  it('WebSocket replays since=<seq> and fans out live ball to 50 clients within 1s', async () => {
    const snap = await req('/api/matches/demo');
    const latestSeq = snap.data.latestSeq;

    const replayWs = await connectWs('/ws?matchId=demo&since=1');
    await new Promise((resolve, reject) => {
      const timeout = setTimeout(() => reject(new Error('Replay timeout')), 2000);
      const check = () => {
        const balls = replayWs.received.filter((m) => m.type === 'ball');
        if (balls.length > 0 && balls[balls.length - 1].seq >= latestSeq) {
          clearTimeout(timeout);
          resolve();
        }
      };
      check();
      replayWs.on('message', check);
    });
    const replayed = replayWs.received.filter((m) => m.type === 'ball').map((m) => m.seq);
    assert.equal(replayed[0], 2);
    assert.equal(replayed[replayed.length - 1], latestSeq);
    replayWs.close();

    const clients = await Promise.all(
      Array.from({ length: 50 }, () => connectWs(`/ws?matchId=demo&since=${latestSeq}`))
    );

    const startTime = Date.now();
    const waitAll = Promise.all(
      clients.map(
        (ws) =>
          new Promise((resolve, reject) => {
            const timeout = setTimeout(() => reject(new Error('WS timeout > 1s')), 1000);
            ws.on('message', (raw) => {
              const msg = JSON.parse(raw.toString());
              if (msg.type === 'ball' && msg.seq === latestSeq + 1) {
                clearTimeout(timeout);
                resolve(msg.seq);
              }
            });
          })
      )
    );

    await req('/api/matches/demo/simulate', { method: 'POST', token: adminToken });
    const received = await waitAll;
    const elapsed = Date.now() - startTime;
    assert.equal(received.length, 50);
    assert.ok(elapsed < 1000, `Expected <1000ms fan-out, got ${elapsed}ms`);

    for (const ws of clients) ws.close();
  });

  it('Fan chat enforces AI moderation (422) and rate limit (5 per 10s -> 429)', async () => {
    const blocked = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'You are an idiot loser' }
    });
    assert.equal(blocked.status, 422);

    for (let i = 1; i <= 5; i++) {
      const ok = await req('/api/matches/demo/chat', {
        method: 'POST',
        token: fanToken,
        body: { text: `Go Mumbai! Cheer #${i}` }
      });
      assert.equal(ok.status, 201);
    }

    const limited = await req('/api/matches/demo/chat', {
      method: 'POST',
      token: fanToken,
      body: { text: 'Message #6 should be rate limited' }
    });
    assert.equal(limited.status, 429);
  });

  it('Ask the match answers from stored data and refuses unanswerable questions', async () => {
    const top = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'Who is the top scorer?' }
    });
    assert.equal(top.status, 200);
    assert.ok(top.data.answer.toLowerCase().includes('top scorer'));

    const refuse = await req('/api/matches/demo/ask', {
      method: 'POST',
      body: { question: 'What is the weather forecast in London next week?' }
    });
    assert.equal(refuse.status, 200);
    assert.ok(refuse.data.answer.toLowerCase().includes('cannot answer'));
  });
});
