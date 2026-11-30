import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { NexusMcpClient } from '../client.js';
import { ok, fail } from './result.js';

/** Registers `list_projects` for discovering accessible project UUIDs and personal dev environments. */
export function registerProjectTools(server: McpServer, client: NexusMcpClient): void {
  server.registerTool(
    'list_projects',
    {
      title: 'List projects',
      description:
        'List every Nexus project you can access via MCP (across all tenants), with each project_id (UUID) and your personal_env. Pick a project_id to put in .nexus-mcp.json or to pass as the project argument to other tools.',
      inputSchema: {},
      annotations: { readOnlyHint: true },
    },
    async () => {
      try {
        return ok(await client.listProjects());
      } catch (err) {
        return fail(err);
      }
    },
  );
}
