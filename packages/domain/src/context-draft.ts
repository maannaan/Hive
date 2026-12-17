import { DomainError } from './errors.js';

/** The only capability Phase 7 may execute. It writes a draft, not a workspace change. */
export const EXECUTABLE_DRAFT_CAPABILITY = 'draft_summary' as const;

export const APPROVAL_TTL_MS = 15 * 60 * 1000;

export type PackExcerpt = {
  contextItemId: string;
  title: string | null;
  contentText: string;
};

export function assertExecutableDraftCapability(capability: string): void {
  if (capability !== EXECUTABLE_DRAFT_CAPABILITY) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Only a draft summary can be approved in this release',
    );
  }
}

export function approvalScopeKey(input: {
  planId: string;
  stepId: string;
  capability: string;
  goal: string;
  acceptanceCheck: string;
  contextItemIds: readonly string[];
}): string {
  return JSON.stringify({
    planId: input.planId,
    stepId: input.stepId,
    capability: input.capability,
    goal: input.goal,
    acceptanceCheck: input.acceptanceCheck,
    contextItemIds: [...input.contextItemIds].sort(),
  });
}

export function approvalUsability(
  input: { expiresAt: Date; usedAt: Date | null; revokedAt?: Date | null },
  now: Date,
): 'ok' | 'expired' | 'used' | 'revoked' {
  if (input.revokedAt) return 'revoked';
  if (input.usedAt) return 'used';
  if (input.expiresAt.getTime() <= now.getTime()) return 'expired';
  return 'ok';
}

/** Copy already authorized excerpts into a draft. Does not call a tool or mutate a workspace. */
export function draftSummaryText(
  goal: string,
  excerpts: readonly PackExcerpt[],
  citedIds: readonly string[],
): string {
  const allowed = new Set(citedIds);
  const parts = excerpts
    .filter((excerpt) => allowed.has(excerpt.contextItemId))
    .map((excerpt) => `${excerpt.title ?? 'item'}\n${excerpt.contentText}`);
  if (parts.length === 0) {
    throw new DomainError('VALIDATION_ERROR', 'Draft has no authorized excerpts');
  }
  return `Draft summary\n${goal}\n\n${parts.join('\n\n')}`.slice(0, 4_000);
}
