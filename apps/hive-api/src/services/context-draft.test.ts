import { describe, expect, it, vi } from 'vitest';
import type { Database } from '@hive/database';
import { writeProjectDraft } from './context-draft.js';

describe('writeProjectDraft transaction boundary', () => {
  it('rolls back approval claim if draft persistence fails inside db.transaction', async () => {
    const approvalId = '00000000-0000-4000-8000-000000000010';
    const planId = '00000000-0000-4000-8000-000000000020';
    const projectId = '00000000-0000-4000-8000-000000000030';
    const userId = '00000000-0000-4000-8000-000000000040';
    const orgId = '00000000-0000-4000-8000-000000000050';
    const itemId = '00000000-0000-4000-8000-000000000060';

    const future = new Date(Date.now() + 60_000);
    const { approvalScopeKey } = await import('@hive/domain');
    const { createHash } = await import('node:crypto');
    const digest = createHash('sha256')
      .update(
        approvalScopeKey({
          planId,
          stepId: 'step-1',
          capability: 'draft_summary',
          goal: 'Goal',
          acceptanceCheck: 'Check',
          contextItemIds: [itemId],
        }),
      )
      .digest('hex');

    let selectCount = 0;
    const selectResults = [
      // requireProjectAccess: project + membership + organization
      [
        {
          project: { id: projectId, organizationId: orgId },
          membership: { id: 'm1', organizationId: orgId, userId, role: 'owner' },
          organization: { id: orgId, name: 'Org' },
        },
      ],
      // writeProjectDraft: approval planId check
      [{ planId }],
      // writeDraftForApproval: approval row
      [
        {
          id: approvalId,
          organizationId: orgId,
          projectId,
          workspaceId: null,
          planId,
          stepKey: 'step-1',
          capability: 'draft_summary',
          requestedByUserId: userId,
          inputDigest: digest,
          expiresAt: future,
          usedAt: null,
          revokedAt: null,
        },
      ],
      // loadStep: plan
      [
        {
          id: planId,
          projectId,
          goal: 'Goal',
          packExcerpts: [{ contextItemId: itemId, title: 'doc.md', contentText: 'Body' }],
        },
      ],
      // loadStep: step
      [
        {
          planId,
          stepKey: 'step-1',
          capability: 'draft_summary',
          acceptanceCheck: 'Check',
          contextItemIds: [itemId],
        },
      ],
      // assertProjectItemsStillShared
      [
        {
          share: { status: 'active', userRemovedAt: null },
          item: { id: itemId, status: 'active' },
          workspace: {
            status: 'active',
            permissions: {
              shareContext: true,
              shareFiles: true,
              shareCommands: false,
              allowInboundSync: true,
              shareToProject: true,
            },
          },
        },
      ],
    ];

    const makeSelectChain = () => {
      const idx = selectCount++;
      const rows = selectResults[idx] ?? [];
      const chain: Record<string, unknown> = {
        from: () => chain,
        innerJoin: () => chain,
        where: () => chain,
        limit: async () => rows,
        then: (resolve: (val: unknown) => void) => resolve(rows),
      };
      return chain;
    };

    const fakeTx = {
      update: vi.fn(() => ({
        set: vi.fn(() => ({
          where: vi.fn(() => ({
            returning: vi.fn(async () => [{ id: approvalId }]),
          })),
        })),
      })),
      select: vi.fn(() => ({
        from: vi.fn(() => ({
          where: vi.fn(() => ({
            limit: vi.fn(async () => []),
          })),
        })),
      })),
      insert: vi.fn(() => ({
        values: vi.fn(() => ({
          returning: vi.fn(async () => {
            throw new Error('simulated crash before draft write');
          }),
        })),
      })),
    };

    const fakeDb = {
      select: vi.fn(() => makeSelectChain()),
      transaction: vi.fn(async (fn: (tx: typeof fakeTx) => Promise<unknown>) => fn(fakeTx)),
    } as unknown as Database;

    await expect(writeProjectDraft(fakeDb, userId, projectId, planId, approvalId)).rejects.toThrow(
      'simulated crash before draft write',
    );
    expect(fakeDb.transaction).toHaveBeenCalledTimes(1);
  });
});
