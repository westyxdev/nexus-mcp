import { describe, it, expect, vi } from 'vitest';
import { registerWriteTools } from './write.js';
import { NexusMcpError } from '../errors.js';

const PROJECT = '11111111-1111-1111-1111-111111111111';
const byName = (a: string, b: string): number => a.localeCompare(b);

interface Registered {
  config: { description?: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
  handler: (args: Record<string, unknown>) => Promise<{ isError?: boolean; content: { text: string }[] }>;
}

function collectTools(client: unknown): Map<string, Registered> {
  const tools = new Map<string, Registered>();
  const server = {
    registerTool: (name: string, config: Registered['config'], handler: Registered['handler']) =>
      tools.set(name, { config, handler }),
  };
  registerWriteTools(server as never, client as never);
  return tools;
}

function tool(tools: Map<string, Registered>, name: string): Registered {
  const t = tools.get(name);
  if (!t) throw new Error(`tool not registered: ${name}`);
  return t;
}

describe('registerWriteTools', () => {
  it('registers all seven write tools - all destructiveHint, not readOnly', () => {
    const tools = collectTools({});
    const expectedTools = [
      'delete_config', 'delete_flag', 'delete_secret',
      'get_secret',
      'set_config', 'set_flag', 'set_secret',
    ].sort(byName);
    expect([...tools.keys()].sort(byName)).toEqual(expectedTools);
    for (const { config } of tools.values()) {
      expect(config.annotations?.destructiveHint).toBe(true);
      expect(config.annotations?.readOnlyHint).toBe(false);
    }
  });

  it('get_secret without confirm reads metadata only', async () => {
    const client = { getSecret: vi.fn().mockResolvedValue({ key: 'K', type: 'text' }) };
    await tool(collectTools(client), 'get_secret').handler({ project: PROJECT, env: 'develop', service: 'svc', key: 'K' });
    expect(client.getSecret).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'K', undefined);
  });

  it('get_secret with confirm forwards confirm + key_echo', async () => {
    const client = { getSecret: vi.fn().mockResolvedValue({ key: 'K', value: 'v' }) };
    await tool(collectTools(client), 'get_secret').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'K',
      confirm: true,
      key_echo: 'K',
    });
    expect(client.getSecret).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'K', { confirm: true, keyEcho: 'K' });
  });

  it('get_secret surfaces a prod-forbidden reveal as an isError result', async () => {
    const client = {
      getSecret: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_reveal_prod_forbidden', 'x')),
    };
    const res = await tool(collectTools(client), 'get_secret').handler({
      project: PROJECT,
      env: 'prod',
      service: 'svc',
      key: 'K',
      confirm: true,
      key_echo: 'K',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/production/i);
  });

  it('omits env (undefined) when not given', async () => {
    const client = { setSecret: vi.fn().mockResolvedValue({ key: 'K', version: 1 }) };
    await tool(collectTools(client), 'set_secret').handler({ project: PROJECT, service: 'svc', key: 'K', value: 'v' });
    expect(client.setSecret).toHaveBeenCalledWith(PROJECT, undefined, 'svc', 'K', {
      value: 'v',
      type: 'text',
      description: undefined,
    });
  });

  it('set_secret defaults type to text and forwards the body', async () => {
    const client = { setSecret: vi.fn().mockResolvedValue({ key: 'K', version: 2 }) };
    await tool(collectTools(client), 'set_secret').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'K',
      value: 'v',
    });
    expect(client.setSecret).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'K', {
      value: 'v',
      type: 'text',
      description: undefined,
    });
  });

  it('delete_secret refuses without confirm:true and does not resolve project or call the client', async () => {
    const client = { deleteSecret: vi.fn() };
    const res = await tool(collectTools(client), 'delete_secret').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'K',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/confirm:true/i);
    expect(client.deleteSecret).not.toHaveBeenCalled();
  });

  it('delete_secret deletes when confirm:true', async () => {
    const client = { deleteSecret: vi.fn().mockResolvedValue(undefined) };
    const res = await tool(collectTools(client), 'delete_secret').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'K',
      confirm: true,
    });
    expect(client.deleteSecret).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'K');
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain('deleted');
  });

  // ── set_config ────────────────────────────────────────────────────────────
  it('set_config forwards args to the client and returns ok', async () => {
    const writeResponse = { project: PROJECT, env: 'develop', service: 'svc', key: 'MY_KEY' };
    const client = { setConfig: vi.fn().mockResolvedValue(writeResponse) };
    const res = await tool(collectTools(client), 'set_config').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'MY_KEY',
      value: { port: 3000 },
      description: 'server port',
    });
    expect(client.setConfig).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'MY_KEY', {
      value: { port: 3000 },
      description: 'server port',
    });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(res.content[0].text)).toEqual(writeResponse);
  });

  it('set_config omits env when not given', async () => {
    const client = { setConfig: vi.fn().mockResolvedValue({ project: PROJECT, env: 'dev-x', service: 'svc', key: 'K' }) };
    await tool(collectTools(client), 'set_config').handler({ project: PROJECT, service: 'svc', key: 'K', value: 1 });
    expect(client.setConfig).toHaveBeenCalledWith(PROJECT, undefined, 'svc', 'K', { value: 1, description: undefined });
  });

  it('set_config surfaces a backend error as isError', async () => {
    const client = {
      setConfig: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_write_prod_forbidden', 'mcp_write_prod_forbidden')),
    };
    const res = await tool(collectTools(client), 'set_config').handler({
      project: PROJECT, env: 'prod', service: 'svc', key: 'K', value: 'v',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/production/i);
  });

  // ── delete_config ─────────────────────────────────────────────────────────
  it('delete_config refuses without confirm:true and does not call the client', async () => {
    const client = { deleteConfig: vi.fn() };
    const res = await tool(collectTools(client), 'delete_config').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'MY_KEY',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/confirm:true/i);
    expect(client.deleteConfig).not.toHaveBeenCalled();
  });

  it('delete_config deletes when confirm:true', async () => {
    const client = { deleteConfig: vi.fn().mockResolvedValue(undefined) };
    const res = await tool(collectTools(client), 'delete_config').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'MY_KEY', confirm: true,
    });
    expect(client.deleteConfig).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'MY_KEY');
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain('deleted');
  });

  it('delete_config surfaces a backend mcp_delete_not_allowed error as isError', async () => {
    const client = {
      deleteConfig: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_delete_not_allowed', 'mcp_delete_not_allowed')),
    };
    const res = await tool(collectTools(client), 'delete_config').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'K', confirm: true,
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/personal dev env/i);
  });

  // ── set_flag ──────────────────────────────────────────────────────────────
  it('set_flag forwards args to the client and returns ok', async () => {
    const writeResponse = { project: PROJECT, env: 'develop', service: 'svc', key: 'my-flag' };
    const client = { setFlag: vi.fn().mockResolvedValue(writeResponse) };
    const res = await tool(collectTools(client), 'set_flag').handler({
      project: PROJECT,
      env: 'develop',
      service: 'svc',
      key: 'my-flag',
      name: 'My Flag',
      description: 'test flag',
      is_enabled: true,
    });
    expect(client.setFlag).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'my-flag', {
      name: 'My Flag',
      description: 'test flag',
      is_enabled: true,
    });
    expect(res.isError).toBeUndefined();
    expect(JSON.parse(res.content[0].text)).toEqual(writeResponse);
  });

  it('set_flag omits env when not given', async () => {
    const client = { setFlag: vi.fn().mockResolvedValue({ project: PROJECT, env: 'dev-x', service: 'svc', key: 'f' }) };
    await tool(collectTools(client), 'set_flag').handler({
      project: PROJECT, service: 'svc', key: 'f', is_enabled: false,
    });
    expect(client.setFlag).toHaveBeenCalledWith(PROJECT, undefined, 'svc', 'f', {
      name: undefined, description: undefined, is_enabled: false,
    });
  });

  it('set_flag surfaces a backend mcp_create_prod_forbidden error as isError', async () => {
    const client = {
      setFlag: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_create_prod_forbidden', 'mcp_create_prod_forbidden')),
    };
    const res = await tool(collectTools(client), 'set_flag').handler({
      project: PROJECT, env: 'prod', service: 'svc', key: 'f', is_enabled: true,
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/production/i);
  });

  it('set_flag surfaces an unmapped message-bearing 403 (e.g. ab_testing add-on not active) as the raw backend message', async () => {
    const rawMsg = 'ab_testing add-on not active';
    const client = {
      setFlag: vi.fn().mockRejectedValue(new NexusMcpError(403, rawMsg, rawMsg)),
    };
    const res = await tool(collectTools(client), 'set_flag').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'f', is_enabled: true,
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toBe(rawMsg);
  });

  // ── delete_flag ───────────────────────────────────────────────────────────
  it('delete_flag refuses without confirm:true and does not call the client', async () => {
    const client = { deleteFlag: vi.fn() };
    const res = await tool(collectTools(client), 'delete_flag').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'my-flag',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/confirm:true/i);
    expect(client.deleteFlag).not.toHaveBeenCalled();
  });

  it('delete_flag deletes when confirm:true', async () => {
    const client = { deleteFlag: vi.fn().mockResolvedValue(undefined) };
    const res = await tool(collectTools(client), 'delete_flag').handler({
      project: PROJECT, env: 'develop', service: 'svc', key: 'my-flag', confirm: true,
    });
    expect(client.deleteFlag).toHaveBeenCalledWith(PROJECT, 'develop', 'svc', 'my-flag');
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain('deleted');
  });

  it('delete_flag surfaces a backend mcp_delete_prod_forbidden error as isError', async () => {
    const client = {
      deleteFlag: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_delete_prod_forbidden', 'mcp_delete_prod_forbidden')),
    };
    const res = await tool(collectTools(client), 'delete_flag').handler({
      project: PROJECT, env: 'prod', service: 'svc', key: 'f', confirm: true,
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/production/i);
  });

  it('get_secret describes the not-set state', () => {
    expect(tool(collectTools({}), 'get_secret').config.description).toContain('not_set: true');
  });
});
