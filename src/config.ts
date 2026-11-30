export type NexusEnv = 'prod' | 'dev';

const HOSTS: Record<NexusEnv, string> = {
  prod: 'https://api.westyx.dev',
  dev: 'https://api.westyx.cloud',
};

/** Selects dev when `--dev` is passed or `NEXUS_ENV=dev`; otherwise prod. */
export function resolveEnv(argv: readonly string[] = process.argv, env: NodeJS.ProcessEnv = process.env): NexusEnv {
  if (argv.includes('--dev') || env.NEXUS_ENV?.trim() === 'dev') return 'dev';
  return 'prod';
}

/** Resolves the Nexus API base URL (`NEXUS_BASE_URL` overrides the built-in host; trailing slashes are stripped). */
export function resolveBaseUrl(e: NexusEnv, env: NodeJS.ProcessEnv = process.env): string {
  const override = env.NEXUS_BASE_URL?.trim();
  let url = override || HOSTS[e];
  while (url.endsWith('/')) url = url.slice(0, -1);
  return url;
}
