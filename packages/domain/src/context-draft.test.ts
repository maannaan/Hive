import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import {
  approvalUsability,
  assertExecutableDraftCapability,
  draftSummaryText,
} from './context-draft.js';

describe('context drafts', () => {
  it('allows only a draft summary to be executed', () => {
    expect(() => assertExecutableDraftCapability('draft_summary')).not.toThrow();
    expect(() => assertExecutableDraftCapability('draft_issue')).toThrow(DomainError);
  });

  it('rejects a used, revoked, or expired approval', () => {
    const now = new Date('2026-12-16T12:00:00.000Z');
    expect(
      approvalUsability(
        { expiresAt: new Date('2026-12-16T12:10:00.000Z'), usedAt: null, revokedAt: null },
        now,
      ),
    ).toBe('ok');
    expect(
      approvalUsability({ expiresAt: new Date('2026-12-16T11:00:00.000Z'), usedAt: null }, now),
    ).toBe('expired');
    expect(
      approvalUsability(
        {
          expiresAt: new Date('2026-12-16T12:10:00.000Z'),
          usedAt: new Date('2026-12-16T11:50:00.000Z'),
        },
        now,
      ),
    ).toBe('used');
    expect(
      approvalUsability(
        {
          expiresAt: new Date('2026-12-16T12:10:00.000Z'),
          usedAt: null,
          revokedAt: new Date('2026-12-16T11:55:00.000Z'),
        },
        now,
      ),
    ).toBe('revoked');
  });

  it('copies only the cited excerpts into the draft', () => {
    const text = draftSummaryText(
      'Summarize alpha',
      [
        { contextItemId: 'a', title: 'ops/alpha.md', contentText: 'alpha body one' },
        { contextItemId: 'b', title: 'other.md', contentText: 'hidden body' },
      ],
      ['a'],
    );
    expect(text).toContain('alpha body one');
    expect(text).not.toContain('hidden body');
  });
});
