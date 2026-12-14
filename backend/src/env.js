// Loads settings before any other module reads process.env, whichever folder the server starts from.
// Order of priority (first wins):
//   1. real environment variables (Render dashboard, your terminal)
//   2. backend/.env.local  - your private keys, never pushed to GitHub
//   3. backend/.env        - shared defaults, pushed to GitHub, no secrets
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import dotenv from 'dotenv';

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
dotenv.config({ path: path.join(dir, '.env.local'), quiet: true });
dotenv.config({ path: path.join(dir, '.env'), quiet: true });
