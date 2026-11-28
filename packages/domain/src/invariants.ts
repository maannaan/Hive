import { DomainError } from './errors.js';
import type { TaskStatus } from './types.js';

const ALLOWED_TRANSITIONS: Record<TaskStatus, readonly TaskStatus[]> = {
  draft: ['queued', 'cancelled'],
  queued: ['running', 'cancelled', 'failed'],
  running: ['succeeded', 'failed', 'cancelled'],
  succeeded: [],
  failed: [],
  cancelled: [],
};

export function assertNonEmptyName(name: string, field = 'name'): void {
  if (name.trim().length === 0) {
    throw new DomainError('VALIDATION_ERROR', `${field} must not be empty`);
  }
}

export function assertValidTaskTransition(from: TaskStatus, to: TaskStatus): void {
  const allowed = ALLOWED_TRANSITIONS[from];
  if (!allowed.includes(to)) {
    throw new DomainError('INVARIANT_VIOLATION', `Invalid task transition from ${from} to ${to}`, {
      from,
      to,
    });
  }
}

export function canTransitionTask(from: TaskStatus, to: TaskStatus): boolean {
  return ALLOWED_TRANSITIONS[from].includes(to);
}
