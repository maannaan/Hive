import { createHash } from 'node:crypto';
import { and, eq, gt, inArray, isNull } from 'drizzle-orm';
import type { Database } from '@hive/database';
import {
  actionApprovals,
  actionDrafts,
  contextPlans,
  contextPlanSteps,
  projectContextShares,
  workspaceContextItems,
  workspaces,
} from '@hive/database';
import {
  APPROVAL_TTL_MS,
  DomainError,
  approvalScopeKey,
  approvalUsability,
  assertExecutableDraftCapability,
  draftSummaryText,
  isShareDiscoverable,
  type PackExcerpt,
} from '@hive/domain';
import { writeAuditEvent } from './audit.js';
import { requireProjectAccess, requireWorkspaceAccess } from './authorization.js';

type PlanRow = typeof contextPlans.$inferSelect;
type StepRow = typeof contextPlanSteps.$inferSelect;

function digestFor(plan: PlanRow, step: StepRow): string {
  return createHash('sha256')
    .update(
      approvalScopeKey({
        planId: plan.id,
        stepId: step.stepKey,
        capability: step.capability,
        goal: plan.goal,
        acceptanceCheck: step.acceptanceCheck,
        contextItemIds: step.contextItemIds,
      }),
    )
    .digest('hex');
}

async function assertProjectItemsStillShared(
  db: Database,
  projectId: string,
  contextItemIds: readonly string[],
): Promise<void> {
  if (contextItemIds.length === 0) {
    throw new DomainError('VALIDATION_ERROR', 'Draft step cites no context');
  }
  const rows = await db
    .select({
      share: projectContextShares,
      item: workspaceContextItems,
      workspace: workspaces,
    })
    .from(projectContextShares)
    .innerJoin(
      workspaceContextItems,
      eq(workspaceContextItems.id, projectContextShares.sourceContextItemId),
    )
    .innerJoin(workspaces, eq(workspaces.id, projectContextShares.sourceWorkspaceId))
    .where(
      and(
        eq(projectContextShares.projectId, projectId),
        inArray(projectContextShares.sourceContextItemId, [...contextItemIds]),
      ),
    );
  for (const contextItemId of contextItemIds) {
    const match = rows.find((row) => row.item.id === contextItemId);
    if (
      !match ||
      !isShareDiscoverable({
        shareStatus: match.share.status,
        sourceItemStatus: match.item.status,
        workspaceStatus: match.workspace.status,
        workspacePermissions: match.workspace.permissions,
        userRemovedAt: match.share.userRemovedAt,
      })
    ) {
      throw new DomainError('CONFLICT', 'A cited item is no longer shared into this project');
    }
  }
}

async function assertWorkspaceItemsStillActive(
  db: Database,
  workspaceId: string,
  contextItemIds: readonly string[],
): Promise<void> {
  const rows = await db
    .select({ item: workspaceContextItems, workspace: workspaces })
    .from(workspaceContextItems)
    .innerJoin(workspaces, eq(workspaces.id, workspaceContextItems.workspaceId))
    .where(
      and(
        eq(workspaceContextItems.workspaceId, workspaceId),
        inArray(workspaceContextItems.id, [...contextItemIds]),
      ),
    );
  for (const contextItemId of contextItemIds) {
    const match = rows.find((row) => row.item.id === contextItemId);
    if (!match || match.item.status !== 'active' || match.workspace.status !== 'active') {
      throw new DomainError('CONFLICT', 'A cited item is no longer active in this workspace');
    }
  }
}

