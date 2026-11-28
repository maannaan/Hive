import { lstat, realpath, readdir, readFile } from 'node:fs/promises';
import { join, relative, sep } from 'node:path';

export class PathSafetyError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'PathSafetyError';
  }
}

export async function resolveWorkspaceRoot(root: string): Promise<string> {
  const resolved = await realpath(root);
  return resolved;
}

export function assertRelativePathSafe(root: string, relativePath: string): string {
  if (relativePath.includes('\0')) {
    throw new PathSafetyError('null byte in path');
  }
  if (relativePath.startsWith('/') || /^[a-zA-Z]:[\\/]/.test(relativePath)) {
    throw new PathSafetyError('absolute path rejected');
  }
  const normalized = relativePath.split(/[/\\]/).filter((part) => part && part !== '.');
  if (normalized.some((part) => part === '..')) {
    throw new PathSafetyError('path traversal rejected');
  }
  const absolute = join(root, ...normalized);
  const rel = relative(root, absolute);
  if (rel.startsWith('..') || rel.includes(`..${sep}`)) {
    throw new PathSafetyError('path escapes workspace root');
  }
  return absolute;
}

export async function assertInsideRoot(root: string, absolutePath: string): Promise<string> {
  let realTarget: string;
  try {
    realTarget = await realpath(absolutePath);
  } catch {
    throw new PathSafetyError('path unreadable');
  }
  if (realTarget !== root && !realTarget.startsWith(root + sep)) {
    throw new PathSafetyError('symlink escape rejected');
  }
  return realTarget;
}

const IGNORE_DIR_NAMES = new Set([
  '.git',
  'node_modules',
  '.hive',
  'dist',
  'coverage',
  '.next',
  '.turbo',
]);

export async function walkWorkspaceFiles(
  root: string,
  options: { maxFiles?: number } = {},
): Promise<string[]> {
  const maxFiles = options.maxFiles ?? 2000;
  const results: string[] = [];

  async function walk(dir: string): Promise<void> {
    if (results.length >= maxFiles) return;
    const entries = await readdir(dir, { withFileTypes: true });
    for (const entry of entries) {
      if (results.length >= maxFiles) return;
      if (IGNORE_DIR_NAMES.has(entry.name)) continue;
      const absolute = join(dir, entry.name);
      let stats;
      try {
        stats = await lstat(absolute);
      } catch {
        continue;
      }
      if (stats.isSymbolicLink()) {
        // Do not follow symlinks — prevents escape.
        continue;
      }
      if (stats.isDirectory()) {
        await walk(absolute);
        continue;
      }
      if (!stats.isFile()) continue;
      const rel = relative(root, absolute).split(sep).join('/');
      results.push(rel);
    }
  }

  await walk(root);
  return results;
}

export async function readWorkspaceTextFile(
  root: string,
  relativePath: string,
  maxBytes: number,
): Promise<{ content: string; byteSize: number } | { error: true }> {
  try {
    const absolute = assertRelativePathSafe(root, relativePath);
    await assertInsideRoot(root, absolute);
    const buf = await readFile(absolute);
    if (buf.byteLength > maxBytes) {
      return { error: true };
    }
    return { content: buf.toString('utf8'), byteSize: buf.byteLength };
  } catch {
    return { error: true };
  }
}
