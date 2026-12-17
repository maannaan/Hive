import type { PackItemForAnswer } from './context-answer.js';

export const CONTEXT_PLAN_SCHEMA_VERSION = 'context_plan.v1' as const;

export const PLAN_CAPABILITIES = [
  {
    name: 'draft_summary',
    risk: 'low',
    description: 'Draft a summary from included pack text. Does not publish or change a workspace.',
  },
  {
    name: 'draft_issue',
    risk: 'low',
    description: 'Draft an issue from included pack text. Does not open an external issue.',
  },
] as const;

export type PlanCapabilityName = (typeof PLAN_CAPABILITIES)[number]['name'];
export type PlanRisk = 'low' | 'medium' | 'high';
export type ContextPlanStatus = 'proposed' | 'uncertain';

export type PlanStep = {
  stepId: string;
  title: string;
  capability: PlanCapabilityName;
  dependsOn: string[];
  risk: PlanRisk;
  acceptanceCheck: string;
  contextItemIds: string[];
};

export type ContextPlan = {
  schemaVersion: typeof CONTEXT_PLAN_SCHEMA_VERSION;
  status: ContextPlanStatus;
  goal: string;
  risk: PlanRisk;
  steps: PlanStep[];
};

const CAPABILITY_NAMES = new Set<string>(PLAN_CAPABILITIES.map((entry) => entry.name));
const STEP_ID = /^[a-z0-9-]{1,40}$/;
const EMPTY_PACK_GOAL = 'No authorized context was available for this plan.';
const NO_MATCH_GOAL = 'Authorized context did not contain a matching excerpt for this plan.';

export function capabilityRegistry(): Array<{
  name: PlanCapabilityName;
  risk: PlanRisk;
  description: string;
}> {
  return PLAN_CAPABILITIES.map((entry) => ({
    name: entry.name,
    risk: entry.risk,
    description: entry.description,
  }));
}

function isCapabilityName(value: string): value is PlanCapabilityName {
  return CAPABILITY_NAMES.has(value);
}

function dependenciesAreAcyclic(steps: readonly PlanStep[]): boolean {
  const ids = new Set(steps.map((step) => step.stepId));
  const indegree = new Map<string, number>();
  const outgoing = new Map<string, string[]>();
  for (const id of ids) {
    indegree.set(id, 0);
    outgoing.set(id, []);
  }
  for (const step of steps) {
    for (const dependency of step.dependsOn) {
      if (!ids.has(dependency) || dependency === step.stepId) return false;
      outgoing.get(dependency)?.push(step.stepId);
      indegree.set(step.stepId, (indegree.get(step.stepId) ?? 0) + 1);
    }
  }
  const queue = [...ids].filter((id) => indegree.get(id) === 0);
  let seen = 0;
  while (queue.length > 0) {
    const id = queue.shift();
    if (!id) break;
    seen += 1;
    for (const next of outgoing.get(id) ?? []) {
      const degree = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, degree);
      if (degree === 0) queue.push(next);
    }
  }
  return seen === ids.size;
}

/**
 * Deterministic plan check. Returns the plan when every step names a registered
 * capability, dependencies are acyclic, and every cited id is in the pack.
 */
export function validateContextPlan(
  plan: ContextPlan,
  packItemIds: readonly string[],
): { ok: true; plan: ContextPlan } | { ok: false; reason: string } {
  const goal = plan.goal.trim().slice(0, 500);
  if (goal.length === 0) return { ok: false, reason: 'Plan goal is empty' };
  const allowed = new Set(packItemIds);
  if (plan.status === 'uncertain') {
    if (plan.steps.length > 0) return { ok: false, reason: 'Uncertain plan cannot contain steps' };
    return {
      ok: true,
      plan: {
        schemaVersion: CONTEXT_PLAN_SCHEMA_VERSION,
        status: 'uncertain',
        goal,
        risk: 'low',
        steps: [],
      },
    };
  }
  if (plan.steps.length === 0 || plan.steps.length > 8) {
    return { ok: false, reason: 'A proposed plan needs between 1 and 8 steps' };
  }
  const seen = new Set<string>();
  const steps: PlanStep[] = [];
  for (const step of plan.steps) {
    const stepId = step.stepId.trim();
    if (!STEP_ID.test(stepId) || seen.has(stepId)) {
      return { ok: false, reason: 'Plan step ids must be unique and lowercase' };
    }
    seen.add(stepId);
    if (!isCapabilityName(step.capability)) {
      return { ok: false, reason: 'Plan step names an unregistered capability' };
    }
    const title = step.title.trim().slice(0, 120);
    const acceptanceCheck = step.acceptanceCheck.trim().slice(0, 240);
    if (title.length === 0 || acceptanceCheck.length === 0) {
      return { ok: false, reason: 'Plan step needs a title and an acceptance check' };
    }
    if (step.contextItemIds.length === 0) {
      return { ok: false, reason: 'Plan step must cite included pack items' };
    }
    for (const contextItemId of step.contextItemIds) {
      if (!allowed.has(contextItemId)) {
        return { ok: false, reason: 'Plan step cites an id outside the pack' };
      }
    }
    steps.push({
      stepId,
      title,
      capability: step.capability,
      dependsOn: [...new Set(step.dependsOn.map((dependency) => dependency.trim()))],
      risk: step.risk === 'medium' || step.risk === 'high' ? step.risk : 'low',
      acceptanceCheck,
      contextItemIds: [...new Set(step.contextItemIds)],
    });
  }
  if (!dependenciesAreAcyclic(steps)) {
    return { ok: false, reason: 'Plan dependencies are missing or cyclic' };
  }
  const risk = steps.some((step) => step.risk === 'high')
    ? 'high'
    : steps.some((step) => step.risk === 'medium')
      ? 'medium'
      : 'low';
  return {
    ok: true,
    plan: {
      schemaVersion: CONTEXT_PLAN_SCHEMA_VERSION,
      status: 'proposed',
      goal,
      risk,
      steps,
    },
  };
}

