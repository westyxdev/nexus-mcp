import { describe, it, expect, vi } from 'vitest';
import { registerReadTools } from './read.js';
import { NexusMcpError } from '../errors.js';

const PROJECT = '11111111-1111-1111-1111-111111111111';
const byName = (a: string, b: string): number => a.localeCompare(b);

interface Registered {
  config: { description?: string; annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } };
  handler: (args: Record<string, string>) => Promise<{ isError?: boolean; content: { text: string }[] }>;
}

function collectTools(client: unknown): Map<string, Registered> {
  const tools = new Map<string, Registered>();
  const server = {
    registerTool: (name: string, config: Registered['config'], handler: Registered['handler']) =>
      tools.set(name, { config, handler }),
  };
  registerReadTools(server as never, client as never);
  return tools;
}

function tool(tools: Map<string, Registered>, name: string): Registered {
  const t = tools.get(name);
  if (!t) throw new Error(`tool not registered: ${name}`);
  return t;
}

describe('registerReadTools', () => {
  it('registers the six read-only tools, all with readOnlyHint', () => {
    const tools = collectTools({});
    expect([...tools.keys()].sort(byName)).toEqual(
      ['get_config', 'get_flag', 'list_configs', 'list_flags', 'list_secrets', 'list_services'].sort(byName),
    );
    for (const { config } of tools.values()) {
      expect(config.annotations?.readOnlyHint).toBe(true);
      expect(config.annotations?.destructiveHint).toBeUndefined();
    }
  });

  it('list_services resolves the explicit project and forwards env', async () => {
    const client = { listServices: vi.fn().mockResolvedValue({ env: 'develop', services: ['a'] }) };
    const res = await tool(collectTools(client), 'list_services').handler({ project: PROJECT, env: 'develop' });
    expect(client.listServices).toHaveBeenCalledWith(PROJECT, 'develop');
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain('services');
  });

  it('omits env (undefined) when not given - backend defaults to personal env', async () => {
    const client = { listConfigs: vi.fn().mockResolvedValue({ configs: [] }) };
    await tool(collectTools(client), 'list_configs').handler({ project: PROJECT, service: 'svc' });
    expect(client.listConfigs).toHaveBeenCalledWith(PROJECT, undefined, 'svc');
  });

  it('returns project_unresolved when no project arg and no .nexus-mcp.json', async () => {
    const client = { listServices: vi.fn() };
    // No project arg; resolveProject walks the real cwd (no .nexus-mcp.json here) -> unresolved.
    const res = await tool(collectTools(client), 'list_services').handler({ env: 'develop' });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/project/i);
    expect(client.listServices).not.toHaveBeenCalled();
  });

  it('translates a NexusMcpError into an isError tool result', async () => {
    const client = {
      listConfigs: vi.fn().mockRejectedValue(new NexusMcpError(403, 'mcp_env_not_allowed', 'x')),
    };
    const res = await tool(collectTools(client), 'list_configs').handler({
      project: PROJECT,
      env: 'prod',
      service: 'svc',
    });
    expect(res.isError).toBe(true);
    expect(res.content[0].text).toMatch(/environment/i);
  });

  it('list_secrets calls only the metadata path', async () => {
    const client = { listSecrets: vi.fn().mockResolvedValue({ secrets: [] }) };
    await tool(collectTools(client), 'list_secrets').handler({ project: PROJECT, env: 'develop', service: 'svc' });
    expect(client.listSecrets).toHaveBeenCalledWith(PROJECT, 'develop', 'svc');
  });

  it('list_secrets passes not_set through and explains it in the description', async () => {
    const payload = { secrets: [{ key: 'DB_PASSWORD', type: 'text', latest_version: 0, version_count: 0, not_set: true }] };
    const client = { listSecrets: vi.fn().mockResolvedValue(payload) };
    const registered = tool(collectTools(client), 'list_secrets');

    const res = await registered.handler({ project: PROJECT, env: 'develop', service: 'svc' });
    expect(res.content[0].text).toContain('"not_set": true');
    expect(registered.config.description).toContain('not_set: true');
  });
});
