import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export function defaultEnvFilePath(): string {
  return path.join(os.homedir(), '.config', 'multi-search-mcp', '.env');
}

function resolvePath(raw: string): string {
  if (raw === '~') return os.homedir();
  if (raw.startsWith('~/')) return path.join(os.homedir(), raw.slice(2));
  return raw;
}

export function parseEnvContent(content: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    if (line.startsWith('export ')) line = line.slice('export '.length).trim();
    const eq = line.indexOf('=');
    if (eq <= 0) continue;
    const key = line.slice(0, eq).trim();
    if (!/^[A-Za-z_][A-Za-z0-9_]*$/.test(key)) continue;
    let value = line.slice(eq + 1).trim();
    if (
      (value.startsWith('"') && value.endsWith('"') && value.length >= 2) ||
      (value.startsWith("'") && value.endsWith("'") && value.length >= 2)
    ) {
      value = value.slice(1, -1);
    }
    out[key] = value;
  }
  return out;
}

/**
 * Load missing env vars from MCP_SEARCH_ENV_FILE or ~/.config/multi-search-mcp/.env.
 * Existing non-empty values in `env` always take precedence.
 */
export function loadEnvFile(env: NodeJS.ProcessEnv = process.env): string | null {
  const filePath = env.MCP_SEARCH_ENV_FILE?.trim()
    ? resolvePath(env.MCP_SEARCH_ENV_FILE.trim())
    : defaultEnvFilePath();
  if (!fs.existsSync(filePath)) return null;
  const parsed = parseEnvContent(fs.readFileSync(filePath, 'utf8'));
  for (const [key, value] of Object.entries(parsed)) {
    if (env[key] === undefined || env[key] === '') {
      env[key] = value;
    }
  }
  return filePath;
}
