import type { Database } from '@hive/database';
import {
  answerFromProposedClaims,
  extractiveAnswer,
  type AnswerClaim,
  type ContextAnswer,
  type PackItemForAnswer,
} from '@hive/domain';
import {
  assembleProjectContextPack,
  assembleWorkspaceContextPack,
  type EvidenceInput,
} from './context-assemble.js';

export type AnswerModelConfig = {
  url?: string | undefined;
  apiKey?: string | undefined;
};

type ProposedAnswer = {
  claims: AnswerClaim[];
};

async function proposeWithModel(
  model: AnswerModelConfig,
  question: string,
  items: PackItemForAnswer[],
): Promise<ProposedAnswer | null> {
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
    const body = (await response.json()) as { claims?: AnswerClaim[] };
    if (!Array.isArray(body.claims)) return null;
    return { claims: body.claims };
  } catch {
    return null;
  }
}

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

async function answerFromItems(
  question: string,
  items: PackItemForAnswer[],
  model: AnswerModelConfig,
): Promise<ContextAnswer> {
  const proposed = await proposeWithModel(model, question, items);
  if (proposed) {
    const answered = answerFromProposedClaims(proposed.claims, items);
    if (answered.status === 'answered') return answered;
  }
  return extractiveAnswer(question, items);
}

export async function answerProjectContext(
  db: Database,
  userId: string,
  projectId: string,
  input: { question: string; evidence: EvidenceInput[] },
  model: AnswerModelConfig = {},
): Promise<ContextAnswer> {
  const pack = await assembleProjectContextPack(db, userId, projectId, input.evidence);
  return answerFromItems(input.question, packItems(pack.included), model);
}

export async function answerWorkspaceContext(
  db: Database,
  userId: string,
  workspaceId: string,
  input: { question: string; evidence: EvidenceInput[] },
  model: AnswerModelConfig = {},
): Promise<ContextAnswer> {
  const pack = await assembleWorkspaceContextPack(db, userId, workspaceId, input.evidence);
  return answerFromItems(input.question, packItems(pack.included), model);
}
