import { describe, expect, it } from 'vitest';
import { DomainError } from './errors.js';
import {
  buildSearchSnippet,
  compareSearchResults,
  MAX_SEARCH_BODY_CHARS,
  MAX_SEARCH_QUERY_LENGTH,
  normalizeSearchQuery,
  scoreLexicalMatch,
  truncateSearchBody,
} from './retrieval.js';

describe('normalizeSearchQuery', () => {
  it('normalizes whitespace and extracts tokens', () => {
    const result = normalizeSearchQuery('  Hello   World_1  ');
    expect(result.phrase).toBe('hello world_1');
    expect(result.tokens).toEqual(['hello', 'world_1']);
  });

  it('rejects empty and whitespace-only queries', () => {
    expect(() => normalizeSearchQuery('')).toThrow(DomainError);
    expect(() => normalizeSearchQuery('   \t  ')).toThrow(DomainError);
  });

  it('rejects over-long queries', () => {
    expect(() => normalizeSearchQuery('a'.repeat(MAX_SEARCH_QUERY_LENGTH + 1))).toThrow(
      DomainError,
    );
  });

  it('rejects symbol-only queries', () => {
    expect(() => normalizeSearchQuery('!!! ???')).toThrow(DomainError);
  });

  it('deduplicates tokens and preserves first-seen order', () => {
    expect(normalizeSearchQuery('alpha beta alpha gamma').tokens).toEqual([
      'alpha',
      'beta',
      'gamma',
    ]);
  });
});

describe('scoreLexicalMatch', () => {
  it('scores exact phrase in title higher than body', () => {
    const titleHit = scoreLexicalMatch({
      title: 'docs/alpha-plan.md',
      body: 'unrelated',
      phrase: 'alpha-plan',
      tokens: ['alpha', 'plan'],
    });
    const bodyHit = scoreLexicalMatch({
      title: 'other.md',
      body: 'see alpha-plan here',
      phrase: 'alpha-plan',
      tokens: ['alpha', 'plan'],
    });
    expect(titleHit.score).toBeGreaterThan(bodyHit.score);
    expect(titleHit.matchReasons).toContain('exact_phrase_title');
    expect(bodyHit.matchReasons).toContain('exact_phrase_body');
  });

  it('is deterministic for identical inputs', () => {
    const input = {
      title: 'README.md',
      body: 'hive lexical retrieval hive',
      phrase: 'hive lexical',
      tokens: ['hive', 'lexical'],
    };
    expect(scoreLexicalMatch(input)).toEqual(scoreLexicalMatch(input));
  });

  it('returns zero when nothing matches', () => {
    const result = scoreLexicalMatch({
      title: 'a.txt',
      body: 'nothing here',
      phrase: 'zzzz',
      tokens: ['zzzz'],
    });
    expect(result.score).toBe(0);
    expect(result.matchReasons).toEqual([]);
  });

  it('caps body term frequency contribution', () => {
    const many = scoreLexicalMatch({
      title: null,
      body: 'token token token token token token token',
      phrase: 'token',
      tokens: ['token'],
    });
    // exact phrase body 40 + term body 5 + freq capped 5 = 50
    expect(many.score).toBe(50);
  });

  it('treats substring token matches as hits (documented lexical behavior)', () => {
    const result = scoreLexicalMatch({
      title: 'category.md',
      body: null,
      phrase: 'cat',
      tokens: ['cat'],
    });
    expect(result.score).toBeGreaterThan(0);
    expect(result.matchReasons).toContain('term_title');
  });

  it('does not inflate score for repeated identical query tokens', () => {
    const repeatedNormalized = normalizeSearchQuery('hive hive hive');
    expect(repeatedNormalized.tokens).toEqual(['hive']);
    const once = scoreLexicalMatch({
      title: 'hive.md',
      body: 'hive appears',
      phrase: 'hive',
      tokens: ['hive'],
    });
    const again = scoreLexicalMatch({
      title: 'hive.md',
      body: 'hive appears',
      phrase: 'hive',
      tokens: repeatedNormalized.tokens,
    });
    expect(again.score).toBe(once.score);
  });

  it('scores title-only when body is withheld', () => {
    const withBody = scoreLexicalMatch({
      title: 'notes.md',
      body: 'secret-token-xyz',
      phrase: 'secret-token-xyz',
      tokens: ['secret', 'token', 'xyz'],
    });
    const titleOnly = scoreLexicalMatch({
      title: 'notes.md',
      body: null,
      phrase: 'secret-token-xyz',
      tokens: ['secret', 'token', 'xyz'],
    });
    expect(withBody.score).toBeGreaterThan(titleOnly.score);
    expect(titleOnly.matchReasons.some((r) => r.includes('body'))).toBe(false);
  });
});

describe('truncateSearchBody', () => {
  it('caps body length', () => {
    const body = 'x'.repeat(MAX_SEARCH_BODY_CHARS + 50);
    const truncated = truncateSearchBody(body);
    expect(truncated).toHaveLength(MAX_SEARCH_BODY_CHARS);
  });
});

describe('compareSearchResults', () => {
  it('orders by score desc then stableId asc', () => {
    const rows = [
      { score: 10, stableId: 'b' },
      { score: 20, stableId: 'z' },
      { score: 10, stableId: 'a' },
    ];
    rows.sort(compareSearchResults);
    expect(rows.map((r) => r.stableId)).toEqual(['z', 'a', 'b']);
  });
});

describe('buildSearchSnippet', () => {
  it('centers snippet around the phrase when present', () => {
    const body = 'aaaa alpha-plan bbbb';
    const snippet = buildSearchSnippet(body, 'alpha-plan', 20);
    expect(snippet).toContain('alpha-plan');
  });

  it('returns null for empty body', () => {
    expect(buildSearchSnippet(null, 'x')).toBeNull();
  });
});
