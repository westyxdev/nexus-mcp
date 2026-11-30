import os from 'node:os';
import type { NexusEnv } from '../config.js';
import { NexusMcpError, errorFromHttp } from '../errors.js';
import type { DeviceKeyResponse } from '../types.js';
import { saveKey, clearKey } from './credentials.js';

// Reuses the `nexus-api` RFC 8628 device grant to mint an MCP key once; Keycloak tokens are never persisted.
interface KcConfig {
  deviceAuthUrl: string;
  tokenUrl: string;
  clientId: string;
}

const KC: Record<NexusEnv, KcConfig> = {
  dev: {
    deviceAuthUrl: 'https://auth.westyx.cloud/realms/westyx-nexus-dev/protocol/openid-connect/auth/device',
    tokenUrl: 'https://auth.westyx.cloud/realms/westyx-nexus-dev/protocol/openid-connect/token',
    clientId: 'nexus-api',
  },
  prod: {
    deviceAuthUrl: 'https://auth.westyx.dev/realms/westyx-nexus-prod/protocol/openid-connect/auth/device',
    tokenUrl: 'https://auth.westyx.dev/realms/westyx-nexus-prod/protocol/openid-connect/token',
    clientId: 'nexus-api',
  },
};

function kcFromIssuer(issuer: string, clientId?: string): KcConfig {
  let clean = issuer.trim();
  while (clean.endsWith('/')) {
    clean = clean.slice(0, -1);
  }
  return {
    deviceAuthUrl: `${clean}/protocol/openid-connect/auth/device`,
    tokenUrl: `${clean}/protocol/openid-connect/token`,
    clientId: clientId?.trim() || 'nexus-api',
  };
}

/** Resolves Keycloak endpoints via NEXUS_KEYCLOAK_ISSUER override, GET <baseUrl>/v1/version discovery for custom hosts, or built-in defaults. */
export async function resolveKcConfig(env: NexusEnv, baseUrl?: string): Promise<KcConfig> {
  const envIssuer = process.env.NEXUS_KEYCLOAK_ISSUER?.trim();
  if (envIssuer) {
    return kcFromIssuer(envIssuer, process.env.NEXUS_OAUTH_CLIENT_ID);
  }
  if (baseUrl && baseUrl !== 'https://api.westyx.dev' && baseUrl !== 'https://api.westyx.cloud') {
    try {
      const res = await fetch(`${baseUrl}/v1/version`, { headers: { Accept: 'application/json' } });
      if (res.ok) {
        const j = (await res.json()) as { keycloak_issuer?: string; oauth_client_id?: string };
        if (typeof j.keycloak_issuer === 'string' && j.keycloak_issuer.trim() !== '') {
          return kcFromIssuer(j.keycloak_issuer, j.oauth_client_id);
        }
      }
    } catch {
      // Fall back to built-in KC[env] when discovery is unreachable.
    }
  }
  return KC[env];
}

export interface DeviceAuth {
  deviceCode: string;
  userCode: string;
  verificationUri: string;
  verificationUriComplete?: string;
  interval: number; // seconds
  expiresIn: number; // seconds
}

/** What `nexus_login` hands back to the tool: the human-facing info + a background completion. */
export interface LoginStarted {
  verificationUri: string;
  verificationUriComplete?: string;
  userCode: string;
  expiresIn: number;
  /** Resolves once the human approves and the key is stored; rejects on timeout/error. */
  completion: Promise<DeviceKeyResponse>;
}

export interface LoginOptions {
  /** Override the poll interval (tests pass a tiny value to avoid real waits). */
  pollIntervalMs?: number;
  /** Injectable clock for deterministic deadline tests. */
  now?: () => number;
}

const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

function postForm(url: string, params: Record<string, string>): Promise<Response> {
  return fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded', Accept: 'application/json' },
    body: new URLSearchParams(params).toString(),
  });
}

async function readOauthError(res: Response): Promise<string> {
  try {
    const j = (await res.json()) as { error?: string };
    return j.error ?? '';
  } catch {
    return '';
  }
}

