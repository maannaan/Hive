import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  assertRelativePathSafe,
  PathSafetyError,
  resolveWorkspaceRoot,
  walkWorkspaceFiles,
} from './paths.js';

describe('path safety', () => {
  it('rejects traversal and absolute paths', async () => {
    const root = await resolveWorkspaceRoot(process.cwd());
    expect(() => assertRelativePathSafe(root, '../etc/passwd')).toThrow(PathSafetyError);
    expect(() => assertRelativePathSafe(root, '/etc/passwd')).toThrow(PathSafetyError);
  });

  it('does not follow symlinks out of the workspace', async () => {
    const root = join(tmpdir(), `hive-path-${Date.now()}`);
    await mkdir(root, { recursive: true });
    await writeFile(join(root, 'inside.md'), 'ok');
    await symlink('/tmp', join(root, 'escape-link'));
    const files = await walkWorkspaceFiles(root);
    expect(files).toContain('inside.md');
    expect(files.some((f) => f.includes('escape-link'))).toBe(false);
  });
});
