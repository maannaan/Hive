import { DomainError } from './errors.js';
import type { ProjectShareStatus, WorkspacePermissions, WorkspaceStatus } from './types.js';
import type { ContextItemStatus, ContextItemType } from './context.js';

/**
 * Eligibility for project-level discovery of a share row.
 * Re-evaluated on every API request — never trust client flags.
 */
export function isShareDiscoverable(input: {
  shareStatus: ProjectShareStatus;
  sourceItemStatus: ContextItemStatus;
  workspaceStatus: WorkspaceStatus;
  workspacePermissions: WorkspacePermissions;
  /** Sticky user opt-out; when set, share is never discoverable. */
  userRemovedAt?: Date | string | null;
}): boolean {
  return (
    input.shareStatus === 'active' &&
    input.sourceItemStatus === 'active' &&
    input.workspaceStatus === 'active' &&
    input.workspacePermissions.shareToProject === true &&
    !input.userRemovedAt
  );
}

export function assertShareDiscoverable(input: Parameters<typeof isShareDiscoverable>[0]): void {
  if (!isShareDiscoverable(input)) {
    throw new DomainError('NOT_FOUND', 'Shared project context not found');
  }
}

/** Whether response may include source contentText for this item type. */
export function canExposeSharedContent(
  itemType: ContextItemType,
  permissions: WorkspacePermissions,
): boolean {
  if (itemType === 'document' || itemType === 'config') {
    return permissions.shareFiles === true;
  }
  return permissions.shareContext === true;
}
