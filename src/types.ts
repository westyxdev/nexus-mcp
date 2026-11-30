// `/v1/mcp/*` response shapes; config values arrive denormalized as `{{secret:KEY}}` / `{{flag:KEY}}` references.

/** One project the caller can address via MCP, returned by `GET /v1/mcp/projects`. */
export interface ProjectInfo {
  tenant_id: string;
  project_id: string;
  project_name: string;
  /** The caller's personal dev env in this project, or `""` if they have none. */
  personal_env: string;
}

export interface ProjectListResponse {
  projects: ProjectInfo[];
}

/** Response of `POST /v1/admin/me/mcp/keys/device` - the raw key is shown once. */
export interface DeviceKeyResponse {
  key: string;
  prefix: string;
  id: string;
  kind: string;
}

export interface ServiceListResponse {
  env: string;
  services: string[];
}

export interface ConfigEntry {
  key: string;
  description: string;
  source: string;
  /** Denormalized JSON value (already `{{secret:KEY}}` friendly form). */
  value: unknown;
}

export interface ConfigListResponse {
  configs: ConfigEntry[];
}

export interface FlagListResponse {
  flags: unknown[];
}

export interface SecretMetadata {
  key: string;
  type: string;
  latest_version: number;
  version_count: number;
  description: string;
  source: string;
  last_rotated_at?: string;
}

export interface SecretListResponse {
  secrets: SecretMetadata[];
}

/** Cleartext reveal - only returned when confirm + key_echo pass and reveal is allowed. */
export interface SecretRevealResponse {
  key: string;
  version: number;
  type: string;
  description: string;
  source: string;
  value: string;
}

export interface SetSecretResponse {
  key: string;
  version: number;
}

/** Response shape for `POST /v1/mcp/config` and `POST /v1/mcp/flag`. */
export interface WriteResponse {
  project: string;
  env: string;
  service: string;
  key: string;
}
