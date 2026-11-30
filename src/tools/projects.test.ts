import { describe, it, expect, vi } from 'vitest';
import { registerProjectTools } from './projects.js';
import { NexusMcpError } from '../errors.js';

interface Registered {
  config: { annotations?: { readOnlyHint?: boolean } };
  handler: () => Promise<{ isError?: boolean; content: { text: string }[] }>;
}

function collect(client: unknown): Map<string, Registered> {
  const tools = new Map<string, Registered>();
  const server = {
    registerTool: (name: string, config: Registered['config'], handler: Registered['handler']) =>
      tools.set(name, { config, handler }),
  };
  registerProjectTools(server as never, client as never);
  return tools;
}

function tool(tools: Map<string, Registered>, name: string): Registered {
  const t = tools.get(name);
  if (!t) throw new Error(`tool not registered: ${name}`);
  return t;
}

describe('registerProjectTools', () => {
  it('registers list_projects (readOnly)', () => {
    const tools = collect({});
    expect([...tools.keys()]).toEqual(['list_projects']);
    expect(tool(tools, 'list_projects').config.annotations?.readOnlyHint).toBe(true);
  });

  it('list_projects returns the client result', async () => {
    const client = {
      listProjects: vi.fn().mockResolvedValue({
        projects: [{ project_id: 'p', project_name: 'P', tenant_id: 't', personal_env: 'dev-x' }],
      }),
    };
    const res = await tool(collect(client), 'list_projects').handler();
    expect(client.listProjects).toHaveBeenCalled();
    expect(res.content[0].text).toContain('project_id');
  });

  it('translates an error into an isError result', async () => {
    const client = { listProjects: vi.fn().mockRejectedValue(new NexusMcpError(401, 'unauthorized', 'x')) };
    const res = await tool(collect(client), 'list_projects').handler();
    expect(res.isError).toBe(true);
  });
});
