import { NexusMcpError, errorFromHttp } from './errors.js';
import { parseJsonLossless } from './json.js';
import { HEADER_SDK, SDK_HEADER_VALUE } from './version.js';
import type {
  ProjectListResponse,
  ServiceListResponse,
  ConfigListResponse,
  ConfigEntry,
  FlagListResponse,
  SecretListResponse,
  SecretMetadata,
  SecretRevealResponse,
  SetSecretResponse,
  WriteResponse,
} from './types.js';

type Query = Record<string, string | undefined>;

/** Appends the non-empty query values to a URL (undefined/'' are skipped). */
function applyQuery(url: URL, query: Query): void {
  for (const [k, v] of Object.entries(query)) {
    if (v === undefined || v === '') continue;
    url.searchParams.set(k, v);
  }
}

export interface NexusMcpClientOptions {
  /** Nexus API base URL, no trailing slash. */
  readonly baseUrl: string;
  /** Called per request so `nexus_login` takes effect mid-session without restarting the server. */
  readonly getKey: () => Promise<string | undefined>;
}

/** Forwards MCP requests to `/v1/mcp/*` with `X-Nexus-API-Key`; all scope and prod checks remain backend-side. */
export class NexusMcpClient {
  constructor(private readonly opts: NexusMcpClientOptions) {}

  private async request<T>(method: string, path: string, query: Query = {}, body?: unknown): Promise<T> {
    const apiKey = await this.opts.getKey();
    if (!apiKey) {
      throw new NexusMcpError(0, 'not_authenticated', 'Run nexus_login first (or set NEXUS_MCP_KEY).');
    }

    const url = new URL(this.opts.baseUrl + path);
    applyQuery(url, query);

    const headers: Record<string, string> = {
      'X-Nexus-API-Key': apiKey,
      [HEADER_SDK]: SDK_HEADER_VALUE,
      Accept: 'application/json',
    };
    if (body !== undefined) headers['Content-Type'] = 'application/json';

    let res: Response;
    try {
      res = await fetch(url, {
        method,
        headers,
        body: body === undefined ? undefined : JSON.stringify(body),
      });
    } catch (err) {
      throw new NexusMcpError(
        0,
        'network_error',
        `cannot reach Nexus at ${this.opts.baseUrl}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    const text = await res.text();
    if (!res.ok) throw errorFromHttp(res.status, res.statusText, text, res.headers?.get?.('retry-after'));
    if (!text) return {} as T; // 204 No Content (delete)
    return parseJsonLossless<T>(text);
  }

  // ── Discovery ──────────────────────────────────────────────────────────────
  /** Lists every project the caller can address via MCP (across all tenants). */
  listProjects(): Promise<ProjectListResponse> {
    return this.request('GET', '/v1/mcp/projects');
  }

  // ── Read endpoints (project required; env optional => personal dev env) ──────
  listServices(project: string, env: string | undefined): Promise<ServiceListResponse> {
    return this.request('GET', '/v1/mcp/services', { project, env });
  }
  listConfigs(project: string, env: string | undefined, service: string): Promise<ConfigListResponse> {
    return this.request('GET', '/v1/mcp/configs', { project, env, service });
  }
  getConfig(project: string, env: string | undefined, service: string, key: string): Promise<ConfigEntry> {
    return this.request('GET', '/v1/mcp/config', { project, env, service, key });
  }
  listFlags(project: string, env: string | undefined, service: string): Promise<FlagListResponse> {
    return this.request('GET', '/v1/mcp/flags', { project, env, service });
  }
  getFlag(project: string, env: string | undefined, service: string, key: string): Promise<unknown> {
    return this.request('GET', '/v1/mcp/flag', { project, env, service, key });
  }
  listSecrets(project: string, env: string | undefined, service: string): Promise<SecretListResponse> {
    return this.request('GET', '/v1/mcp/secrets', { project, env, service });
  }

  /** Metadata only unless `confirm: true` and `keyEcho` pass backend grant and non-prod reveal checks. */
  getSecret(
    project: string,
    env: string | undefined,
    service: string,
    key: string,
    opts?: { confirm?: boolean; keyEcho?: string },
  ): Promise<SecretMetadata | SecretRevealResponse> {
    const query: Query = { project, env, service, key };
    if (opts?.confirm) {
      query.confirm = 'true';
      query.key_echo = opts.keyEcho ?? '';
    }
    return this.request('GET', '/v1/mcp/secret', query);
  }

  // ── Write endpoints (prod hard-blocked backend-side) ───────────────────────
  setSecret(
    project: string,
    env: string | undefined,
    service: string,
    key: string,
    body: { value: string; type: string; description?: string },
  ): Promise<SetSecretResponse> {
    return this.request('POST', '/v1/mcp/secret', { project, env, service, key }, body);
  }

  deleteSecret(project: string, env: string | undefined, service: string, key: string): Promise<void> {
    return this.request('DELETE', '/v1/mcp/secret', { project, env, service, key });
  }

  setConfig(
    project: string,
    env: string | undefined,
    service: string,
    key: string,
    body: { value: unknown; description?: string },
  ): Promise<WriteResponse> {
    return this.request('POST', '/v1/mcp/config', { project, env, service, key }, body);
  }

  deleteConfig(project: string, env: string | undefined, service: string, key: string): Promise<void> {
    return this.request('DELETE', '/v1/mcp/config', { project, env, service, key });
  }

  setFlag(
    project: string,
    env: string | undefined,
    service: string,
    key: string,
    body: { name?: string; description?: string; is_enabled: boolean },
  ): Promise<WriteResponse> {
    return this.request('POST', '/v1/mcp/flag', { project, env, service, key }, body);
  }

  deleteFlag(project: string, env: string | undefined, service: string, key: string): Promise<void> {
    return this.request('DELETE', '/v1/mcp/flag', { project, env, service, key });
  }
}
