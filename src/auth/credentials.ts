import { promises as fs } from 'node:fs';
import type { NexusEnv } from '../config.js';
import { configDir, credentialsFile } from '../paths.js';

/** On-disk credential store, one MCP key per environment. No KC tokens, ever. */
interface Stored {
  prod?: { apiKey: string };
  dev?: { apiKey: string };
}

async function readStore(): Promise<Stored> {
  try {
    return JSON.parse(await fs.readFile(credentialsFile(), 'utf8')) as Stored;
  } catch {
    return {}; // missing/unreadable/corrupt -> treat as empty
  }
}

async function writeStore(store: Stored): Promise<void> {
  await fs.mkdir(configDir(), { recursive: true });
  // Write with 0600 from the start, then chmod best-effort (Windows ignores mode).
  await fs.writeFile(credentialsFile(), JSON.stringify(store, null, 2), { mode: 0o600 });
  await fs.chmod(credentialsFile(), 0o600).catch(() => {});
}

/** Resolves the active MCP key (`NEXUS_MCP_KEY` overrides the stored credential file). */
export async function loadKey(env: NexusEnv): Promise<string | undefined> {
  const fromEnv = process.env.NEXUS_MCP_KEY?.trim();
  if (fromEnv) return fromEnv;
  return (await readStore())[env]?.apiKey;
}

/** Persists the MCP key for an env (creating the store, 0600, if needed). */
export async function saveKey(env: NexusEnv, apiKey: string): Promise<void> {
  const store = await readStore();
  store[env] = { apiKey };
  await writeStore(store);
}

/** Removes the stored key for an env. The `NEXUS_MCP_KEY` env var is untouched. */
export async function clearKey(env: NexusEnv): Promise<void> {
  const store = await readStore();
  if (store[env] === undefined) return;
  delete store[env];
  await writeStore(store);
}
