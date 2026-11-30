# @westyx-nexus/mcp

A [Model Context Protocol](https://modelcontextprotocol.io) (MCP) server that gives
an AI coding agent scoped, read-mostly access to your Westyx Nexus projects'
**configs, feature flags, and secrets** over stdio.

One universal install works for **every** MCP-capable assistant (Claude Code,
Cursor, Codex CLI, Gemini CLI, Copilot, ...) and **every project across every
tenant** you belong to. There is no per-project install and no key to paste in:
run `nexus_login` once and you are signed in.

All authority is **backend-enforced**. This server is a thin bridge: it maps MCP
tool calls to the Nexus `/v1/mcp/*` API, authenticated with a per-user MCP key,
addressing the project + environment on each call. It never decides what is
allowed - the backend does, on every request.

## Security model

- **The MCP key is your identity, not a project secret.** It is platform-wide
  and tenant-agnostic; the project and environment are resolved per call.
- **Two-tier, additive authorization (backend-side):**
  - **Baseline:** on a project with MCP enabled where you hold a developer-type
    role, you get full read/write/reveal on **your own personal dev env** only.
  - **Explicit grants:** an owner/manager can grant you scope on shared envs
    (`develop`+); reveal stays off unless the grant allows it.
- **Production is a hard NO.** Revealing or writing secrets in production is
  rejected regardless of any grant.
- **Reveal is opt-in + confirmed.** `get_secret` returns metadata only by default.
  Cleartext requires `confirm: true` and `key_echo` equal to the key name, and is
  still subject to the grant's reveal flag and the prod block.
- The MCP key is stored with `0600` perms and is never logged. `nexus_login`
  never writes your Keycloak tokens to disk - only the narrow, separately
  revocable MCP key.

## Quick start

1. Add the server to your assistant (see [Installation](#installation)).
2. In a chat, run the **`nexus_login`** tool. It returns a URL + code; open it,
   approve, and your key is stored automatically.
3. Tell the server which project to use - drop a `.nexus-mcp.json` in your repo
   (see [Choosing the project](#choosing-the-project)) or run `list_projects`.
4. Ask away: "list the secrets for the api service", etc.

No key needs to be configured beforehand. For headless/CI use, set
`NEXUS_MCP_KEY` instead of running `nexus_login`.

## Installation

`@westyx-nexus/mcp` is published on [npm](https://www.npmjs.com/package/@westyx-nexus/mcp).
Register the server with your assistant - the command is always
`npx -y @westyx-nexus/mcp` (add `--dev` to target the dev environment).

### Claude Code

```bash
claude mcp add nexus -- npx -y @westyx-nexus/mcp
# dev:
claude mcp add nexus-dev -- npx -y @westyx-nexus/mcp --dev
```

### Cursor / Claude Desktop / Gemini CLI / Windsurf (JSON)

`~/.cursor/mcp.json`, `claude_desktop_config.json`, `~/.gemini/settings.json`, etc.:

```json
{
  "mcpServers": {
    "nexus": {
      "command": "npx",
      "args": ["-y", "@westyx-nexus/mcp"]
    }
  }
}
```

### Codex CLI

`~/.codex/config.toml`:

```toml
[mcp_servers.nexus]
command = "npx"
args = ["-y", "@westyx-nexus/mcp"]
```

### GitHub Copilot (VS Code)

`.vscode/mcp.json`:

```json
{
  "servers": {
    "nexus": {
      "command": "npx",
      "args": ["-y", "@westyx-nexus/mcp"]
    }
  }
}
```

### Headless / CI (no browser)

Skip `nexus_login` and provide a key directly. Mint one on your Nexus profile
page (User settings -> MCP keys):

```json
{
  "mcpServers": {
    "nexus": {
      "command": "npx",
      "args": ["-y", "@westyx-nexus/mcp"],
      "env": { "NEXUS_MCP_KEY": "wxm_xxxxxxxxxxxxxxxx" }
    }
  }
}
```

## Authentication

- **`nexus_login`** (default): a browser-based Keycloak device flow. It returns a
  verification URL + code; once you approve, an MCP key is minted and stored on
  this machine (`0600`). `nexus_logout` removes it. To fully revoke a key
  server-side, delete it on your Nexus profile page.
- **`NEXUS_MCP_KEY`** (headless/CI fallback): if set, it always wins over the
  stored key. No browser needed.

The key is resolved per request, so running `nexus_login` mid-session takes effect
on the very next tool call - no restart.

## Choosing the project

The effective project for each call is resolved in this order:

1. An explicit **`project`** argument on the tool call (a project UUID).
2. A **`.nexus-mcp.json`** file in the working directory (or any parent),
   committed to your repo - non-secret:

   ```json
   { "project": "11111111-1111-1111-1111-111111111111" }
   ```

3. A **home registry** (`<config dir>/projects.json`) mapping repo paths to UUIDs.

Run **`list_projects`** to discover the UUIDs (and your personal env) for every
project you can access. The environment is optional on every tool - omit it to use
your personal dev env, or pass `develop` / `staging` / etc. if your grant allows.

## Environment selection

| Variable / flag | Default | Description |
|-----------------|---------|-------------|
| `--dev` / `NEXUS_ENV=dev` | prod | Target the dev environment (`api.westyx.cloud`). |
| `NEXUS_MCP_KEY` | (unset) | Headless/CI key; overrides the stored credential. |
| `NEXUS_BASE_URL` | per-env host | Override the API base URL (local/staging). |
| `NEXUS_CONFIG_HOME` | per-OS config dir | Override where credentials + registry are stored. |

## Tools

| Tool | Kind | Description |
|------|------|-------------|
| `nexus_login` | auth | Sign in via the browser (device flow) and store an MCP key. |
| `nexus_logout` | auth | Remove the stored MCP key from this machine. |
| `list_projects` | read | List every project you can access, with UUIDs + your personal env. |
| `list_services` | read | List services in an environment. |
| `list_configs` | read | List config entries for a service (friendly `{{secret:KEY}}` refs). |
| `get_config` | read | Get one config entry. |
| `list_flags` | read | List feature flags for a service. |
| `get_flag` | read | Get one feature flag. |
| `list_secrets` | read | Secret metadata only - never cleartext. `not_set: true` marks a secret declared without a value. |
| `get_secret` | reveal | Metadata by default; cleartext with `confirm: true` + `key_echo`. |
| `set_secret` | write | Create/update a secret value (new version). |
| `delete_secret` | write | Delete a secret (requires `confirm: true`). |
| `set_config` | write | Create or update a config value (any JSON). |
| `delete_config` | write | Delete a config (requires `confirm: true`; personal dev env only). |
| `set_flag` | write | Create or update a feature flag (name/description/enabled only). |
| `delete_flag` | write | Delete a feature flag (requires `confirm: true`; personal dev env only). |

Every data tool takes an optional `project` (UUID) and optional `env`, plus
`service` / `key` where applicable. Read tools carry `readOnlyHint: true`; reveal
and write tools carry `destructiveHint: true` so the host asks the user to confirm.

## What's new in v0.2.4

- **Dedicated runtime refusal codes.** `423 service_locked`, `429 rate_limit_exceeded`
  (including `Retry-After` seconds from the response header), `410 tenant_deleted`,
  `402` (`payment_required`), and `403 environment_disabled` now surface as typed
  `NexusMcpError` codes with actionable tool messages.
- **Node.js 26 LTS CI & dependency floor.** `engines.node` requires `>=22` and CI
  validates on Node.js 26 LTS with `@modelcontextprotocol/sdk` `^1.32.2` and `zod` v4.

## What's new in v0.2.0

- **Config write tools.** `set_config` creates or updates a config value (any JSON:
  string, number, object, array, boolean, null). Creating a new key needs your
  grant's create permission; updating an existing key (including an inherited one
  from an umbrella service) needs write. Both are rejected in production.
  `delete_config` removes a config entry; it requires `confirm: true` and is
  restricted to your personal dev env (rejected on shared envs and in production).
- **Feature-flag write tools.** `set_flag` creates or enables/disables a flag, and
  optionally sets its name and description. Advanced flag fields (scheduling, rollout
  %, targeting rules) are admin-UI only - `set_flag` never touches them; they are
  preserved as-is on update. `delete_flag` removes a flag; same `confirm: true` +
  personal-dev-env-only restriction as `delete_config`.
- **Create vs. write distinction.** `set_config` and `set_flag` distinguish between
  creating a new item (needs your grant's `allow_create` flag) and updating an
  existing one (needs `allow_write`). The backend decides which applies per call;
  relevant error codes surface as clear messages.

## What's new in v0.1.1

- **Self-describing responses.** Every data tool now echoes the resolved
  `project`, `env`, and `service` in its result, so an assistant can reliably
  attribute each response to the right service - no more mixing up which service a
  flag/config/secret belongs to when querying several in a row.
- **Readable inherited source.** A value inherited from an umbrella service now
  shows `source: "umbrella:<name>"` (the umbrella's name) instead of an opaque id.
- **One group registry.** The `~/.npmrc` line now points at the `westyx/nexus`
  group registry, so a single `@westyx-nexus` scope serves this server and the
  browser SDKs alike (see [Installation](#installation)).

## What's new in v0.1.0

- **Keyless install + `nexus_login`.** No key to paste: sign in via the browser
  (Keycloak device flow) and a per-user MCP key is stored locally. `NEXUS_MCP_KEY`
  remains the headless/CI fallback.
- **One universal install for all projects + tenants.** The MCP key is your
  identity; the project is addressed per call (`.nexus-mcp.json`, the `project`
  arg, or `list_projects`), and the environment defaults to your personal dev env.
- **`--dev` flag** targets the dev environment; prod is the default.
- **Slug / `Host` "Double-Gate" removed.** Authentication is by the MCP key only.

## Development

```bash
npm install
npm test        # vitest
npm run build   # tsc -> dist/
```

## License

MIT
