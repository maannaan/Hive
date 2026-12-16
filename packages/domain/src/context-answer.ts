export const CONTEXT_ANSWER_SCHEMA_VERSION = 'context_answer.v1' as const;

export const MAX_ANSWER_QUESTION_LENGTH = 500;
export const MAX_ANSWER_CLAIM_LENGTH = 240;
export const MAX_ANSWER_TEXT_LENGTH = 2_000;

export type PackItemForAnswer = {
  contextItemId: string;
  title: string | null;
  contentText: string;
};

export type AnswerClaim = {
  status: 'supported' | 'unsupported';
  contextItemId?: string;
  text: string;
};

export type ContextAnswerStatus = 'no_model_configured' | 'answered' | 'uncertain';

export type ContextAnswer = {
  schemaVersion: typeof CONTEXT_ANSWER_SCHEMA_VERSION;
  status: ContextAnswerStatus;
  answer: string;
  claims: AnswerClaim[];
};

const UNGROUNDED_CLAIM = 'Claim was not grounded in the authorized pack.';
const EMPTY_PACK_ANSWER = 'No authorized context was available for this question.';
const NO_MATCH_ANSWER = 'Authorized context did not contain a matching excerpt for this question.';

function uncertain(answer: string): ContextAnswer {
  return {
    schemaVersion: CONTEXT_ANSWER_SCHEMA_VERSION,
    status: 'uncertain',
    answer,
    claims: [],
  };
}

function excerptAround(content: string, tokens: readonly string[]): string {
  const lower = content.toLowerCase();
  let index = -1;
  for (const token of tokens) {
    index = lower.indexOf(token);
    if (index >= 0) break;
  }
  if (index < 0) {
    return content.slice(0, MAX_ANSWER_CLAIM_LENGTH);
  }
  const start = Math.max(0, index - 40);
  const end = Math.min(content.length, index + MAX_ANSWER_CLAIM_LENGTH - 40);
  return content.slice(start, end).slice(0, MAX_ANSWER_CLAIM_LENGTH);
}

function itemCorpus(item: PackItemForAnswer): string {
  return `${item.title ?? ''}\n${item.contentText}`;
}

/**
 * Keep only claims whose text is present in an included pack item.
 * Claims that name an id outside the pack are dropped, including their text.
 */
export function groundAnswerClaims(
  claims: readonly AnswerClaim[],
  items: readonly PackItemForAnswer[],
): AnswerClaim[] {
  const byId = new Map(items.map((item) => [item.contextItemId, item]));
  const grounded: AnswerClaim[] = [];
  for (const claim of claims) {
    const text = claim.text.trim().slice(0, MAX_ANSWER_CLAIM_LENGTH);
    if (claim.status !== 'supported' || !claim.contextItemId || text.length === 0) {
      grounded.push({ status: 'unsupported', text: UNGROUNDED_CLAIM });
      continue;
    }
    const item = byId.get(claim.contextItemId);
    if (!item) {
      continue;
    }
    if (!itemCorpus(item).toLowerCase().includes(text.toLowerCase())) {
      grounded.push({ status: 'unsupported', text: UNGROUNDED_CLAIM });
      continue;
    }
    grounded.push({
      status: 'supported',
      contextItemId: item.contextItemId,
      text,
    });
  }
  return grounded.slice(0, 10);
}

function answerFromClaims(claims: readonly AnswerClaim[]): string {
  return claims
    .filter((claim) => claim.status === 'supported')
    .map((claim) => claim.text)
    .join('\n\n')
    .slice(0, MAX_ANSWER_TEXT_LENGTH);
}

/**
 * Deterministic answer used when no model is configured.
 * Excerpts are copied from included pack items. Nothing is invented.
 */
export function extractiveAnswer(
  question: string,
  items: readonly PackItemForAnswer[],
): ContextAnswer {
  if (items.length === 0) {
    return uncertain(EMPTY_PACK_ANSWER);
  }
  const tokens = [
    ...new Set(
      question
        .trim()
        .toLowerCase()
        .match(/[a-z0-9_]+/g) ?? [],
    ),
  ].slice(0, 32);
  if (tokens.length === 0) {
    return uncertain(NO_MATCH_ANSWER);
  }
  const claims: AnswerClaim[] = [];
  for (const item of items) {
    const haystack = itemCorpus(item).toLowerCase();
    if (!tokens.some((token) => haystack.includes(token))) continue;
    const source = item.contentText.length > 0 ? item.contentText : (item.title ?? '');
    claims.push({
      status: 'supported',
      contextItemId: item.contextItemId,
      text: excerptAround(source, tokens),
    });
  }
  const grounded = groundAnswerClaims(claims, items);
  if (!grounded.some((claim) => claim.status === 'supported')) {
    return uncertain(NO_MATCH_ANSWER);
  }
  return {
    schemaVersion: CONTEXT_ANSWER_SCHEMA_VERSION,
    status: 'no_model_configured',
    answer: answerFromClaims(grounded),
    claims: grounded,
  };
}

/**
 * Turn a model proposal into a pack-bounded answer.
 * The model's free-form answer is discarded. Only grounded claim text is returned.
 */
export function answerFromProposedClaims(
  claims: readonly AnswerClaim[],
  items: readonly PackItemForAnswer[],
): ContextAnswer {
  if (items.length === 0) {
    return uncertain(EMPTY_PACK_ANSWER);
  }
  const grounded = groundAnswerClaims(claims, items);
  const answer = answerFromClaims(grounded);
  if (answer.length === 0) {
    return uncertain(NO_MATCH_ANSWER);
  }
  return {
    schemaVersion: CONTEXT_ANSWER_SCHEMA_VERSION,
    status: 'answered',
    answer,
    claims: grounded,
  };
}
