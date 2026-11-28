import { spawn } from 'node:child_process';
import { realpath } from 'node:fs/promises';
import { join } from 'node:path';

export type GitCaptureResult =
  { ok: true; branch: string; statusPorcelain: string } | { ok: false; reason: string };

const ALLOWED_COMMANDS = {
  branch: ['rev-parse', '--abbrev-ref', 'HEAD'] as const,
  status: ['status', '--porcelain=v1', '-uall'] as const,
};

/**
 * Strictly read-only Git integration: fixed allowlisted invocations only,
 * hooks disabled, cwd constrained to workspace root. No shell fallback.
 */
export async function captureGitStatus(root: string): Promise<GitCaptureResult> {
  let resolvedRoot: string;
  try {
    resolvedRoot = await realpath(root);
  } catch {
    return { ok: false, reason: 'workspace_root_unreadable' };
  }

  try {
    const gitDir = await realpath(join(resolvedRoot, '.git'));
    if (!gitDir.startsWith(resolvedRoot + '/') && gitDir !== join(resolvedRoot, '.git')) {
      // If .git is a file (worktree), still require it under root.
      if (!gitDir.startsWith(resolvedRoot)) {
        return { ok: false, reason: 'git_dir_outside_root' };
      }
    }
  } catch {
    return { ok: false, reason: 'not_a_git_repository' };
  }

  const branch = await runAllowlistedGit(resolvedRoot, [...ALLOWED_COMMANDS.branch]);
  if (!branch.ok) {
    return { ok: false, reason: branch.reason };
  }
  const status = await runAllowlistedGit(resolvedRoot, [...ALLOWED_COMMANDS.status]);
  if (!status.ok) {
    return { ok: false, reason: status.reason };
  }

  return {
    ok: true,
    branch: branch.stdout.trim(),
    statusPorcelain: status.stdout,
  };
}

async function runAllowlistedGit(
  cwd: string,
  args: string[],
): Promise<{ ok: true; stdout: string } | { ok: false; reason: string }> {
  return new Promise((resolve) => {
    const child = spawn('git', ['-c', 'core.hooksPath=/dev/null', ...args], {
      cwd,
      env: {
        ...process.env,
        GIT_TERMINAL_PROMPT: '0',
        GIT_OPTIONAL_LOCKS: '0',
      },
      shell: false,
    });

    let stdout = '';
    let stderr = '';
    child.stdout.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    child.on('error', () => {
      resolve({ ok: false, reason: 'git_unavailable' });
    });
    child.on('close', (code) => {
      if (code !== 0) {
        resolve({ ok: false, reason: `git_exit_${code ?? 'unknown'}` });
        return;
      }
      // Never surface stderr content that might include secrets; only exit reason.
      void stderr;
      resolve({ ok: true, stdout });
    });
  });
}

export const GIT_ALLOWLIST = ALLOWED_COMMANDS;
