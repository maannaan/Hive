import { describe, expect, it } from 'vitest';
import { detectContentSecrets, evaluateFileForUpload, isDeniedFilename } from './secrets.js';

describe('secret exclusion (security adjustment 4)', () => {
  it('denies .env and private key filenames', () => {
    expect(isDeniedFilename('.env')).toBe(true);
    expect(isDeniedFilename('.env.local')).toBe(true);
    expect(isDeniedFilename('certs/server.pem')).toBe(true);
    expect(isDeniedFilename('.npmrc')).toBe(true);
    expect(isDeniedFilename('README.md')).toBe(false);
  });

  it('detects high-confidence content secrets', () => {
    expect(detectContentSecrets('-----BEGIN RSA PRIVATE KEY-----\nMIIE')).toBe(true);
    expect(detectContentSecrets('AWS_KEY=AKIAIOSFODNN7EXAMPLE')).toBe(true);
    expect(detectContentSecrets('api_key = "abcdefghijklmnopqrstuvwxyz"')).toBe(true);
    expect(detectContentSecrets('token=github_pat_abcdefghijklmnopqrstuvwxyz')).toBe(true);
    expect(detectContentSecrets('OPENAI=sk-abcdefghijklmnopqrstuvwxyz12')).toBe(true);
    expect(detectContentSecrets('# just a normal markdown file')).toBe(false);
  });

  it('fails closed on scan errors and size limits', () => {
    expect(
      evaluateFileForUpload({
        relativePath: 'notes.md',
        byteSize: 10,
        content: null,
        readError: true,
      }),
    ).toEqual({ allowed: false, reason: 'scan_error' });

    expect(
      evaluateFileForUpload({
        relativePath: 'big.md',
        byteSize: 1024 * 1024,
        content: 'x'.repeat(100),
      }),
    ).toEqual({ allowed: false, reason: 'size_limit' });

    expect(
      evaluateFileForUpload({
        relativePath: 'ok.md',
        byteSize: 5,
        content: 'hello',
      }),
    ).toEqual({ allowed: true });
  });
});
