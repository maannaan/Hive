import { describe, expect, it } from 'vitest';
import {
  generateEnrollmentCode,
  hashMatches,
  hashOpaqueSecret,
  hashPassword,
  verifyPassword,
} from './crypto.js';

describe('crypto helpers', () => {
  it('hashes opaque secrets stably', () => {
    const hash = hashOpaqueSecret('enr_test');
    expect(hashMatches('enr_test', hash)).toBe(true);
    expect(hashMatches('enr_other', hash)).toBe(false);
  });

  it('verifies scrypt passwords', async () => {
    const stored = await hashPassword('super-secret-password');
    expect(await verifyPassword('super-secret-password', stored)).toBe(true);
    expect(await verifyPassword('wrong-password', stored)).toBe(false);
  });

  it('generates unique enrollment codes', () => {
    expect(generateEnrollmentCode()).not.toEqual(generateEnrollmentCode());
  });
});
