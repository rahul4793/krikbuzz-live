import { DatabaseSync } from 'node:sqlite';
import fs from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { config } from '../config.js';

export function createDatabase(dbPath = config.dbPath) {
  if (dbPath !== ':memory:') {
    fs.mkdirSync(path.dirname(dbPath), { recursive: true });
  }

  const db = new DatabaseSync(dbPath);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA foreign_keys = ON;

    CREATE TABLE IF NOT EXISTS users (
      id TEXT PRIMARY KEY,
      email TEXT UNIQUE NOT NULL,
      name TEXT NOT NULL,
      password_hash TEXT NOT NULL,
      role TEXT NOT NULL CHECK(role IN ('fan', 'admin')) DEFAULT 'fan',
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS matches (
      id TEXT PRIMARY KEY,
      title TEXT NOT NULL,
      team_a TEXT NOT NULL,
      team_b TEXT NOT NULL,
      team_a_short TEXT NOT NULL,
      team_b_short TEXT NOT NULL,
      venue TEXT NOT NULL,
      format TEXT NOT NULL DEFAULT 'T5',
      total_overs INTEGER NOT NULL DEFAULT 5,
      status TEXT NOT NULL CHECK(status IN ('upcoming', 'live', 'innings_break', 'completed')) DEFAULT 'live',
      current_innings INTEGER NOT NULL DEFAULT 1,
      batting_team TEXT NOT NULL,
      bowling_team TEXT NOT NULL,
      target INTEGER,
      result_text TEXT,
      innings1_summary TEXT,
      innings2_summary TEXT,
      created_at TEXT NOT NULL
    );

    CREATE TABLE IF NOT EXISTS balls (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      seq INTEGER NOT NULL,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      ball_in_over INTEGER NOT NULL,
      batsman TEXT NOT NULL,
      non_striker TEXT NOT NULL,
      bowler TEXT NOT NULL,
      runs_batsman INTEGER NOT NULL DEFAULT 0,
      extras INTEGER NOT NULL DEFAULT 0,
      extra_type TEXT,
      is_legal INTEGER NOT NULL DEFAULT 1,
      is_wicket INTEGER NOT NULL DEFAULT 0,
      wicket_type TEXT,
      dismissed_batsman TEXT,
      total_runs INTEGER NOT NULL,
      total_wickets INTEGER NOT NULL,
      legal_balls_innings INTEGER NOT NULL,
      commentary TEXT NOT NULL,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, seq)
    );

    CREATE INDEX IF NOT EXISTS idx_balls_match_seq ON balls(match_id, seq);
    CREATE INDEX IF NOT EXISTS idx_balls_match_innings_over ON balls(match_id, innings, over_num);

    CREATE TABLE IF NOT EXISTS predictions (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      innings INTEGER NOT NULL,
      over_num INTEGER NOT NULL,
      bucket TEXT NOT NULL CHECK(bucket IN ('0-5', '6-10', '11+')),
      actual_runs INTEGER,
      actual_bucket TEXT,
      points INTEGER NOT NULL DEFAULT 0,
      scored INTEGER NOT NULL DEFAULT 0,
      created_at TEXT NOT NULL,
      UNIQUE(match_id, user_id, innings, over_num)
    );

    CREATE TABLE IF NOT EXISTS chat_messages (
      id INTEGER PRIMARY KEY AUTOINCREMENT,
      match_id TEXT NOT NULL REFERENCES matches(id) ON DELETE CASCADE,
      user_id TEXT NOT NULL REFERENCES users(id) ON DELETE CASCADE,
      user_name TEXT NOT NULL,
      user_role TEXT NOT NULL,
      text TEXT NOT NULL,
      created_at TEXT NOT NULL
    );

    CREATE INDEX IF NOT EXISTS idx_chat_match_id ON chat_messages(match_id, id DESC);
  `);

  seedDefaults(db);
  return db;
}

function seedDefaults(db) {
  const now = new Date().toISOString();

  const existingMatch = db.prepare('SELECT id FROM matches WHERE id = ?').get('demo');
  if (!existingMatch) {
    db.prepare(`
      INSERT INTO matches (
        id, title, team_a, team_b, team_a_short, team_b_short,
        venue, format, total_overs, status, current_innings,
        batting_team, bowling_team, created_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(
      'demo',
      'Mumbai Mavericks vs Bengaluru Blazers',
      'Mumbai Mavericks',
      'Bengaluru Blazers',
      'MUM',
      'BLR',
      'Wankhede Stadium, Mumbai',
      'T5 Blitz',
      5,
      'live',
      1,
      'Mumbai Mavericks',
      'Bengaluru Blazers',
      now
    );
  }

  const seedUsers = [
    {
      id: 'user-admin-demo',
      email: 'admin@krikbuzz.live',
      name: 'Match Referee',
      password: 'AdminPass123!',
      role: 'admin'
    },
    {
      id: 'user-fan-demo',
      email: 'fan@krikbuzz.live',
      name: 'Aarav Sharma',
      password: 'FanPass123!',
      role: 'fan'
    }
  ];

  const findUser = db.prepare('SELECT id FROM users WHERE email = ?');
  const insertUser = db.prepare(`
    INSERT INTO users (id, email, name, password_hash, role, created_at)
    VALUES (?, ?, ?, ?, ?, ?)
  `);

  for (const u of seedUsers) {
    if (!findUser.get(u.email)) {
      const hash = bcrypt.hashSync(u.password, 10);
      insertUser.run(u.id, u.email, u.name, hash, u.role, now);
    }
  }
}
