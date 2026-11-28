import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import { assertNonEmptyName, assertValidTaskTransition, canTransitionTask } from './invariants.js';

describe('domain invariants', () => {
  it('rejects empty names', () => {
    expect(() => assertNonEmptyName('   ')).toThrow(DomainError);
  });

  it('allows draft to queued', () => {
    expect(canTransitionTask('draft', 'queued')).toBe(true);
    expect(() => assertValidTaskTransition('draft', 'queued')).not.toThrow();
  });

  it('rejects invalid transitions', () => {
    expect(canTransitionTask('succeeded', 'running')).toBe(false);
    expect(() => assertValidTaskTransition('succeeded', 'running')).toThrow(DomainError);
  });
});
