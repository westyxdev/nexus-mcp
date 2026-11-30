import { describe, it, expect, vi } from 'vitest';
import { registerAuthTools, type AuthDeps } from './auth.js';

const byName = (a: string, b: string): number => a.localeCompare(b);

interface Registered {
  config: { annotations?: { readOnlyHint?: boolean } };
  handler: () => Promise<{ isError?: boolean; content: { text: string }[] }>;
}

function collect(deps: AuthDeps): Map<string, Registered> {
  const tools = new Map<string, Registered>();
  const server = {
    registerTool: (name: string, config: Registered['config'], handler: Registered['handler']) =>
      tools.set(name, { config, handler }),
  };
  registerAuthTools(server as never, 'dev', 'https://api.westyx.dev', deps);
  return tools;
}

function tool(tools: Map<string, Registered>, name: string): Registered {
  const t = tools.get(name);
  if (!t) throw new Error(`tool not registered: ${name}`);
  return t;
}

describe('registerAuthTools', () => {
  it('registers nexus_login and nexus_logout', () => {
    const tools = collect({ login: vi.fn(), logout: vi.fn() });
    expect([...tools.keys()].sort(byName)).toEqual(['nexus_login', 'nexus_logout']);
  });

  it('nexus_login returns the verification URL + code (returns before the flow completes)', async () => {
    const completion = Promise.reject(new Error('boom')); // background failure must not crash the tool
    completion.catch(() => {}); // keep the test runner from flagging an unhandled rejection
    const login = vi.fn().mockResolvedValue({
      verificationUri: 'https://v',
      verificationUriComplete: 'https://v?code=ABCD',
      userCode: 'ABCD',
      expiresIn: 600,
      completion,
    });

    const res = await tool(collect({ login, logout: vi.fn() }), 'nexus_login').handler();

    expect(login).toHaveBeenCalledWith('dev', 'https://api.westyx.dev');
    expect(res.isError).toBeUndefined();
    expect(res.content[0].text).toContain('ABCD');
    expect(res.content[0].text).toContain('https://v?code=ABCD');
  });

  it('nexus_login surfaces a startup failure as an isError result', async () => {
    const login = vi.fn().mockRejectedValue(new Error('device auth unreachable'));
    const res = await tool(collect({ login, logout: vi.fn() }), 'nexus_login').handler();
    expect(res.isError).toBe(true);
  });

  it('nexus_logout calls logout and confirms', async () => {
    const logout = vi.fn().mockResolvedValue(undefined);
    const res = await tool(collect({ login: vi.fn(), logout }), 'nexus_logout').handler();
    expect(logout).toHaveBeenCalledWith('dev');
    expect(res.content[0].text).toMatch(/logged out/i);
  });
});
