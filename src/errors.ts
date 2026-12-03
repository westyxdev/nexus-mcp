/** Typed error carrying the backend HTTP status, machine-readable code, and optional retry delay. */
export class NexusMcpError extends Error {
  constructor(
    readonly httpStatus: number,
    readonly code: string,
    message: string,
    readonly retryAfterSeconds?: number,
  ) {
    super(message);
    this.name = 'NexusMcpError';
  }
}

// Backend and client-side error codes mapped to user-facing MCP tool error messages.
const ERROR_MESSAGES: Record<string, string> = {
  // Per-call scope resolution (project + env).
  mcp_project_required: 'No project specified. Pass project:<uuid>, add a .nexus-mcp.json, or run list_projects.',
  mcp_disabled: 'MCP access is disabled for this project. Ask a project owner to enable it.',
  mcp_not_member: 'You are not a member of that project.',
  mcp_env_not_allowed: 'That environment is not in your MCP scope (baseline personal env, or your grant).',
  mcp_reveal_not_allowed: 'Revealing secret values is not permitted by your MCP grant.',
  mcp_reveal_prod_forbidden: 'Revealing secrets in production is never permitted.',
  mcp_write_not_allowed: 'Writing is not permitted by your MCP grant (this grant is read-only).',
  mcp_write_prod_forbidden: 'Writing in production is never permitted.',
  mcp_create_not_allowed: 'Creating new items is not permitted by your MCP grant.',
  mcp_create_prod_forbidden: 'Creating items in production is never permitted.',
  mcp_delete_not_allowed: 'Delete is only allowed in your personal dev env, not on shared environments.',
  mcp_delete_prod_forbidden: 'Deleting in production is never permitted.',
  environment_disabled: 'That environment is currently disabled on this project.',
  cross_umbrella_flags_only: 'Cross-umbrella services hold feature flags only (configs and secrets are not supported).',
  frontend_cannot_use_secrets: 'Frontend services cannot store secrets.',
  service_locked: 'This service is under emergency lockdown. Wait until a project owner lifts the lockdown.',
  tenant_deleted: 'This tenant has been deleted and its resources are unavailable.',
  payment_required: 'Tenant service access is suspended due to an overdue invoice. Resolve billing in the Nexus console.',
  rate_limit_exceeded: 'MCP rate limit exceeded for this key. Wait before retrying.',
  not_found: 'The requested project, service, config, flag, or secret was not found.',
  invalid_request: 'The request was invalid.',
  internal_error: 'The Nexus server reported an internal error.',
  unauthorized: 'Authentication failed - your key is missing, invalid, or revoked. Run nexus_login (or set NEXUS_MCP_KEY).',
  // Client-side (never reaches the backend).
  not_authenticated: 'Not authenticated. Run nexus_login first (or set NEXUS_MCP_KEY for headless use).',
  project_unresolved: 'No project. Pass project:<uuid>, add a .nexus-mcp.json, or run list_projects to discover one.',
  network_error: 'Could not reach the Nexus server (check connectivity, or NEXUS_BASE_URL if set).',
};

/** Maps a backend error code to a user-facing message, with a safe fallback. */
export function messageForCode(code: string, fallback?: string): string {
  return ERROR_MESSAGES[code] ?? fallback ?? `Nexus error: ${code}`;
}

function parseRetryAfter(header?: string | null): number | undefined {
  if (!header) return undefined;
  const trimmed = header.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const secs = Number.parseInt(trimmed, 10);
  return Number.isSafeInteger(secs) && secs >= 0 ? secs : undefined;
}

function statusFallbackCode(status: number): string {
  switch (status) {
    case 402:
      return 'payment_required';
    case 410:
      return 'tenant_deleted';
    case 423:
      return 'service_locked';
    case 429:
      return 'rate_limit_exceeded';
    default:
      return `http_${status}`;
  }
}

/** Builds a typed error from a non-2xx HTTP response, preferring the backend `{ "error": code }` body. */
export function errorFromHttp(
  status: number,
  statusText: string,
  text: string,
  retryAfterHeader?: string | null,
): NexusMcpError {
  let code = statusFallbackCode(status);
  let message = text || statusText;
  try {
    const parsed = JSON.parse(text) as { error?: string };
    if (parsed && typeof parsed.error === 'string' && parsed.error) {
      message = parsed.error;
      // HTTP 402 sends a prose billing message in `error`; keep the canonical `payment_required` code.
      if (status !== 402) {
        code = parsed.error;
      }
    }
  } catch {
    // Non-JSON body; keep raw text.
  }
  return new NexusMcpError(status, code, message, parseRetryAfter(retryAfterHeader));
}

/** Translates a `NexusMcpError` to its user-facing message or formats any other thrown value safely. */
export function toolErrorText(err: unknown): string {
  if (err instanceof NexusMcpError) {
    if (err.code === 'rate_limit_exceeded' && err.retryAfterSeconds !== undefined) {
      return `MCP rate limit exceeded for this key. Retry after ${err.retryAfterSeconds}s.`;
    }
    return messageForCode(err.code, err.message);
  }
  return err instanceof Error ? err.message : safeString(err);
}

/** Stringifies an arbitrary thrown value without the `[object Object]` trap. */
function safeString(v: unknown): string {
  if (typeof v === 'string') return v;
  if (v === null || v === undefined || typeof v === 'number' || typeof v === 'boolean') {
    return String(v);
  }
  try {
    return JSON.stringify(v) ?? '[unserializable error]';
  } catch {
    return '[unserializable error]';
  }
}
