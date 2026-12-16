import type { Database } from '@hive/database';
import {
  CONTEXT_PACK_BOUNDS,
  CONTEXT_PACK_SCHEMA_VERSION,
  evidenceRefDedupeKey,
  evaluateContentForPack,
  isDomainError,
  MAX_CONTEXT_PACK_TOTAL_CHARS,
  type ContextItemType,
  type ContextPackOmissionReason,
} from '@hive/domain';
import { requireProjectAccess, requireWorkspaceAccess } from './authorization.js';
import { getContextItem } from './context.js';
import { getSharedProjectContext } from './project-context.js';

export type EvidenceInput = {
  evidenceRef: {
    contextItemId: string;
    scope: 'project_shared' | 'workspace_local';
    shareId?: string | undefined;
  };
  expectedContentHash?: string | undefined;
};

type IncludedItem = {
  evidenceRef: EvidenceInput['evidenceRef'];
  provenance: {
    projectId: string;
    workspaceId: string;
    workspaceName: string;
    itemType: ContextItemType;
    relativePath: string | null;
    contentHash: string;
  };
  title: string | null;
  contentText: string;
  contentChars: number;
};

type OmittedItem = {
  evidenceRef: EvidenceInput['evidenceRef'];
  reason: ContextPackOmissionReason;
};

function finalizePack(included: IncludedItem[], omitted: OmittedItem[], requested: number) {
  const totalContentChars = included.reduce((sum, item) => sum + item.contentChars, 0);
  return {
    schemaVersion: CONTEXT_PACK_SCHEMA_VERSION,
    included,
    omitted,
    bounds: { ...CONTEXT_PACK_BOUNDS },
    stats: {
      requested,
      included: included.length,
      omitted: omitted.length,
      totalContentChars,
    },
  };
}

/**
 * Project-scoped assemble: project_shared refs only.
 * Authorization via getSharedProjectContext (share eligibility + sticky removal).
 */
export async function assembleProjectContextPack(
  db: Database,
  userId: string,
  projectId: string,
  evidence: EvidenceInput[],
) {
  await requireProjectAccess(db, userId, projectId);

  const included: IncludedItem[] = [];
  const omitted: OmittedItem[] = [];
  const seen = new Set<string>();
  let remaining = MAX_CONTEXT_PACK_TOTAL_CHARS;

  for (const entry of evidence) {
    const ref = {
      contextItemId: entry.evidenceRef.contextItemId,
      scope: entry.evidenceRef.scope,
      ...(entry.evidenceRef.shareId ? { shareId: entry.evidenceRef.shareId } : {}),
    };

    if (ref.scope !== 'project_shared' || !ref.shareId) {
      omitted.push({ evidenceRef: ref, reason: 'scope_mismatch' });
      continue;
    }

    const key = evidenceRefDedupeKey(ref);
    if (seen.has(key)) {
      omitted.push({ evidenceRef: ref, reason: 'duplicate' });
      continue;
    }
    seen.add(key);

    let shared: Awaited<ReturnType<typeof getSharedProjectContext>>;
    try {
      shared = await getSharedProjectContext(db, userId, projectId, ref.shareId);
    } catch (error) {
      if (isDomainError(error)) {
        omitted.push({ evidenceRef: ref, reason: 'unavailable' });
        continue;
      }
      throw error;
    }

    const item = shared.item;
    if (item.sourceContextItemId !== ref.contextItemId || item.projectId !== projectId) {
      omitted.push({ evidenceRef: ref, reason: 'unavailable' });
      continue;
    }

    if (entry.expectedContentHash !== undefined && entry.expectedContentHash !== item.contentHash) {
      omitted.push({ evidenceRef: ref, reason: 'content_changed' });
      continue;
    }

    if (item.contentText === null || item.contentText === undefined) {
      omitted.push({ evidenceRef: ref, reason: 'content_not_exposed' });
      continue;
    }

    const fit = evaluateContentForPack(item.contentText, remaining);
    if (!fit.ok) {
      omitted.push({ evidenceRef: ref, reason: fit.reason });
      continue;
    }

    included.push({
      evidenceRef: ref,
      provenance: {
        projectId: item.projectId,
        workspaceId: item.sourceWorkspaceId,
        workspaceName: item.sourceWorkspaceName,
        itemType: item.itemType as ContextItemType,
        relativePath: item.relativePath,
        contentHash: item.contentHash,
      },
      title: item.relativePath,
      contentText: item.contentText,
      contentChars: fit.chars,
    });
    remaining -= fit.chars;
  }

  return finalizePack(included, omitted, evidence.length);
}

/**
 * Workspace-scoped assemble: workspace_local refs only.
 * Authorization via getContextItem (org-member workspace ACL preserved).
 */
export async function assembleWorkspaceContextPack(
  db: Database,
  userId: string,
  workspaceId: string,
  evidence: EvidenceInput[],
) {
  const access = await requireWorkspaceAccess(db, userId, workspaceId);

  const included: IncludedItem[] = [];
  const omitted: OmittedItem[] = [];
  const seen = new Set<string>();
  let remaining = MAX_CONTEXT_PACK_TOTAL_CHARS;

  for (const entry of evidence) {
    const ref = {
      contextItemId: entry.evidenceRef.contextItemId,
      scope: entry.evidenceRef.scope,
      ...(entry.evidenceRef.shareId ? { shareId: entry.evidenceRef.shareId } : {}),
    };

    if (ref.scope !== 'workspace_local' || ref.shareId !== undefined) {
      omitted.push({ evidenceRef: ref, reason: 'scope_mismatch' });
      continue;
    }

    const key = evidenceRefDedupeKey(ref);
    if (seen.has(key)) {
      omitted.push({ evidenceRef: ref, reason: 'duplicate' });
      continue;
    }
    seen.add(key);

    let item: Awaited<ReturnType<typeof getContextItem>>;
    try {
      item = await getContextItem(db, userId, ref.contextItemId);
    } catch (error) {
      if (isDomainError(error)) {
        omitted.push({ evidenceRef: ref, reason: 'unavailable' });
        continue;
      }
      throw error;
    }

    if (item.workspaceId !== workspaceId) {
      omitted.push({ evidenceRef: ref, reason: 'unavailable' });
      continue;
    }

    if (entry.expectedContentHash !== undefined && entry.expectedContentHash !== item.contentHash) {
      omitted.push({ evidenceRef: ref, reason: 'content_changed' });
      continue;
    }

    const contentText = item.contentText ?? '';
    if (item.contentText === undefined || item.contentText === null) {
      omitted.push({ evidenceRef: ref, reason: 'content_not_exposed' });
      continue;
    }

    const fit = evaluateContentForPack(contentText, remaining);
    if (!fit.ok) {
      omitted.push({ evidenceRef: ref, reason: fit.reason });
      continue;
    }

    included.push({
      evidenceRef: ref,
      provenance: {
        projectId: item.projectId,
        workspaceId: item.workspaceId,
        workspaceName: access.workspace.name,
        itemType: item.itemType as ContextItemType,
        relativePath: item.relativePath,
        contentHash: item.contentHash,
      },
      title: item.relativePath,
      contentText,
      contentChars: fit.chars,
    });
    remaining -= fit.chars;
  }

  return finalizePack(included, omitted, evidence.length);
}
