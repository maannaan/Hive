import { describe, expect, it } from 'vitest';
import { dependencyReferences } from './dependencies.js';

describe('dependency references', () => {
  it('records an exact path and ignores a shared word', () => {
    const edges = dependencyReferences([
      {
        contextItemId: 'app',
        relativePath: 'ops/app.ts',
        contentText: 'import helper from ops/lib.ts',
      },
      {
        contextItemId: 'lib',
        relativePath: 'ops/lib.ts',
        contentText: 'export const value = 1',
      },
      {
        contextItemId: 'notes',
        relativePath: 'notes.md',
        contentText: 'the lib helper is mentioned here',
      },
    ]);
    expect(edges).toEqual([{ fromContextItemId: 'app', toContextItemId: 'lib' }]);
  });

  it('rejects traversal, absolute, encoded, backslash, null-byte, and non-NFC paths', () => {
    const edges = dependencyReferences([
      {
        contextItemId: 'app',
        relativePath: 'ops/app.ts',
        contentText:
          'refs ../secret foo/../../other /etc/passwd a//b.ts ./local.ts %2e%2e/secret %252e%252e%252fsecret ops\\lib.ts C:\\ops\\lib.ts ops/lib.ts\0.png caf\u0065\u0301/notes.md',
      },
      { contextItemId: 't1', relativePath: '../secret', contentText: '' },
      { contextItemId: 't2', relativePath: 'foo/../../other', contentText: '' },
      { contextItemId: 't3', relativePath: '/etc/passwd', contentText: '' },
      { contextItemId: 't4', relativePath: 'a//b.ts', contentText: '' },
      { contextItemId: 't5', relativePath: './local.ts', contentText: '' },
      { contextItemId: 't6', relativePath: '%2e%2e/secret', contentText: '' },
      { contextItemId: 't7', relativePath: '%252e%252e%252fsecret', contentText: '' },
      { contextItemId: 't8', relativePath: 'ops\\lib.ts', contentText: '' },
      { contextItemId: 't9', relativePath: 'C:\\ops\\lib.ts', contentText: '' },
      { contextItemId: 't10', relativePath: 'ops/lib.ts\0.png', contentText: '' },
      { contextItemId: 't11', relativePath: 'caf\u0065\u0301/notes.md', contentText: '' },
    ]);
    expect(edges).toEqual([]);
  });
});
