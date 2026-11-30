import { z } from 'zod';
import type { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import type { NexusMcpClient } from '../client.js';
import { resolveProject } from '../project/binding.js';
import { ok, fail, refuse } from './result.js';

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
const keyArg = z.string().min(1).describe('The secret key.');
const configKeyArg = z.string().min(1).describe('The config key.');
const flagKeyArg = z.string().min(1).describe('The feature-flag key.');

/** Registers reveal and write tools (`destructiveHint: true`); scope and prod hard-blocks are backend-enforced. */
export function registerWriteTools(server: McpServer, client: NexusMcpClient): void {
  // get_secret - metadata by default; cleartext only with confirm + matching key_echo.
  server.registerTool(
    'get_secret',
    {
      title: 'Get secret (metadata, or reveal with confirmation)',
      description:
        'Read a secret. By default returns metadata only (no cleartext). To reveal the cleartext value set confirm:true and key_echo to the exact key name. Reveal is always rejected in production and unless your grant allows it. Metadata with not_set: true means the secret is declared without a value: there is nothing to reveal, and a reveal answers not found.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: keyArg,
        confirm: z.boolean().optional().describe('Set true to request the cleartext value.'),
        key_echo: z
          .string()
          .optional()
          .describe('Re-type the key name to confirm a reveal; must equal key, else metadata is returned.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, confirm, key_echo }) => {
      try {
        const pid = await resolveProject(project);
        const res = await client.getSecret(
          pid,
          env,
          service,
          key,
          confirm ? { confirm: true, keyEcho: key_echo } : undefined,
        );
        return ok(res);
      } catch (err) {
        return fail(err);
      }
    },
  );

  // set_secret - create/update a value (new version).
  server.registerTool(
    'set_secret',
    {
      title: 'Set secret',
      description:
        'Create or update a secret value (creates a new version). Always rejected in production and unless your grant allows write.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: keyArg,
        value: z.string().describe('The secret value to store.'),
        type: z.string().optional().describe('Secret type (default: text).'),
        description: z.string().optional().describe('Optional human description.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, value, type, description }) => {
      try {
        const pid = await resolveProject(project);
        return ok(await client.setSecret(pid, env, service, key, { value, type: type ?? 'text', description }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  // delete_secret - tool-level confirm guard (backend does not require confirm).
  server.registerTool(
    'delete_secret',
    {
      title: 'Delete secret',
      description:
        'Delete a secret. Requires confirm:true. Always rejected in production and unless your grant allows write.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: keyArg,
        confirm: z.boolean().optional().describe('Set true to confirm deletion.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, confirm }) => {
      if (confirm !== true) {
        return refuse(`Pass confirm:true to delete the secret "${key}".`);
      }
      try {
        const pid = await resolveProject(project);
        await client.deleteSecret(pid, env, service, key);
        return ok({ deleted: true, key });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // set_config - create or update a config value.
  server.registerTool(
    'set_config',
    {
      title: 'Set config',
      description:
        'Create or update a config. Create needs your grant\'s create permission, update needs write; always rejected in production. Overriding a value currently inherited from an umbrella service counts as a create.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: configKeyArg,
        value: z.unknown().describe('The config value to store (any JSON: string, number, object, array, boolean, null).'),
        description: z.string().optional().describe('Optional human description.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, value, description }) => {
      try {
        const pid = await resolveProject(project);
        return ok(await client.setConfig(pid, env, service, key, { value, description }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  // delete_config - tool-level confirm guard.
  server.registerTool(
    'delete_config',
    {
      title: 'Delete config',
      description:
        'Delete a config. Requires confirm:true. Only allowed in your personal dev env; rejected on shared envs and in production.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: configKeyArg,
        confirm: z.boolean().optional().describe('Set true to confirm deletion.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, confirm }) => {
      if (confirm !== true) {
        return refuse(`Pass confirm:true to delete the config "${key}".`);
      }
      try {
        const pid = await resolveProject(project);
        await client.deleteConfig(pid, env, service, key);
        return ok({ deleted: true, key });
      } catch (err) {
        return fail(err);
      }
    },
  );

  // set_flag - create or update a feature flag (name/description/enabled only).
  server.registerTool(
    'set_flag',
    {
      title: 'Set feature flag',
      description:
        'Create or update a feature flag (name/description/enabled only). On update the flag\'s scheduling, rollout %, and targeting rules are preserved untouched - those are admin-UI only and cannot be set or cleared here. Always rejected in production.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: flagKeyArg,
        name: z.string().optional().describe('Optional display name for the flag.'),
        description: z.string().optional().describe('Optional human description.'),
        is_enabled: z.boolean().describe('Whether the flag is enabled.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, name, description, is_enabled }) => {
      try {
        const pid = await resolveProject(project);
        return ok(await client.setFlag(pid, env, service, key, { name, description, is_enabled }));
      } catch (err) {
        return fail(err);
      }
    },
  );

  // delete_flag - tool-level confirm guard.
  server.registerTool(
    'delete_flag',
    {
      title: 'Delete feature flag',
      description:
        'Delete a feature flag. Requires confirm:true. Only allowed in your personal dev env; rejected on shared envs and in production.',
      inputSchema: {
        project: projectArg,
        env: envArg,
        service: serviceArg,
        key: flagKeyArg,
        confirm: z.boolean().optional().describe('Set true to confirm deletion.'),
      },
      annotations: { readOnlyHint: false, destructiveHint: true },
    },
    async ({ project, env, service, key, confirm }) => {
      if (confirm !== true) {
        return refuse(`Pass confirm:true to delete the flag "${key}".`);
      }
      try {
        const pid = await resolveProject(project);
        await client.deleteFlag(pid, env, service, key);
        return ok({ deleted: true, key });
      } catch (err) {
        return fail(err);
      }
    },
  );
}
