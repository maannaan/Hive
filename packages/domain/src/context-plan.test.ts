import { describe, expect, it } from 'vitest';
import {
  planFromProposal,
  proposeDeterministicPlan,
  validateContextPlan,
  type ContextPlan,
  type PlanStep,
} from './context-plan.js';
import type { PackItemForAnswer } from './context-answer.js';

const item: PackItemForAnswer = {
  contextItemId: '11111111-1111-4111-8111-111111111111',
  title: 'ops/alpha.md',
  contentText: 'alpha body one',
};

function step(overrides: Partial<PlanStep> = {}): PlanStep {
  return {
    stepId: 'step-1',
    title: 'Draft a summary',
    capability: 'draft_summary',
    dependsOn: [],
    risk: 'low',
    acceptanceCheck: 'Draft stays inside the pack.',
    contextItemIds: [item.contextItemId],
    ...overrides,
  };
}

function proposed(steps: PlanStep[]): ContextPlan {
  return {
    schemaVersion: 'context_plan.v1',
    status: 'proposed',
    goal: 'Summarize alpha',
    risk: 'low',
    steps,
  };
}

describe('proposeDeterministicPlan', () => {
  it('returns uncertainty and no steps when the pack is empty', () => {
    const plan = proposeDeterministicPlan('alpha', []);
    expect(plan.status).toBe('uncertain');
    expect(plan.steps).toEqual([]);
    expect(plan.goal).not.toContain('alpha body');
  });

  it('proposes one registered capability grounded in the pack', () => {
    const plan = proposeDeterministicPlan('Where is the alpha body?', [item]);
    expect(plan.status).toBe('proposed');
    expect(plan.steps[0]?.capability).toBe('draft_summary');
    expect(plan.steps[0]?.contextItemIds).toEqual([item.contextItemId]);
    expect(plan.steps[0]?.acceptanceCheck).toContain('alpha body');
  });

  it('does not invent a plan when nothing in the pack matches', () => {
    const plan = proposeDeterministicPlan('unrelated-term', [item]);
    expect(plan.status).toBe('uncertain');
    expect(plan.steps).toEqual([]);
  });
});

describe('validateContextPlan', () => {
  it('rejects an unregistered capability', () => {
    const result = validateContextPlan(
      proposed([step({ capability: 'delete_database' as 'draft_summary' })]),
      [item.contextItemId],
    );
    expect(result.ok).toBe(false);
  });

  it('rejects a step that cites an id outside the pack', () => {
    const result = validateContextPlan(
      proposed([step({ contextItemIds: ['22222222-2222-4222-8222-222222222222'] })]),
      [item.contextItemId],
    );
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.reason).not.toContain('22222222');
    }
  });

  it('rejects a dependency cycle', () => {
    const result = validateContextPlan(
      proposed([
        step({ stepId: 'step-1', dependsOn: ['step-2'] }),
        step({ stepId: 'step-2', dependsOn: ['step-1'] }),
      ]),
      [item.contextItemId],
    );
    expect(result.ok).toBe(false);
  });
});

describe('planFromProposal', () => {
  it('keeps a proposal that stays inside the pack and the registry', () => {
    const plan = planFromProposal({ steps: [step()] }, 'Summarize alpha', [item]);
    expect(plan?.status).toBe('proposed');
    expect(plan?.steps[0]?.capability).toBe('draft_summary');
  });

  it('drops a proposal that names an id outside the pack', () => {
    const plan = planFromProposal(
      {
        steps: [step({ contextItemIds: ['22222222-2222-4222-8222-222222222222'] })],
      },
      'Summarize alpha',
      [item],
    );
    expect(plan).toBeNull();
  });
});
