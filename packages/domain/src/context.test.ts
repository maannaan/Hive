import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import {
  assertItemAllowedByPermissions,
  assertWorkspaceCanSync,
  computeManifestHash,
  itemKey,
} from './context.js';
import { DEFAULT_WORKSPACE_PERMISSIONS } from './types.js';

describe('context domain security helpers', () => {
  it('rejects sync when allowInboundSync is false', () => {
    expect(() => assertWorkspaceCanSync('active', DEFAULT_WORKSPACE_PERMISSIONS)).toThrow(
      DomainError,
    );
  });

  it('requires shareFiles for document bodies', () => {
    expect(() =>
      assertItemAllowedByPermissions('document', {
        ...DEFAULT_WORKSPACE_PERMISSIONS,
        allowInboundSync: true,
        shareContext: true,
        shareFiles: false,
      }),
    ).toThrow(DomainError);
  });

  it('produces stable manifest hashes', () => {
    const scope = {
      ...DEFAULT_WORKSPACE_PERMISSIONS,
      allowInboundSync: true,
      shareContext: true,
    };
    const items = [
      { itemType: 'file_inventory' as const, relativePath: 'a.ts', contentHash: '1' },
      { itemType: 'workspace_metadata' as const, relativePath: null, contentHash: '2' },
    ];
    const a = computeManifestHash({
      workspaceId: '00000000-0000-4000-8000-000000000001',
      permissionScope: scope,
      items,
    });
    const b = computeManifestHash({
      workspaceId: '00000000-0000-4000-8000-000000000001',
      permissionScope: scope,
      items: [...items].reverse(),
    });
    expect(a).toBe(b);
    expect(itemKey('document', 'README.md')).toBe('document:README.md');
  });
});