async function loadStep(
  db: Database,
  planId: string,
  stepId: string,
  scope: { projectId?: string; workspaceId?: string },
): Promise<{ plan: PlanRow; step: StepRow }> {
  const plans = await db
    .select()
    .from(contextPlans)
    .where(
      and(
        eq(contextPlans.id, planId),
        scope.projectId ? eq(contextPlans.projectId, scope.projectId) : eq(contextPlans.id, planId),
        scope.workspaceId
          ? eq(contextPlans.workspaceId, scope.workspaceId)
          : eq(contextPlans.id, planId),
      ),
    )
    .limit(1);
  const plan = plans[0];
  if (!plan) throw new DomainError('NOT_FOUND', 'Plan not found');
  const steps = await db
    .select()
    .from(contextPlanSteps)
    .where(and(eq(contextPlanSteps.planId, planId), eq(contextPlanSteps.stepKey, stepId)))
    .limit(1);
  const step = steps[0];
  if (!step) throw new DomainError('NOT_FOUND', 'Plan step not found');
  assertExecutableDraftCapability(step.capability);
  if (scope.projectId)
    await assertProjectItemsStillShared(db, scope.projectId, step.contextItemIds);
  if (scope.workspaceId) {
    await assertWorkspaceItemsStillActive(db, scope.workspaceId, step.contextItemIds);
  }
  return { plan, step };
}

export async function requestProjectDraftApproval(
  db: Database,
  userId: string,
  projectId: string,
  planId: string,
  stepId: string,
) {
  const access = await requireProjectAccess(db, userId, projectId);
  const { plan, step } = await loadStep(db, planId, stepId, { projectId });
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
  const [row] = await db
    .insert(actionApprovals)
    .values({
      organizationId: access.project.organizationId,
      projectId,
      planId,
      stepKey: step.stepKey,
      capability: step.capability,
      requestedByUserId: userId,
      inputDigest: digestFor(plan, step),
      expiresAt,
    })
    .returning();
  if (!row) throw new DomainError('INVARIANT_VIOLATION', 'Approval was not stored');
  await writeAuditEvent(db, {
    action: 'plan.approval.requested',
    resourceType: 'action_approval',
    resourceId: row.id,
    actorUserId: userId,
    organizationId: access.project.organizationId,
    projectId,
    metadata: { planId, stepId: step.stepKey, capability: step.capability },
  });
  return {
    approvalId: row.id,
    planId,
    stepId: step.stepKey,
    capability: 'draft_summary' as const,
    expiresAt: row.expiresAt.toISOString(),
  };
}

export async function requestWorkspaceDraftApproval(
  db: Database,
  userId: string,
  workspaceId: string,
  planId: string,
  stepId: string,
) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  const { plan, step } = await loadStep(db, planId, stepId, { workspaceId });
  const expiresAt = new Date(Date.now() + APPROVAL_TTL_MS);
  const [row] = await db
    .insert(actionApprovals)
    .values({
      organizationId: access.project.organizationId,
      workspaceId,
      planId,
      stepKey: step.stepKey,
      capability: step.capability,
      requestedByUserId: userId,
      inputDigest: digestFor(plan, step),
      expiresAt,
    })
    .returning();
  if (!row) throw new DomainError('INVARIANT_VIOLATION', 'Approval was not stored');
  await writeAuditEvent(db, {
    action: 'plan.approval.requested',
    resourceType: 'action_approval',
    resourceId: row.id,
    actorUserId: userId,
    organizationId: access.project.organizationId,
    workspaceId,
    metadata: { planId, stepId: step.stepKey, capability: step.capability },
  });
  return {
    approvalId: row.id,
    planId,
    stepId: step.stepKey,
    capability: 'draft_summary' as const,
    expiresAt: row.expiresAt.toISOString(),
  };
}

