import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fromFile, fromRegistry, resolveProject } from './binding.js';

const UUID = '22222222-2222-2222-2222-222222222222';
const OTHER = '33333333-3333-3333-3333-333333333333';

let tmp: string;
let origCwd: string;

beforeEach(async () => {
  origCwd = process.cwd();
  tmp = await fs.mkdtemp(path.join(os.tmpdir(), 'nexus-mcp-bind-'));
  process.env.NEXUS_CONFIG_HOME = tmp;
  // Run with cwd inside the temp dir so the default fromFile()/fromRegistry()
  // walk (which reads process.cwd()) is deterministic - no stray binding files.
  process.chdir(tmp);
});

afterEach(async () => {
  process.chdir(origCwd);
  delete process.env.NEXUS_CONFIG_HOME;
  await fs.rm(tmp, { recursive: true, force: true });
});

describe('resolveProject', () => {
  it('an explicit arg wins', async () => {
    expect(await resolveProject(UUID)).toBe(UUID);
  });

  it('throws project_unresolved when nothing resolves', async () => {
    await expect(resolveProject(undefined)).rejects.toMatchObject({ code: 'project_unresolved' });
  });
});

describe('fromFile', () => {
  it('reads .nexus-mcp.json in the start dir', async () => {
    const dir = path.join(tmp, 'repo');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, '.nexus-mcp.json'), JSON.stringify({ project: UUID }));
    expect(await fromFile(dir)).toBe(UUID);
  });

  it('walks up to a parent .nexus-mcp.json', async () => {
    const root = path.join(tmp, 'repo');
    const sub = path.join(root, 'a', 'b');
    await fs.mkdir(sub, { recursive: true });
    await fs.writeFile(path.join(root, '.nexus-mcp.json'), JSON.stringify({ project: UUID }));
    expect(await fromFile(sub)).toBe(UUID);
  });

  it('returns undefined when no binding file exists', async () => {
    const dir = path.join(tmp, 'empty');
    await fs.mkdir(dir, { recursive: true });
    expect(await fromFile(dir)).toBeUndefined();
  });

  it('ignores a binding file without a project field', async () => {
    const dir = path.join(tmp, 'repo2');
    await fs.mkdir(dir, { recursive: true });
    await fs.writeFile(path.join(dir, '.nexus-mcp.json'), JSON.stringify({ other: 'x' }));
    expect(await fromFile(dir)).toBeUndefined();
  });
});

describe('fromRegistry', () => {
  it('matches the nearest ancestor repo path', async () => {
    const repo = path.join(tmp, 'work', 'myrepo');
    await fs.mkdir(repo, { recursive: true });
    await fs.writeFile(
      path.join(tmp, 'projects.json'),
      JSON.stringify({
        [path.join(tmp, 'work')]: OTHER, // shallower ancestor
        [repo]: UUID, // deeper => nearest ancestor wins
      }),
    );
    expect(await fromRegistry(path.join(repo, 'src'))).toBe(UUID);
  });

  it('returns undefined when cwd is outside every registered repo', async () => {
    await fs.writeFile(path.join(tmp, 'projects.json'), JSON.stringify({ '/some/other/repo': UUID }));
    expect(await fromRegistry(path.join(tmp, 'elsewhere'))).toBeUndefined();
  });

  it('returns undefined when there is no registry', async () => {
    expect(await fromRegistry(tmp)).toBeUndefined();
  });
});
