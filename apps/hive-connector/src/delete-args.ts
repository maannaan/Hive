import type { ContextItemType } from '@hive/domain';

const ITEM_TYPES = new Set<ContextItemType>([
  'workspace_metadata',
  'file_inventory',
  'git_status',
  'document',
  'config',
]);

/**
 * Parse `--delete` entries.
 * Preferred: `itemType:relative/path` (e.g. `document:README.md`, `config:package.json`).
 * Bare paths default to `document` for backward compatibility.
 * Null-path types use `itemType:` with empty path (e.g. `git_status:`).
 */
export function parseDeletionEntry(raw: string): {
  itemType: ContextItemType;
  relativePath: string | null;
} {
  const trimmed = raw.trim();
  if (!trimmed) {
    throw new Error('Empty --delete entry');
  }

  const colon = trimmed.indexOf(':');
  if (colon > 0) {
    const maybeType = trimmed.slice(0, colon);
    if (ITEM_TYPES.has(maybeType as ContextItemType)) {
      const rest = trimmed.slice(colon + 1);
      return {
        itemType: maybeType as ContextItemType,
        relativePath: rest.length > 0 ? rest : null,
      };
    }
  }

  return { itemType: 'document', relativePath: trimmed };
}

export function parseDeletionArgs(args: string[]): Array<{
  itemType: ContextItemType;
  relativePath: string | null;
}> {
  return args.map(parseDeletionEntry);
}