/** Step 1: request a device + user code from Keycloak. */
export async function startDeviceAuth(env: NexusEnv, kcOverride?: KcConfig): Promise<DeviceAuth> {
  const kc = kcOverride ?? KC[env];
  let res: Response;
  try {
    res = await postForm(kc.deviceAuthUrl, { client_id: kc.clientId, scope: 'openid email' });
  } catch (err) {
    throw new NexusMcpError(0, 'network_error', `cannot reach Keycloak: ${err instanceof Error ? err.message : ''}`);
  }
  if (!res.ok) {
    throw errorFromHttp(res.status, res.statusText, await res.text());
  }
  const j = (await res.json()) as Record<string, unknown>;
  return {
    deviceCode: str(j.device_code),
    userCode: str(j.user_code),
    verificationUri: str(j.verification_uri),
    verificationUriComplete: typeof j.verification_uri_complete === 'string' ? j.verification_uri_complete : undefined,
    interval: typeof j.interval === 'number' ? j.interval : 5,
    expiresIn: typeof j.expires_in === 'number' ? j.expires_in : 600,
  };
}

/** A field Keycloak should send as a string; anything else reads as absent. */
function str(v: unknown): string {
  return typeof v === 'string' ? v : '';
}

type PollOutcome = { token: string } | { retry: 'pending' | 'slow_down' };

async function pollOnce(kc: KcConfig, deviceCode: string): Promise<PollOutcome> {
  const res = await postForm(kc.tokenUrl, {
    grant_type: 'urn:ietf:params:oauth:grant-type:device_code',
    client_id: kc.clientId,
    device_code: deviceCode,
  });
  if (res.ok) {
    const j = (await res.json()) as { access_token?: string };
    if (!j.access_token) {
      throw new NexusMcpError(0, 'device_no_token', 'Keycloak token response had no access_token.');
    }
    return { token: j.access_token };
  }
  const oauthErr = await readOauthError(res);
  if (oauthErr === 'authorization_pending') return { retry: 'pending' };
  if (oauthErr === 'slow_down') return { retry: 'slow_down' };
  const reason = oauthErr ? `: ${oauthErr}` : '';
  throw new NexusMcpError(res.status, oauthErr || 'device_failed', `device login failed${reason}`);
}

/** Step 2: poll the token endpoint until the human approves (or the code expires). */
export async function pollForToken(env: NexusEnv, da: DeviceAuth, opts: LoginOptions = {}, kcOverride?: KcConfig): Promise<string> {
  const kc = kcOverride ?? KC[env];
  const now = opts.now ?? (() => Date.now());
  let intervalMs = opts.pollIntervalMs ?? da.interval * 1000;
  const deadline = now() + (da.expiresIn - 5) * 1000;

  for (;;) {
    if (now() > deadline) {
      throw new NexusMcpError(0, 'device_expired', 'Device code expired before approval. Run nexus_login again.');
    }
    await sleep(intervalMs);
    const outcome = await pollOnce(kc, da.deviceCode);
    if ('token' in outcome) return outcome.token;
    if (outcome.retry === 'slow_down') intervalMs += 5000;
  }
}

/** Step 3: exchange the KC user JWT for an MCP-scoped MCP key (the only thing persisted). */
export async function exchangeForKey(baseUrl: string, jwt: string, label: string): Promise<DeviceKeyResponse> {
  let res: Response;
  try {
    res = await fetch(`${baseUrl}/v1/admin/me/mcp/keys/device`, {
      method: 'POST',
      headers: { Authorization: `Bearer ${jwt}`, 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ label }),
    });
  } catch (err) {
    throw new NexusMcpError(0, 'network_error', `cannot reach Nexus at ${baseUrl}: ${err instanceof Error ? err.message : ''}`);
  }
  const text = await res.text();
  if (!res.ok) throw errorFromHttp(res.status, res.statusText, text);
  return JSON.parse(text) as DeviceKeyResponse;
}

function deviceKeyLabel(): string {
  return `MCP login · ${os.hostname()} · ${new Date().toISOString().slice(0, 10)}`;
}

/** Returns the verification URL + code immediately and completes poll/exchange/store in the background. */
export async function runLogin(env: NexusEnv, baseUrl: string, opts: LoginOptions = {}): Promise<LoginStarted> {
  const kc = await resolveKcConfig(env, baseUrl);
  const da = await startDeviceAuth(env, kc);
  const label = deviceKeyLabel();
  const completion = (async (): Promise<DeviceKeyResponse> => {
    const jwt = await pollForToken(env, da, opts, kc);
    const key = await exchangeForKey(baseUrl, jwt, label);
    await saveKey(env, key.key);
    return key;
  })();
  return {
    verificationUri: da.verificationUri,
    verificationUriComplete: da.verificationUriComplete,
    userCode: da.userCode,
    expiresIn: da.expiresIn,
    completion,
  };
}

/** Clears the local MCP key; server-side revocation requires a user JWT session on the profile page. */
export async function runLogout(env: NexusEnv): Promise<void> {
  await clearKey(env);
}
