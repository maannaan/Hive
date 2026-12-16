import { describe, expect, it } from 'vitest';
import {
  answerFromProposedClaims,
  extractiveAnswer,
  groundAnswerClaims,
  type PackItemForAnswer,
} from './context-answer.js';

const item: PackItemForAnswer = {
  contextItemId: '11111111-1111-4111-8111-111111111111',
  title: 'ops/alpha.md',
  contentText: 'alpha body one',
};

describe('extractiveAnswer', () => {
  it('returns uncertainty and no claims when the pack is empty', () => {
    const answer = extractiveAnswer('alpha', []);
    expect(answer.status).toBe('uncertain');
    expect(answer.claims).toEqual([]);
    expect(answer.answer).not.toContain('alpha body');
  });

  it('copies a matching excerpt and marks that no model is configured', () => {
    const answer = extractiveAnswer('alpha body', [item]);
    expect(answer.status).toBe('no_model_configured');
    expect(answer.claims[0]?.status).toBe('supported');
    expect(answer.claims[0]?.contextItemId).toBe(item.contextItemId);
    expect(answer.answer).toContain('alpha body');
  });

  it('does not invent an answer when nothing in the pack matches', () => {
    const answer = extractiveAnswer('unrelated-term', [item]);
    expect(answer.status).toBe('uncertain');
    expect(answer.claims).toEqual([]);
    expect(answer.answer).not.toContain('alpha body');
  });
});

describe('groundAnswerClaims', () => {
  it('drops a claim that cites an id outside the pack', () => {
    const grounded = groundAnswerClaims(
      [
        {
          status: 'supported',
          contextItemId: '22222222-2222-4222-8222-222222222222',
          text: 'secret from another tenant',
        },
      ],
      [item],
    );
    expect(grounded).toEqual([]);
    expect(JSON.stringify(grounded)).not.toContain('secret from another tenant');
  });

  it('rejects claim text that is not in the named item', () => {
    const grounded = groundAnswerClaims(
      [
        {
          status: 'supported',
          contextItemId: item.contextItemId,
          text: 'fabricated fact',
        },
      ],
      [item],
    );
    expect(grounded).toEqual([
      { status: 'unsupported', text: 'Claim was not grounded in the authorized pack.' },
    ]);
  });
});

describe('answerFromProposedClaims', () => {
  it('answers only with grounded claim text', () => {
    const answer = answerFromProposedClaims(
      [
        {
          status: 'supported',
          contextItemId: item.contextItemId,
          text: 'alpha body',
        },
        {
          status: 'supported',
          contextItemId: '22222222-2222-4222-8222-222222222222',
          text: 'other tenant secret',
        },
      ],
      [item],
    );
    expect(answer.status).toBe('answered');
    expect(answer.answer).toBe('alpha body');
    expect(answer.answer).not.toContain('other tenant secret');
  });
});
