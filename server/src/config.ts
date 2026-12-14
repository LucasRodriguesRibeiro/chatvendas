import path from 'node:path';
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
// Project root is two levels up from server/src/config.ts or server/dist/config.js
export const PROJECT_ROOT = path.resolve(__dirname, '../..');

dotenv.config({ path: path.join(PROJECT_ROOT, '.env') });

const rawDataDir = process.env.DATA_DIR || './data';
export const DATA_DIR = path.isAbsolute(rawDataDir)
  ? rawDataDir
  : path.resolve(PROJECT_ROOT, rawDataDir);

fs.mkdirSync(DATA_DIR, { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'baileys_auth'), { recursive: true });
fs.mkdirSync(path.join(DATA_DIR, 'media'), { recursive: true });

// Also load optional .env placed inside DATA_DIR (used by Windows installer)
dotenv.config({ path: path.join(DATA_DIR, '.env') });

export const CONFIG = {
  port: Number(process.env.PORT || 3001),
  adminPassword: process.env.ADMIN_PASSWORD || 'admin123',
  jwtSecret: process.env.JWT_SECRET || 'dev-secret-change-me',
  dataDir: DATA_DIR,
  dbPath: path.join(DATA_DIR, 'crm.db'),
  baileysAuthDir: path.join(DATA_DIR, 'baileys_auth'),
  mediaDir: path.join(DATA_DIR, 'media'),
  defaultGeminiKey: process.env.GEMINI_API_KEY || '',
  defaultGroqKey: process.env.GROQ_API_KEY || '',
};
