import { describe, it, expect, vi, afterEach } from 'vitest';
import { NexusMcpClient } from './client.js';
import { NexusMcpError } from './errors.js';

const BASE = 'https://api.westyx.dev';
const PROJECT = '11111111-1111-1111-1111-111111111111';

function clientWithKey(key: string | undefined = 'wxm_secret'): NexusMcpClient {
  return new NexusMcpClient({ baseUrl: BASE, getKey: async () => key });
}

function mockFetch(status: number, body: unknown, headers?: Record<string, string>) {
  const normalized = new Headers(headers);
  return vi.fn().mockResolvedValue({
    ok: status >= 200 && status < 300,
    status,
    statusText: 'status',
    headers: normalized,
    text: async () => (typeof body === 'string' ? body : JSON.stringify(body)),
  });
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('NexusMcpClient', () => {
  it('sends X-Nexus-API-Key, NO Host header, and the project query', async () => {
    const fetchMock = mockFetch(200, { env: 'develop', services: ['svc'] });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().listServices(PROJECT, 'develop');

    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string> }];
    expect(String(url)).toBe(`${BASE}/v1/mcp/services?project=${PROJECT}&env=develop`);
    expect(init.headers['X-Nexus-API-Key']).toBe('wxm_secret');
    expect(init.headers['Host']).toBeUndefined();
  });

  it('omits env from the query when it is undefined (backend uses personal env)', async () => {
    const fetchMock = mockFetch(200, { configs: [] });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().listConfigs(PROJECT, undefined, 'svc');

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).toContain(`project=${PROJECT}`);
    expect(String(url)).toContain('service=svc');
    expect(String(url)).not.toContain('env=');
  });

  it('throws not_authenticated (no fetch) when no key is available', async () => {
    const fetchMock = mockFetch(200, {});
    vi.stubGlobal('fetch', fetchMock);

    const absentKey: string | undefined = undefined;
    const client = new NexusMcpClient({ baseUrl: BASE, getKey: async () => absentKey });
    await expect(client.listServices(PROJECT, 'develop')).rejects.toMatchObject({
      code: 'not_authenticated',
    });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('GET /v1/mcp/projects via listProjects', async () => {
    const fetchMock = mockFetch(200, { projects: [{ project_id: PROJECT, project_name: 'P', tenant_id: 't', personal_env: 'dev-x' }] });
    vi.stubGlobal('fetch', fetchMock);

    const res = await clientWithKey().listProjects();

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).toBe(`${BASE}/v1/mcp/projects`);
    expect(res.projects[0].project_id).toBe(PROJECT);
  });

  it('maps a 403 mcp_env_not_allowed body to a NexusMcpError with that code', async () => {
    vi.stubGlobal('fetch', mockFetch(403, { error: 'mcp_env_not_allowed' }));
    const client = clientWithKey();
    await expect(client.listServices(PROJECT, 'prod')).rejects.toBeInstanceOf(NexusMcpError);
    await expect(client.listServices(PROJECT, 'prod')).rejects.toMatchObject({
      httpStatus: 403,
      code: 'mcp_env_not_allowed',
    });
  });

  it('sends confirm=true + key_echo on a reveal', async () => {
    const fetchMock = mockFetch(200, { key: 'K', value: 'v', version: 1, type: 'text', description: '', source: 'mcp' });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().getSecret(PROJECT, 'develop', 'svc', 'K', { confirm: true, keyEcho: 'K' });

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).toContain('confirm=true');
    expect(String(url)).toContain('key_echo=K');
  });

  it('getSecret without confirm sends no reveal params (metadata only)', async () => {
    const fetchMock = mockFetch(200, { key: 'K', type: 'text', latest_version: 1, version_count: 1, description: '', source: 'mcp' });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().getSecret(PROJECT, 'develop', 'svc', 'K');

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).not.toContain('confirm');
    expect(String(url)).not.toContain('key_echo');
  });

  it('returns void (empty body) for a 204 delete', async () => {
    vi.stubGlobal('fetch', mockFetch(204, ''));
    const res = await clientWithKey().deleteSecret(PROJECT, 'develop', 'svc', 'K');
    expect(res).toEqual({});
  });

  // ── setConfig ─────────────────────────────────────────────────────────────
  it('setConfig sends POST /v1/mcp/config with the correct query and body', async () => {
    const responseBody = { project: PROJECT, env: 'develop', service: 'svc', key: 'MY_KEY' };
    const fetchMock = mockFetch(200, responseBody);
    vi.stubGlobal('fetch', fetchMock);

    const res = await clientWithKey().setConfig(PROJECT, 'develop', 'svc', 'MY_KEY', { value: 42, description: 'answer' });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string>; body: string }];
    expect(String(url)).toBe(`${BASE}/v1/mcp/config?project=${PROJECT}&env=develop&service=svc&key=MY_KEY`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ value: 42, description: 'answer' });
    expect(res).toEqual(responseBody);
  });

  it('setConfig omits env from the query when undefined', async () => {
    const fetchMock = mockFetch(200, { project: PROJECT, env: 'dev-x', service: 'svc', key: 'K' });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().setConfig(PROJECT, undefined, 'svc', 'K', { value: 'v' });

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).toContain(`project=${PROJECT}`);
    expect(String(url)).not.toContain('env=');
  });

  // ── deleteConfig ──────────────────────────────────────────────────────────
  it('deleteConfig sends DELETE /v1/mcp/config with the correct query', async () => {
    const fetchMock = mockFetch(204, '');
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().deleteConfig(PROJECT, 'develop', 'svc', 'MY_KEY');

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(`${BASE}/v1/mcp/config?project=${PROJECT}&env=develop&service=svc&key=MY_KEY`);
    expect(init.method).toBe('DELETE');
  });

  it('deleteConfig omits env from the query when undefined', async () => {
    const fetchMock = mockFetch(204, '');
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().deleteConfig(PROJECT, undefined, 'svc', 'K');

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).not.toContain('env=');
  });

  // ── setFlag ───────────────────────────────────────────────────────────────
  it('setFlag sends POST /v1/mcp/flag with the correct query and body', async () => {
    const responseBody = { project: PROJECT, env: 'develop', service: 'svc', key: 'my-flag' };
    const fetchMock = mockFetch(200, responseBody);
    vi.stubGlobal('fetch', fetchMock);

    const res = await clientWithKey().setFlag(PROJECT, 'develop', 'svc', 'my-flag', {
      name: 'My Flag',
      description: 'desc',
      is_enabled: true,
    });

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit & { headers: Record<string, string>; body: string }];
    expect(String(url)).toBe(`${BASE}/v1/mcp/flag?project=${PROJECT}&env=develop&service=svc&key=my-flag`);
    expect(init.method).toBe('POST');
    expect(JSON.parse(init.body)).toEqual({ name: 'My Flag', description: 'desc', is_enabled: true });
    expect(res).toEqual(responseBody);
  });

  it('setFlag omits env from the query when undefined', async () => {
    const fetchMock = mockFetch(200, { project: PROJECT, env: 'dev-x', service: 'svc', key: 'f' });
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().setFlag(PROJECT, undefined, 'svc', 'f', { is_enabled: false });

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).not.toContain('env=');
  });

  // ── deleteFlag ────────────────────────────────────────────────────────────
  it('deleteFlag sends DELETE /v1/mcp/flag with the correct query', async () => {
    const fetchMock = mockFetch(204, '');
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().deleteFlag(PROJECT, 'develop', 'svc', 'my-flag');

    const [url, init] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect(String(url)).toBe(`${BASE}/v1/mcp/flag?project=${PROJECT}&env=develop&service=svc&key=my-flag`);
    expect(init.method).toBe('DELETE');
  });

  it('deleteFlag omits env from the query when undefined', async () => {
    const fetchMock = mockFetch(204, '');
    vi.stubGlobal('fetch', fetchMock);

    await clientWithKey().deleteFlag(PROJECT, undefined, 'svc', 'f');

    const [url] = fetchMock.mock.calls[0] as [URL];
    expect(String(url)).not.toContain('env=');
  });

  it('forwards Retry-After on 429 and maps 423, 410, and 402 runtime refusals', async () => {
    vi.stubGlobal('fetch', mockFetch(429, { error: 'rate_limit_exceeded' }, { 'Retry-After': '12' }));
    await expect(clientWithKey().listConfigs(PROJECT, 'develop', 'svc')).rejects.toMatchObject({
      httpStatus: 429,
      code: 'rate_limit_exceeded',
      retryAfterSeconds: 12,
    });

    vi.stubGlobal('fetch', mockFetch(423, { error: 'service_locked' }));
    await expect(clientWithKey().getConfig(PROJECT, 'develop', 'svc', 'K')).rejects.toMatchObject({
      httpStatus: 423,
      code: 'service_locked',
    });

    vi.stubGlobal('fetch', mockFetch(410, { error: 'tenant_deleted' }));
    await expect(clientWithKey().listServices(PROJECT, 'develop')).rejects.toMatchObject({
      httpStatus: 410,
      code: 'tenant_deleted',
    });

    vi.stubGlobal(
      'fetch',
      mockFetch(402, { error: 'tenant has overdue invoices; service access suspended', blocked_at: '2026-11-01T00:00:00Z' }),
    );
    await expect(clientWithKey().listServices(PROJECT, 'develop')).rejects.toMatchObject({
      httpStatus: 402,
      code: 'payment_required',
    });
  });

  it('sends X-Nexus-SDK header matching package.json version on read and write calls', async () => {
    const { createRequire } = await import('node:module');
    const pkg = createRequire(import.meta.url)('../package.json') as { version: string };
    const expected = `mcp/${pkg.version}`;

    const fetchMock = mockFetch(200, { configs: [] });
    vi.stubGlobal('fetch', fetchMock);
    await clientWithKey().listConfigs(PROJECT, 'develop', 'svc');
    const [, readInit] = fetchMock.mock.calls[0] as [URL, RequestInit];
    expect((readInit.headers as Record<string, string>)['X-Nexus-SDK']).toBe(expected);

    const writeMock = mockFetch(200, { key: 'k', version: 1 });
    vi.stubGlobal('fetch', writeMock);
    await clientWithKey().setConfig(PROJECT, 'develop', 'svc', 'k', { value: 'v' });
    const [, writeInit] = writeMock.mock.calls[0] as [URL, RequestInit];
    expect((writeInit.headers as Record<string, string>)['X-Nexus-SDK']).toBe(expected);
  });

  it('preserves integers > 2^53 verbatim in listConfigs and getConfig responses', async () => {
    const rawList =
      '{"configs":[{"key":"ui.typed_sample","description":"","source":"service","value":{"bigIntValue":9007199254740993}}]}';
    vi.stubGlobal('fetch', mockFetch(200, rawList));
    const listRes = await clientWithKey().listConfigs(PROJECT, 'develop', 'Angular Dashboard');
    expect(JSON.stringify(listRes)).toContain('"bigIntValue":9007199254740993');

    const rawSingle =
      '{"key":"ui.typed_sample","description":"","source":"service","value":{"bigIntValue":-9007199254740993}}';
    vi.stubGlobal('fetch', mockFetch(200, rawSingle));
    const singleRes = await clientWithKey().getConfig(PROJECT, 'develop', 'Angular Dashboard', 'ui.typed_sample');
    expect(JSON.stringify(singleRes)).toContain('"bigIntValue":-9007199254740993');
  });
});
