import { describe, expect, it } from 'vitest';
import { captureGitStatus, GIT_ALLOWLIST } from './git.js';

describe('read-only git integration (security adjustment 6)', () => {
  it('exposes only fixed allowlisted argument sets', () => {
    expect(GIT_ALLOWLIST.branch).toEqual(['rev-parse', '--abbrev-ref', 'HEAD']);
    expect(GIT_ALLOWLIST.status).toEqual(['status', '--porcelain=v1', '-uall']);
  });

  it('skips with reason when root is not a git repo', async () => {
    const result = await captureGitStatus('/tmp');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason.length).toBeGreaterThan(0);
    }
  });
});
