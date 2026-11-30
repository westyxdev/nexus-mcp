import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startDeviceAuth, pollForToken, exchangeForKey, runLogin, runLogout, resolveKcConfig, type DeviceAuth } from './login.js';
import { loadKey, saveKey } from './credentials.js';

const BASE = 'https://api.westyx.dev';

let tmp: string;

beforeEach(async () => {
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-mcp-login-'));
  process.env.NEXUS_CONFIG_HOME = tmp;
  delete process.env.NEXUS_MCP_KEY;
});

afterEach(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  delete process.env.NEXUS_CONFIG_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

function res(status: number, body: unknown) {
  return {
    ok: status >= 200 && status < 300,
    status,
    statusText: 'status',
    json: async () => body,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  };
}

const DEVICE_AUTH = {
  device_code: 'devcode',
  user_code: 'WXYZ-1234',
  verification_uri: 'https://auth.westyx.cloud/device',
  verification_uri_complete: 'https://auth.westyx.cloud/device?user_code=WXYZ-1234',
  interval: 5,
  expires_in: 600,
};

const KEY_RESPONSE = { key: 'wxm_new', prefix: 'wxm', id: 'k1', kind: 'device_login' };

describe('startDeviceAuth', () => {
  it('parses the device authorization response', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res(200, DEVICE_AUTH)));
    const da = await startDeviceAuth('dev');
    expect(da.deviceCode).toBe('devcode');
    expect(da.userCode).toBe('WXYZ-1234');
    expect(da.verificationUriComplete).toContain('user_code=');
    expect(da.interval).toBe(5);
  });

  it('maps a non-2xx device-auth response to an error', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res(400, { error: 'invalid_client' })));
    await expect(startDeviceAuth('dev')).rejects.toMatchObject({ code: 'invalid_client' });
  });
});

describe('pollForToken', () => {
  const da: DeviceAuth = { deviceCode: 'devcode', userCode: 'U', verificationUri: 'x', interval: 5, expiresIn: 600 };

  it('keeps polling on authorization_pending, then returns the token', async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(res(400, { error: 'authorization_pending' }))
      .mockResolvedValueOnce(res(200, { access_token: 'JWT123' }));
    vi.stubGlobal('fetch', fetchMock);

    const token = await pollForToken('dev', da, { pollIntervalMs: 1 });
    expect(token).toBe('JWT123');
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it('throws device_expired once the deadline passes', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(res(400, { error: 'authorization_pending' })));
    let t = 0;
    const now = (): number => {
      t += 1_000_000; // jump well past the deadline on the second call
      return t;
    };
    await expect(pollForToken('dev', da, { pollIntervalMs: 1, now })).rejects.toMatchObject({ code: 'device_expired' });
  });
});

describe('exchangeForKey', () => {
  it('POSTs the JWT as a Bearer token and returns the issued key', async () => {
    const fetchMock = vi.fn().mockResolvedValue(res(201, KEY_RESPONSE));
    vi.stubGlobal('fetch', fetchMock);

    const out = await exchangeForKey(BASE, 'JWT123', 'a label');

    expect(out.key).toBe('wxm_new');
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string> }];
    expect(String(url)).toBe(`${BASE}/v1/admin/me/mcp/keys/device`);
    expect(init.headers.Authorization).toBe('Bearer JWT123');
    expect(init.body).toContain('label');
  });
});

describe('runLogin / runLogout', () => {
  it('runs the device flow end-to-end and stores the MCP key', async () => {
    const fetchMock = vi.fn().mockImplementation((url: URL | string) => {
      const u = String(url);
      if (u.includes('/openid-connect/auth/device')) return Promise.resolve(res(200, DEVICE_AUTH));
      if (u.includes('/openid-connect/token')) return Promise.resolve(res(200, { access_token: 'JWT123' }));
      if (u.includes('/v1/admin/me/mcp/keys/device')) return Promise.resolve(res(201, KEY_RESPONSE));
      return Promise.reject(new Error(`unexpected url ${u}`));
    });
    vi.stubGlobal('fetch', fetchMock);

    const started = await runLogin('dev', BASE, { pollIntervalMs: 1 });
    expect(started.userCode).toBe('WXYZ-1234');
    expect(started.verificationUriComplete).toContain('user_code=');

    const key = await started.completion;
    expect(key.key).toBe('wxm_new');
    expect(await loadKey('dev')).toBe('wxm_new');
  });

  it('runLogout clears the stored key', async () => {
    await saveKey('dev', 'wxm_x');
    await runLogout('dev');
    expect(await loadKey('dev')).toBeUndefined();
  });

  it('resolveKcConfig discovers OIDC endpoints from /v1/version for self-hosted baseUrl', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        res(200, {
          version: 'v1.0.0',
          keycloak_issuer: 'https://sso.selfhosted.local/realms/custom/',
          oauth_client_id: 'custom-mcp',
        }),
      ),
    );
    const kc = await resolveKcConfig('prod', 'https://nexus.selfhosted.local');
    expect(kc).toEqual({
      deviceAuthUrl: 'https://sso.selfhosted.local/realms/custom/protocol/openid-connect/auth/device',
      tokenUrl: 'https://sso.selfhosted.local/realms/custom/protocol/openid-connect/token',
      clientId: 'custom-mcp',
    });
  });
});
