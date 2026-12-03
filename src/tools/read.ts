import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { NexusMcpClient } from '../client.js';
import { resolveProject } from '../project/binding.js';
import { ok, fail } from './result.js';

const projectArg = z
  .string()
  .uuid()
  .optional()
  .describe(
    'Project UUID. Defaults to .nexus-mcp.json in the working dir (walking up) or the home registry; run list_projects to discover one.',
  );
const envArg = z
  .string()
  .optional()
  .describe('Environment name. Defaults to your personal dev env (dev-*). Use develop/staging/etc. if your grant allows.');
const serviceArg = z.string().min(1).describe('Service name within the environment.');
const keyArg = z.string().min(1).describe('The key to look up.');

/** Registers the six read-only tools (`list_secrets` returns metadata only; reveal lives in `get_secret`). */
export function registerReadTools(server: McpServer, client: NexusMcpClient): void {
  server.registerTool(
    'list_services',
    {
      title: 'List services',
      description:
        'List the services (including umbrella and cross-umbrella services) available in a given environment. The response echoes the resolved project and env so you always know which scope the result is for.',
      inputSchema: { project: projectArg, env: envArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env }) => {
      try {
        return ok(await client.listServices(await resolveProject(project), env));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'list_configs',
    {
      title: 'List configs',
      description:
        'List all config entries for a service. Values are returned in the friendly {{secret:KEY}}/{{flag:KEY}} reference form. The response echoes the resolved project/env/service - attribute results by that, not by call order.',
      inputSchema: { project: projectArg, env: envArg, service: serviceArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env, service }) => {
      try {
        return ok(await client.listConfigs(await resolveProject(project), env, service));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'get_config',
    {
      title: 'Get config',
      description: 'Get a single config entry by key. The value uses the friendly reference form.',
      inputSchema: { project: projectArg, env: envArg, service: serviceArg, key: keyArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env, service, key }) => {
      try {
        return ok(await client.getConfig(await resolveProject(project), env, service, key));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'list_flags',
    {
      title: 'List feature flags',
      description:
        'List all feature flags for a service in an environment. The response echoes the resolved project/env/service - attribute results by that, not by call order.',
      inputSchema: { project: projectArg, env: envArg, service: serviceArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env, service }) => {
      try {
        return ok(await client.listFlags(await resolveProject(project), env, service));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'get_flag',
    {
      title: 'Get feature flag',
      description: 'Get a single feature flag by key.',
      inputSchema: { project: projectArg, env: envArg, service: serviceArg, key: keyArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env, service, key }) => {
      try {
        return ok(await client.getFlag(await resolveProject(project), env, service, key));
      } catch (err) {
        return fail(err);
      }
    },
  );

  server.registerTool(
    'list_secrets',
    {
      title: 'List secrets (metadata)',
      description:
        'List secret metadata for a service (key, type, version count, description). Never returns cleartext values - use get_secret with confirmation to reveal a value. A secret with not_set: true is declared and has no value yet (latest_version 0); it cannot be revealed until a value is set with set_secret. The response echoes the resolved project/env/service - attribute results by that, not by call order.',
      inputSchema: { project: projectArg, env: envArg, service: serviceArg },
      annotations: { readOnlyHint: true },
    },
    async ({ project, env, service }) => {
      try {
        return ok(await client.listSecrets(await resolveProject(project), env, service));
      } catch (err) {
        return fail(err);
      }
    },
  );
}
