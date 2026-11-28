import { describe, expect, it } from 'vitest';
import { parseDeletionArgs, parseDeletionEntry } from './delete-args.js';

describe('typed deletion args (M2.1)', () => {
  it('parses itemType:path entries', () => {
    expect(parseDeletionEntry('document:docs/a.md')).toEqual({
      itemType: 'document',
      relativePath: 'docs/a.md',
    });
    expect(parseDeletionEntry('config:package.json')).toEqual({
      itemType: 'config',
      relativePath: 'package.json',
    });
    expect(parseDeletionEntry('git_status:')).toEqual({
      itemType: 'git_status',
      relativePath: null,
    });
  });

  it('defaults bare paths to document', () => {
    expect(parseDeletionEntry('README.md')).toEqual({
      itemType: 'document',
      relativePath: 'README.md',
    });
  });

  it('parses multiple args', () => {
    expect(parseDeletionArgs(['document:a.md', 'config:b.json'])).toHaveLength(2);
  });
});
