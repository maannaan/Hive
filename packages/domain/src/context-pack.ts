/**
 * Context pack assembly bounds and pure helpers (M6).
 *
 * Character counting: JavaScript string `.length` (UTF-16 code units).
 * The same method is used for per-item and total budgets. No silent truncation —
 * content that cannot fit is omitted with `bounds_exceeded`.
 */

export const CONTEXT_PACK_SCHEMA_VERSION = 'context_pack.v1' as const;

export const MAX_CONTEXT_PACK_ITEMS = 10;
export const MAX_CONTEXT_PACK_CHARS_PER_ITEM = 4_096;
export const MAX_CONTEXT_PACK_TOTAL_CHARS = 16_384;

export const CONTEXT_PACK_BOUNDS = {
  maxItems: MAX_CONTEXT_PACK_ITEMS,
  maxCharsPerItem: MAX_CONTEXT_PACK_CHARS_PER_ITEM,
  maxTotalChars: MAX_CONTEXT_PACK_TOTAL_CHARS,
  /** Documented counting method for clients and audits. */
  charCounting: 'js_string_length_utf16' as const,
} as const;

export type ContextPackOmissionReason =
  | 'duplicate'
  | 'unavailable'
  | 'content_not_exposed'
  | 'content_changed'
  | 'bounds_exceeded'
  | 'scope_mismatch';

export type ContextPackEvidenceRef = {
  contextItemId: string;
  scope: 'project_shared' | 'workspace_local';
  shareId?: string;
};

/**
 * Stable dedupe key for an evidence reference (scope + ids).
 * First occurrence in request order wins.
 */
export function evidenceRefDedupeKey(ref: ContextPackEvidenceRef): string {
  return `${ref.scope}:${ref.contextItemId}:${ref.shareId ?? ''}`;
}

/**
 * Count characters for pack budgets.
 * Uses JavaScript string length (UTF-16 code units) consistently.
 */
export function countPackChars(text: string): number {
  return text.length;
}

/**
 * Decide whether content can be included under remaining budgets.
 * Does not truncate — oversize content is rejected.
 */
export function evaluateContentForPack(
  content: string,
  remainingTotalChars: number,
): { ok: true; chars: number } | { ok: false; reason: 'bounds_exceeded' } {
  const chars = countPackChars(content);
  if (chars > MAX_CONTEXT_PACK_CHARS_PER_ITEM) {
    return { ok: false, reason: 'bounds_exceeded' };
  }
  if (chars > remainingTotalChars) {
    return { ok: false, reason: 'bounds_exceeded' };
  }
  return { ok: true, chars };
}
