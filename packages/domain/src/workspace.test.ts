import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import {
  assertWorkspaceCanEnroll,
  mergeWorkspacePermissions,
  restrictiveWorkspacePermissions,
} from './workspace.js';

describe('workspace domain', () => {
  it('defaults permissions to most restrictive', () => {
    expect(restrictiveWorkspacePermissions()).toEqual({
      shareContext: false,
      shareFiles: false,
      shareCommands: false,
      allowInboundSync: false,
      shareToProject: false,
    });
  });

  it('rejects enrollment of revoked workspaces', () => {
    expect(() => assertWorkspaceCanEnroll('revoked')).toThrow(DomainError);
  });

  it('merges permission patches without widening unspecified fields', () => {
    const merged = mergeWorkspacePermissions(restrictiveWorkspacePermissions(), {
      shareContext: true,
    });
    expect(merged.shareContext).toBe(true);
    expect(merged.shareFiles).toBe(false);
  });
});
