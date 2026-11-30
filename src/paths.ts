import envPaths from 'env-paths';
import path from 'node:path';

/** Per-OS config directory for MCP credentials and the project registry (`NEXUS_CONFIG_HOME` overrides it). */
export function configDir(): string {
  const override = process.env.NEXUS_CONFIG_HOME?.trim();
  return override || envPaths('westyx-nexus', { suffix: '' }).config;
}

/** Credentials file: `{ prod?: { apiKey }, dev?: { apiKey } }`, mode 0600. */
export function credentialsFile(): string {
  return path.join(configDir(), 'credentials.json');
}

/** Project registry file: `{ "<abs repo path>": "<project uuid>" }`. */
export function registryFile(): string {
  return path.join(configDir(), 'projects.json');
}
