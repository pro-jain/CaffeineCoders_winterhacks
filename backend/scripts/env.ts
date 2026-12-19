import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Loads key=value pairs from backend/.env into process.env without overwriting existing vars. */
export function loadLocalEnv(envPath = resolve(import.meta.dirname, '..', '.env')): void {
  if (process.env.NODE_ENV === 'production' || !existsSync(envPath)) return;
  for (const rawLine of readFileSync(envPath, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    const val = line.slice(eq + 1).trim().replace(/^(['"])(.*)\1$/, '$2');
    process.env[key] ??= val;
  }
}
