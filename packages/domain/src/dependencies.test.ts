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
});
