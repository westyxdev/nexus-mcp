#!/usr/bin/env node
// Stdio MCP server forwarding tool calls to `/v1/mcp/*` using a per-user MCP key; all scope checks are backend-enforced.
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { resolveEnv, resolveBaseUrl } from './config.js';
import { loadKey } from './auth/credentials.js';
import { NexusMcpClient } from './client.js';
import { registerAuthTools } from './tools/auth.js';
import { registerProjectTools } from './tools/projects.js';
import { registerReadTools } from './tools/read.js';
import { registerWriteTools } from './tools/write.js';
import { PACKAGE_VERSION } from './version.js';

export const SERVER_NAME = '@westyx-nexus/mcp';
export const SERVER_VERSION = PACKAGE_VERSION;

async function main(): Promise<void> {
  const env = resolveEnv();
  const baseUrl = resolveBaseUrl(env);
  // Resolve the key per request so `nexus_login` takes effect mid-session without a server restart.
  const client = new NexusMcpClient({ baseUrl, getKey: () => loadKey(env) });

  const server = new McpServer({ name: SERVER_NAME, version: SERVER_VERSION });
  registerAuthTools(server, env, baseUrl);
  registerProjectTools(server, client);
  registerReadTools(server, client);
  registerWriteTools(server, client);

  const transport = new StdioServerTransport();
  await server.connect(transport);
  // Log to stderr only; stdout carries the JSON-RPC stream.
  console.error(`[westyx-nexus-mcp] ready (env=${env}, api=${baseUrl})`);
}

try {
  await main();
} catch (err: unknown) {
  // Log only the error to stderr so stdout stays reserved for JSON-RPC and secrets never leak.
  console.error('[westyx-nexus-mcp] fatal:', err);
  process.exit(1);
}