async function writeDraftForApproval(
  db: Database,
  userId: string,
  approvalId: string,
  scope: { projectId?: string; workspaceId?: string },
) {
  const approvals = await db
    .select()
    .from(actionApprovals)
    .where(eq(actionApprovals.id, approvalId))
    .limit(1);
  const approval = approvals[0];
  if (!approval) throw new DomainError('NOT_FOUND', 'Approval not found');
  if (scope.projectId && approval.projectId !== scope.projectId) {
    throw new DomainError('NOT_FOUND', 'Approval not found');
  }
  if (scope.workspaceId && approval.workspaceId !== scope.workspaceId) {
    throw new DomainError('NOT_FOUND', 'Approval not found');
  }
  if (approval.requestedByUserId !== userId) {
    throw new DomainError('FORBIDDEN', 'This approval belongs to another person');
  }
  const usability = approvalUsability(
    { expiresAt: approval.expiresAt, usedAt: approval.usedAt, revokedAt: approval.revokedAt },
    new Date(),
  );
  if (usability === 'revoked') throw new DomainError('CONFLICT', 'Approval was revoked');
  if (usability === 'used') throw new DomainError('CONFLICT', 'Approval was already used');
  if (usability === 'expired') throw new DomainError('CONFLICT', 'Approval has expired');

  const { plan, step } = await loadStep(db, approval.planId, approval.stepKey, scope);
  if (digestFor(plan, step) !== approval.inputDigest) {
    throw new DomainError('CONFLICT', 'Approval does not match this plan step');
  }

  const body = draftSummaryText(plan.goal, plan.packExcerpts as PackExcerpt[], step.contextItemIds);
  const claimedAt = new Date();

  return db.transaction(async (tx) => {
    const [claimed] = await tx
      .update(actionApprovals)
      .set({ usedAt: claimedAt })
      .where(
        and(
          eq(actionApprovals.id, approval.id),
          isNull(actionApprovals.usedAt),
          isNull(actionApprovals.revokedAt),
          gt(actionApprovals.expiresAt, claimedAt),
        ),
      )
      .returning();
    if (!claimed) {
      throw new DomainError('CONFLICT', 'Approval is no longer usable');
    }

    const existing = await tx
      .select()
      .from(actionDrafts)
      .where(eq(actionDrafts.approvalId, approval.id))
      .limit(1);
    let draft = existing[0];
    if (!draft) {
      const [created] = await tx
        .insert(actionDrafts)
        .values({
          approvalId: approval.id,
          planId: plan.id,
          stepKey: step.stepKey,
          status: 'pending',
          body: '',
        })
        .returning();
      draft = created;
    }
    if (!draft) throw new DomainError('INVARIANT_VIOLATION', 'Draft was not stored');

    const [written] = await tx
      .update(actionDrafts)
      .set({ status: 'written', body, updatedAt: claimedAt })
      .where(eq(actionDrafts.id, draft.id))
      .returning();
    if (!written) throw new DomainError('INVARIANT_VIOLATION', 'Draft was not written');

    await writeAuditEvent(tx as unknown as Database, {
      action: 'plan.draft.written',
      resourceType: 'action_draft',
      resourceId: written.id,
      actorUserId: userId,
      organizationId: approval.organizationId,
      ...(approval.projectId ? { projectId: approval.projectId } : {}),
      ...(approval.workspaceId ? { workspaceId: approval.workspaceId } : {}),
      metadata: { planId: plan.id, stepId: step.stepKey, capability: step.capability },
    });

    return {
      id: written.id,
      approvalId: approval.id,
      planId: plan.id,
      stepId: step.stepKey,
      status: 'written' as const,
      body,
    };
  });
}

