import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { NexusEnv } from '../config.js';
import { toolErrorText } from '../errors.js';
import { runLogin, runLogout, type LoginStarted } from '../auth/login.js';
import { fail } from './result.js';

/** Injectable login/logout dependencies for testing. */
export interface AuthDeps {
  login: typeof runLogin;
  logout: typeof runLogout;
}

const defaultDeps: AuthDeps = { login: runLogin, logout: runLogout };

/** Human-facing instructions returned by `nexus_login` (the host shows these). */
function loginMessage(env: NexusEnv, s: LoginStarted): string {
  const url = s.verificationUriComplete || s.verificationUri;
  const minutes = Math.max(1, Math.round(s.expiresIn / 60));
  return [
    `Sign in to Nexus (${env}) to authorize this MCP server:`,
    '',
    `  1. Open: ${url}`,
    `  2. Confirm the code shown is: ${s.userCode}`,
    '  3. Approve access.',
    '',
    `Your MCP key is stored automatically once you approve (you have ~${minutes} min).`,
    'After approving, run list_projects (or any tool). If it still says "not',
    'authenticated", wait a few seconds and retry - approval may be in progress.',
  ].join('\n');
}

/** Registers `nexus_login` (device flow with background completion) and `nexus_logout`. */
export function registerAuthTools(
  server: McpServer,
  env: NexusEnv,
  baseUrl: string,
  deps: AuthDeps = defaultDeps,
): void {
  server.registerTool(
    'nexus_login',
    {
      title: 'Sign in to Nexus',
      description:
        'Sign in to Nexus via your browser (Keycloak device flow) and store an MCP key on this machine. No key needs to be configured beforehand. Returns a URL + code to approve in the browser.',
      inputSchema: {},
      annotations: { readOnlyHint: false, openWorldHint: true },
    },
    async () => {
      try {
        const started = await deps.login(env, baseUrl);
        // The poll/exchange runs in the background; never let it crash the server.
        started.completion.catch((err: unknown) => {
          console.error('[westyx-nexus-mcp] nexus_login did not complete:', toolErrorText(err));
        });
        return { content: [{ type: 'text' as const, text: loginMessage(env, started) }] };
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'nexus_logout',
    {
      title: 'Sign out of Nexus',
      description:
        'Remove the stored Nexus MCP key from this machine. To fully revoke the key server-side, delete it on your Nexus profile page (User settings -> MCP keys).',
      inputSchema: {},
      annotations: { readOnlyHint: false },
    },
    async () => {
      try {
        await deps.logout(env);
        return {
          content: [
            {
              type: 'text' as const,
              text: `Logged out of Nexus (${env}). The stored MCP key was removed from this machine. To revoke it server-side, delete it on your Nexus profile page (User settings -> MCP keys).`,
            },
          ],
        };
      } catch (err) {
        return fail(err);
      }
    },
  );
}
