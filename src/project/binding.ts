import { promises as fs } from 'node:fs';
import path from 'node:path';
import { NexusMcpError } from '../errors.js';
import { registryFile } from '../paths.js';

/** Committed, non-secret per-repo binding: `{ "project": "<project uuid>" }`. */
const BINDING_FILE = '.nexus-mcp.json';

async function readProjectField(file: string): Promise<string | undefined> {
  try {
    const j = JSON.parse(await fs.readFile(file, 'utf8')) as { project?: unknown };
    return typeof j.project === 'string' && j.project ? j.project : undefined;
  } catch {
    return undefined; // missing/unreadable/corrupt -> keep walking
  }
}

/** Walks up from `start` looking for a `.nexus-mcp.json` carrying a `project`. */
export async function fromFile(start: string = process.cwd()): Promise<string | undefined> {
  let dir = path.resolve(start);
  for (;;) {
    const found = await readProjectField(path.join(dir, BINDING_FILE));
    if (found) return found;
    const parent = path.dirname(dir);
    if (parent === dir) return undefined; // reached filesystem root
    dir = parent;
  }
}

/** Nearest-ancestor match in `<configDir>/projects.json` (`{ "<abs repo path>": "<project uuid>" }`). */
export async function fromRegistry(cwd: string = process.cwd()): Promise<string | undefined> {
  let reg: Record<string, unknown>;
  try {
    reg = JSON.parse(await fs.readFile(registryFile(), 'utf8')) as Record<string, unknown>;
  } catch {
    return undefined;
  }

  const here = path.resolve(cwd);
  let best: string | undefined;
  let bestLen = -1;
  for (const [repo, uuid] of Object.entries(reg)) {
    if (typeof uuid !== 'string' || !uuid) continue;
    const base = path.resolve(repo);
    if (here !== base && !here.startsWith(base + path.sep)) continue;
    if (base.length > bestLen) {
      best = uuid;
      bestLen = base.length;
    }
  }
  return best;
}

/** Precedence: explicit `project` arg -> `.nexus-mcp.json` ancestor -> home registry -> `project_unresolved`. */
export async function resolveProject(explicit?: string): Promise<string> {
  const resolved = explicit?.trim() || (await fromFile()) || (await fromRegistry());
  if (!resolved) {
    throw new NexusMcpError(
      0,
      'project_unresolved',
      'No project. Pass project:<uuid>, add a .nexus-mcp.json, or run list_projects.',
    );
  }
  return resolved;
}
