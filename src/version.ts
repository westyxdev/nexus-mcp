import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pkg = require('../package.json') as { version?: string };

export const PACKAGE_VERSION: string =
  typeof pkg.version === 'string' && pkg.version.trim() !== '' ? pkg.version.trim() : '0.0.0-dev';

export const HEADER_SDK = 'X-Nexus-SDK';
export const SDK_HEADER_VALUE = `mcp/${PACKAGE_VERSION}`;
