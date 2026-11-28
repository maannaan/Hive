import { DomainError } from './errors.js';

/** Maximum accepted query length (characters after trim). */
export const MAX_SEARCH_QUERY_LENGTH = 200;
/** Cap distinct tokens extracted from a query. */
export const MAX_SEARCH_TOKENS = 32;
export const DEFAULT_SEARCH_LIMIT = 20;
export const MAX_SEARCH_LIMIT = 50;
/** Cap for optional content snippets in search results. */
export const MAX_SEARCH_SNIPPET_LENGTH = 240;
/** Max body characters used for scoring/snippets (bounds memory per candidate). */
export const MAX_SEARCH_BODY_CHARS = 32_768;
/** Max eligible candidates scored per request (bounds CPU/memory; total is within this set). */
export const MAX_SEARCH_CANDIDATES = 5_000;
/** Max pagination offset accepted by the API contract. */
export const MAX_SEARCH_OFFSET = 10_000;

/** Truncate body text used for lexical scoring and snippets. */
export function truncateSearchBody(
  body: string | null | undefined,
  maxChars = MAX_SEARCH_BODY_CHARS,
): string | null {
  if (body == null) return null;
  if (body.length <= maxChars) return body;
  return body.slice(0, maxChars);
}

export type LexicalMatchReason =
  'exact_phrase_title' | 'exact_phrase_body' | 'term_title' | 'term_body' | 'term_frequency_body';

export interface NormalizedSearchQuery {
  /** Lowercased, whitespace-collapsed phrase used for exact matching. */
  phrase: string;
  /** Distinct alphanumeric tokens, order of first appearance, capped. */
  tokens: string[];
}

/**
 * Normalize and validate a user search query.
 * Rejects empty/whitespace-only, over-long, and token-less (symbol-only) input.
 */
export function normalizeSearchQuery(raw: string): NormalizedSearchQuery {
  if (typeof raw !== 'string') {
    throw new DomainError('VALIDATION_ERROR', 'Search query must be a string');
  }
  const trimmed = raw.trim().replace(/\s+/g, ' ');
  if (!trimmed) {
    throw new DomainError('VALIDATION_ERROR', 'Search query must not be empty');
  }
  if (trimmed.length > MAX_SEARCH_QUERY_LENGTH) {
    throw new DomainError(
      'VALIDATION_ERROR',
      `Search query must be at most ${MAX_SEARCH_QUERY_LENGTH} characters`,
    );
  }
  const phrase = trimmed.toLowerCase();
  const tokens = [...new Set(phrase.match(/[a-z0-9_]+/g) ?? [])].slice(0, MAX_SEARCH_TOKENS);
  if (tokens.length === 0) {
    throw new DomainError(
      'VALIDATION_ERROR',
      'Search query must contain at least one alphanumeric term',
    );
  }
  return { phrase, tokens };
}

function countOccurrences(haystack: string, needle: string): number {
  if (!needle) return 0;
  let count = 0;
  let from = 0;
  while (from <= haystack.length - needle.length) {
    const idx = haystack.indexOf(needle, from);
    if (idx === -1) break;
    count += 1;
    from = idx + needle.length;
  }
  return count;
}

/**
 * Deterministic lexical score over title (relativePath / key) and body (contentText).
 *
 * Scoring (documented + unit-tested):
 * - Exact phrase in title: +100
 * - Exact phrase in body: +40
 * - Each distinct term in title: +15
 * - Each distinct term in body: +5
 * - Term frequency in body (per term, capped at 5): +count
 *
 * Tie-break elsewhere: higher score, then stableId ascending (UUID string compare).
 */
export function scoreLexicalMatch(input: {
  title: string | null | undefined;
  body: string | null | undefined;
  phrase: string;
  tokens: string[];
}): { score: number; matchReasons: LexicalMatchReason[] } {
  const title = (input.title ?? '').toLowerCase();
  const body = (input.body ?? '').toLowerCase();
  const reasons = new Set<LexicalMatchReason>();
  let score = 0;

  if (input.phrase && title.includes(input.phrase)) {
    score += 100;
    reasons.add('exact_phrase_title');
  }
  if (input.phrase && body.includes(input.phrase)) {
    score += 40;
    reasons.add('exact_phrase_body');
  }

  for (const token of input.tokens) {
    if (title.includes(token)) {
      score += 15;
      reasons.add('term_title');
    }
    if (body.includes(token)) {
      score += 5;
      reasons.add('term_body');
      const freq = Math.min(countOccurrences(body, token), 5);
      if (freq > 0) {
        score += freq;
        reasons.add('term_frequency_body');
      }
    }
  }

  return {
    score,
    matchReasons: [...reasons].sort(),
  };
}

/** Stable sort: higher score first, then stableId ascending. */
export function compareSearchResults(
  a: { score: number; stableId: string },
  b: { score: number; stableId: string },
): number {
  if (b.score !== a.score) return b.score - a.score;
  return a.stableId.localeCompare(b.stableId);
}

export function buildSearchSnippet(
  body: string | null | undefined,
  phrase: string,
  maxLength = MAX_SEARCH_SNIPPET_LENGTH,
): string | null {
  if (!body) return null;
  const lower = body.toLowerCase();
  const idx = lower.indexOf(phrase);
  if (idx === -1) {
    return body.length <= maxLength ? body : `${body.slice(0, maxLength)}…`;
  }
  const half = Math.floor(maxLength / 2);
  const start = Math.max(0, idx - half);
  const end = Math.min(body.length, start + maxLength);
  const prefix = start > 0 ? '…' : '';
  const suffix = end < body.length ? '…' : '';
  return `${prefix}${body.slice(start, end)}${suffix}`;
}