async function revokeApprovalForScope(
  db: Database,
  userId: string,
  planId: string,
  approvalId: string,
  scope: { projectId?: string; workspaceId?: string },
) {
  const rows = await db
    .select()
    .from(actionApprovals)
    .where(eq(actionApprovals.id, approvalId))
    .limit(1);
  const approval = rows[0];
  if (
    !approval ||
    approval.planId !== planId ||
    (scope.projectId && approval.projectId !== scope.projectId) ||
    (scope.workspaceId && approval.workspaceId !== scope.workspaceId)
  ) {
    throw new DomainError('NOT_FOUND', 'Approval not found');
  }
  if (approval.requestedByUserId !== userId) {
    throw new DomainError('FORBIDDEN', 'This approval belongs to another person');
  }
  const usability = approvalUsability(
    { expiresAt: approval.expiresAt, usedAt: approval.usedAt, revokedAt: approval.revokedAt },
    new Date(),
  );
  if (usability === 'used') throw new DomainError('CONFLICT', 'Approval was already used');
  if (usability === 'revoked') throw new DomainError('CONFLICT', 'Approval was already revoked');
  if (usability === 'expired') throw new DomainError('CONFLICT', 'Approval has expired');

  const revokedAt = new Date();
  const [revoked] = await db
    .update(actionApprovals)
    .set({ revokedAt })
    .where(
      and(
        eq(actionApprovals.id, approval.id),
        isNull(actionApprovals.usedAt),
        isNull(actionApprovals.revokedAt),
        gt(actionApprovals.expiresAt, revokedAt),
      ),
    )
    .returning();
  if (!revoked) {
    throw new DomainError('CONFLICT', 'Approval is no longer revocable');
  }

  await writeAuditEvent(db, {
    action: 'plan.approval.revoked',
    resourceType: 'action_approval',
    resourceId: approval.id,
    actorUserId: userId,
    organizationId: approval.organizationId,
    ...(scope.projectId ? { projectId: scope.projectId } : {}),
    ...(scope.workspaceId ? { workspaceId: scope.workspaceId } : {}),
    metadata: { planId, stepId: approval.stepKey, capability: approval.capability },
  });

  return {
    approvalId: approval.id,
    planId,
    stepId: approval.stepKey,
    revokedAt: revoked.revokedAt!.toISOString(),
  };
}

export async function revokeProjectDraftApproval(
  db: Database,
  userId: string,
  projectId: string,
  planId: string,
  approvalId: string,
) {
  await requireProjectAccess(db, userId, projectId);
  return revokeApprovalForScope(db, userId, planId, approvalId, { projectId });
}

export async function revokeWorkspaceDraftApproval(
  db: Database,
  userId: string,
  workspaceId: string,
  planId: string,
  approvalId: string,
) {
  await requireWorkspaceAccess(db, userId, workspaceId);
  return revokeApprovalForScope(db, userId, planId, approvalId, { workspaceId });
}

export async function writeProjectDraft(
  db: Database,
  userId: string,
  projectId: string,
  planId: string,
  approvalId: string,
) {
  await requireProjectAccess(db, userId, projectId);
  const approval = await db
    .select({ planId: actionApprovals.planId })
    .from(actionApprovals)
    .where(eq(actionApprovals.id, approvalId))
    .limit(1);
  if (approval[0]?.planId !== planId) throw new DomainError('NOT_FOUND', 'Approval not found');
  return writeDraftForApproval(db, userId, approvalId, { projectId });
}

export async function writeWorkspaceDraft(
  db: Database,
  userId: string,
  workspaceId: string,
  planId: string,
  approvalId: string,
) {
  await requireWorkspaceAccess(db, userId, workspaceId);
  const approval = await db
    .select({ planId: actionApprovals.planId })
    .from(actionApprovals)
    .where(eq(actionApprovals.id, approvalId))
    .limit(1);
  if (approval[0]?.planId !== planId) throw new DomainError('NOT_FOUND', 'Approval not found');
  return writeDraftForApproval(db, userId, approvalId, { workspaceId });
}

export async function getProjectDraft(
  db: Database,
  userId: string,
  projectId: string,
  planId: string,
  draftId: string,
) {
  await requireProjectAccess(db, userId, projectId);
  const rows = await db
    .select()
    .from(actionDrafts)
    .where(and(eq(actionDrafts.id, draftId), eq(actionDrafts.planId, planId)))
    .limit(1);
  const draft = rows[0];
  if (!draft) throw new DomainError('NOT_FOUND', 'Draft not found');
  const plan = await db
    .select({ projectId: contextPlans.projectId })
    .from(contextPlans)
    .where(eq(contextPlans.id, planId))
    .limit(1);
  if (plan[0]?.projectId !== projectId) throw new DomainError('NOT_FOUND', 'Draft not found');
  return {
    id: draft.id,
    approvalId: draft.approvalId,
    planId: draft.planId,
    stepId: draft.stepKey,
    status: draft.status,
    body: draft.body,
  };
}
