import { describe, expect, it } from 'vitest';
import { RegisterRequestSchema, WorkspacePermissionsSchema } from './index.js';

describe('identity contracts', () => {
  it('requires strong-enough passwords on register', () => {
    expect(
      RegisterRequestSchema.safeParse({
        email: 'a@b.co',
        displayName: 'A',
        password: 'short',
      }).success,
    ).toBe(false);
  });

  it('accepts restrictive permission objects', () => {
    const parsed = WorkspacePermissionsSchema.parse({
      shareContext: false,
      shareFiles: false,
      shareCommands: false,
      allowInboundSync: false,
      shareToProject: false,
    });
    expect(parsed.shareContext).toBe(false);
    expect(parsed.shareToProject).toBe(false);
  });
});
