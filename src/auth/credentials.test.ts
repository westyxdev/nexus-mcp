import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { loadKey, saveKey, clearKey } from './credentials.js';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-mcp-cred-'));
  process.env.NEXUS_CONFIG_HOME = tmp;
  delete process.env.NEXUS_MCP_KEY;
});

afterEach(async () => {
  delete process.env.NEXUS_CONFIG_HOME;
  delete process.env.NEXUS_MCP_KEY;
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('credentials', () => {
  it('saves and loads a key per env', async () => {
    await saveKey('dev', 'wxm_dev');
    expect(await loadKey('dev')).toBe('wxm_dev');
  });

  it('namespaces by env (a dev key is not visible as prod)', async () => {
    await saveKey('dev', 'wxm_dev');
    expect(await loadKey('prod')).toBeUndefined();
  });

  it('NEXUS_MCP_KEY overrides the stored file', async () => {
    await saveKey('dev', 'wxm_stored');
    process.env.NEXUS_MCP_KEY = 'wxm_env';
    expect(await loadKey('dev')).toBe('wxm_env');
  });

  it('clearKey removes the stored key', async () => {
    await saveKey('dev', 'wxm_dev');
    await clearKey('dev');
    expect(await loadKey('dev')).toBeUndefined();
  });

  it('writes the credentials file with 0600 perms (POSIX)', async () => {
    await saveKey('dev', 'wxm_dev');
    const stat = await fs.stat(path.join(tmp, 'credentials.json'));
    if (process.platform !== 'win32') {
      expect(stat.mode & 0o777).toBe(0o600);
    }
  });

  it('loadKey returns undefined when nothing is stored', async () => {
    expect(await loadKey('dev')).toBeUndefined();
  });
});