function uncertain(goal: string): ContextPlan {
  return {
    schemaVersion: CONTEXT_PLAN_SCHEMA_VERSION,
    status: 'uncertain',
    goal,
    risk: 'low',
    steps: [],
  };
}

function matchingItems(question: string, items: readonly PackItemForAnswer[]): PackItemForAnswer[] {
  const tokens = [
    ...new Set(
      question
        .trim()
        .toLowerCase()
        .match(/[a-z0-9_]+/g) ?? [],
    ),
  ].slice(0, 32);
  if (tokens.length === 0) return [];
  return items.filter((item) => {
    const haystack = `${item.title ?? ''}\n${item.contentText}`.toLowerCase();
    return tokens.some((token) => haystack.includes(token));
  });
}

/**
 * Plan used when no model is configured, or when a model proposal fails validation.
 * Steps cite only included pack items. Nothing is executed.
 */
export function proposeDeterministicPlan(
  question: string,
  items: readonly PackItemForAnswer[],
): ContextPlan {
  if (items.length === 0) return uncertain(EMPTY_PACK_GOAL);
  const matched = matchingItems(question, items);
  if (matched.length === 0) return uncertain(NO_MATCH_GOAL);
  const capability: PlanCapabilityName = question.toLowerCase().includes('issue')
    ? 'draft_issue'
    : 'draft_summary';
  const excerpt = (matched[0]?.contentText || matched[0]?.title || 'pack').slice(0, 80);
  const plan: ContextPlan = {
    schemaVersion: CONTEXT_PLAN_SCHEMA_VERSION,
    status: 'proposed',
    goal: question.trim().slice(0, 500),
    risk: 'low',
    steps: [
      {
        stepId: 'step-1',
        title: capability === 'draft_issue' ? 'Draft an issue' : 'Draft a summary',
        capability,
        dependsOn: [],
        risk: 'low',
        acceptanceCheck: `Draft stays inside the pack and mentions "${excerpt}".`.slice(0, 240),
        contextItemIds: matched.map((item) => item.contextItemId),
      },
    ],
  };
  const validated = validateContextPlan(
    plan,
    items.map((item) => item.contextItemId),
  );
  return validated.ok ? validated.plan : uncertain(NO_MATCH_GOAL);
}

export function planFromProposal(
  proposal: { steps?: unknown },
  question: string,
  items: readonly PackItemForAnswer[],
): ContextPlan | null {
  if (!Array.isArray(proposal.steps)) return null;
  const steps: PlanStep[] = [];
  for (const raw of proposal.steps) {
    if (!raw || typeof raw !== 'object') return null;
    const step = raw as Partial<PlanStep>;
    if (typeof step.stepId !== 'string' || typeof step.capability !== 'string') return null;
    if (!isCapabilityName(step.capability)) return null;
    if (typeof step.title !== 'string' || typeof step.acceptanceCheck !== 'string') return null;
    if (!Array.isArray(step.contextItemIds) || !Array.isArray(step.dependsOn)) return null;
    if (!step.contextItemIds.every((id) => typeof id === 'string')) return null;
    if (!step.dependsOn.every((id) => typeof id === 'string')) return null;
    steps.push({
      stepId: step.stepId,
      title: step.title,
      capability: step.capability,
      dependsOn: step.dependsOn,
      risk: step.risk === 'medium' || step.risk === 'high' ? step.risk : 'low',
      acceptanceCheck: step.acceptanceCheck,
      contextItemIds: step.contextItemIds,
    });
  }
  const validated = validateContextPlan(
    {
      schemaVersion: CONTEXT_PLAN_SCHEMA_VERSION,
      status: 'proposed',
      goal: question,
      risk: 'low',
      steps,
    },
    items.map((item) => item.contextItemId),
  );
  return validated.ok ? validated.plan : null;
}
