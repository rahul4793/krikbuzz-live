import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
dotenv.config({ path: path.resolve(__dirname, '../../.env') });

export const config = {
  port: Number(process.env.PORT || 3001),
  jwtSecret: process.env.JWT_SECRET || 'krikbuzz-dev-secret-change-in-prod',
  dbPath: process.env.DB_PATH || path.resolve(__dirname, '../../server/data/krikbuzz.db'),
  redisUrl: process.env.REDIS_URL || '',
  llmApiKey: process.env.GEMINI_API_KEY || process.env.LLM_API_KEY || '',
  llmBaseUrl: (process.env.LLM_BASE_URL || 'https://generativelanguage.googleapis.com/v1beta/openai').replace(/\/$/, ''),
  llmModel: process.env.LLM_MODEL || 'gemini-2.0-flash',
  simulatorIntervalMs: Number(process.env.SIMULATOR_INTERVAL_MS || 2500),
  corsOrigin: process.env.CORS_ORIGIN || 'https://krikbuzz-live-dusky.vercel.app'
};
