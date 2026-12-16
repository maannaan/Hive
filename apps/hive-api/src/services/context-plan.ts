import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '@hive/database';
import { contextPlanSteps, contextPlans } from '@hive/database';
import {
  DomainError,
  planFromProposal,
  proposeDeterministicPlan,
  type ContextPlan,
  type PackItemForAnswer,
  type PlanStep,
} from '@hive/domain';
import { requireProjectAccess, requireWorkspaceAccess } from './authorization.js';
import {
  assembleProjectContextPack,
  assembleWorkspaceContextPack,
  type EvidenceInput,
} from './context-assemble.js';

export type PlanModelConfig = {
  url?: string | undefined;
  apiKey?: string | undefined;
};

export type StoredContextPlan = ContextPlan & { id: string };

type ProposedPlan = {
  steps: PlanStep[];
};

function packItems(
  included: Array<{
    evidenceRef: { contextItemId: string };
    title: string | null;
    contentText: string;
  }>,
): PackItemForAnswer[] {
  return included.map((item) => ({
    contextItemId: item.evidenceRef.contextItemId,
    title: item.title,
    contentText: item.contentText,
  }));
}

async function proposeWithModel(
  model: PlanModelConfig,
  question: string,
  items: PackItemForAnswer[],
): Promise<ProposedPlan | null> {
  if (!model.url || !model.apiKey || items.length === 0) return null;
  try {
    const response = await fetch(model.url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        authorization: `Bearer ${model.apiKey}`,
      },
      body: JSON.stringify({
        question,
        items: items.map((item) => ({
          contextItemId: item.contextItemId,
          title: item.title,
          contentText: item.contentText,
        })),
      }),
      signal: AbortSignal.timeout(15_000),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { steps?: PlanStep[] };
    if (!Array.isArray(body.steps)) return null;
    return { steps: body.steps };
  } catch {
    return null;
  }
}

async function persistPlan(
  db: Database,
  scope: {
    organizationId: string;
    projectId?: string;
    workspaceId?: string;
    createdByUserId: string;
  },
  plan: ContextPlan,
  items: PackItemForAnswer[],
): Promise<StoredContextPlan> {
  const [row] = await db
    .insert(contextPlans)
    .values({
      organizationId: scope.organizationId,
      ...(scope.projectId !== undefined ? { projectId: scope.projectId } : {}),
      ...(scope.workspaceId !== undefined ? { workspaceId: scope.workspaceId } : {}),
      createdByUserId: scope.createdByUserId,
      status: plan.status,
      goal: plan.goal,
      risk: plan.risk,
      packItemIds: items.map((item) => item.contextItemId),
      packExcerpts: items.map((item) => ({
        contextItemId: item.contextItemId,
        title: item.title,
        contentText: item.contentText,
      })),
    })
    .returning();
  if (!row) throw new DomainError('INVARIANT_VIOLATION', 'Plan was not stored');
  if (plan.steps.length > 0) {
    await db.insert(contextPlanSteps).values(
      plan.steps.map((step, position) => ({
        planId: row.id,
        position,
        stepKey: step.stepId,
        title: step.title,
        capability: step.capability,
        dependsOn: step.dependsOn,
        risk: step.risk,
        acceptanceCheck: step.acceptanceCheck,
        contextItemIds: step.contextItemIds,
      })),
    );
  }
  return { id: row.id, ...plan };
}

async function planFromItems(
  db: Database,
  scope: {
    organizationId: string;
    projectId?: string;
    workspaceId?: string;
    createdByUserId: string;
  },
  question: string,
  items: PackItemForAnswer[],
  model: PlanModelConfig,
): Promise<StoredContextPlan> {
  const proposed = await proposeWithModel(model, question, items);
  const fromModel = proposed ? planFromProposal(proposed, question, items) : null;
  const plan = fromModel ?? proposeDeterministicPlan(question, items);
  return persistPlan(db, scope, plan, items);
}

export async function planProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  input: { question: string; evidence: EvidenceInput[] },
  model: PlanModelConfig = {},
): Promise<StoredContextPlan> {
  const access = await requireProjectAccess(db, userId, projectId);
  const pack = await assembleProjectContextPack(db, userId, projectId, input.evidence);
  return planFromItems(
    db,
    {
      organizationId: access.project.organizationId,
      projectId,
      createdByUserId: userId,
    },
    input.question,
    packItems(pack.included),
    model,
  );
}

export async function planWorkspaceContext(
  db: Database,
  userId: string,
  workspaceId: string,
  input: { question: string; evidence: EvidenceInput[] },
  model: PlanModelConfig = {},
): Promise<StoredContextPlan> {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);
  const pack = await assembleWorkspaceContextPack(db, userId, workspaceId, input.evidence);
  return planFromItems(
    db,
    {
      organizationId: access.project.organizationId,
      workspaceId,
      createdByUserId: userId,
    },
    input.question,
    packItems(pack.included),
    model,
  );
}

async function readStoredPlan(db: Database, planId: string): Promise<StoredContextPlan | null> {
  const rows = await db.select().from(contextPlans).where(eq(contextPlans.id, planId)).limit(1);
  const row = rows[0];
  if (!row) return null;
  const steps = await db
    .select()
    .from(contextPlanSteps)
    .where(eq(contextPlanSteps.planId, planId))
    .orderBy(asc(contextPlanSteps.position));
  return {
    id: row.id,
    schemaVersion: 'context_plan.v1',
    status: row.status,
    goal: row.goal,
    risk: row.risk,
    steps: steps.map((step) => ({
      stepId: step.stepKey,
      title: step.title,
      capability: step.capability as StoredContextPlan['steps'][number]['capability'],
      dependsOn: step.dependsOn,
      risk: step.risk,
      acceptanceCheck: step.acceptanceCheck,
      contextItemIds: step.contextItemIds,
    })),
  };
}

export async function getProjectPlan(
  db: Database,
  userId: string,
  projectId: string,
  planId: string,
): Promise<StoredContextPlan> {
  await requireProjectAccess(db, userId, projectId);
  const rows = await db
    .select({ id: contextPlans.id })
    .from(contextPlans)
    .where(and(eq(contextPlans.id, planId), eq(contextPlans.projectId, projectId)))
    .limit(1);
  if (!rows[0]) throw new DomainError('NOT_FOUND', 'Plan not found');
  const plan = await readStoredPlan(db, planId);
  if (!plan) throw new DomainError('NOT_FOUND', 'Plan not found');
  return plan;
}

export async function getWorkspacePlan(
  db: Database,
  userId: string,
  workspaceId: string,
  planId: string,
): Promise<StoredContextPlan> {
  await requireWorkspaceAccess(db, userId, workspaceId);
  const rows = await db
    .select({ id: contextPlans.id })
    .from(contextPlans)
    .where(and(eq(contextPlans.id, planId), eq(contextPlans.workspaceId, workspaceId)))
    .limit(1);
  if (!rows[0]) throw new DomainError('NOT_FOUND', 'Plan not found');
  const plan = await readStoredPlan(db, planId);
  if (!plan) throw new DomainError('NOT_FOUND', 'Plan not found');
  return plan;
}
