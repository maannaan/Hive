import { describe, expect, it } from 'vitest';
import {
  CONTEXT_PACK_BOUNDS,
  CONTEXT_PACK_SCHEMA_VERSION,
  countPackChars,
  evidenceRefDedupeKey,
  evaluateContentForPack,
  MAX_CONTEXT_PACK_CHARS_PER_ITEM,
  MAX_CONTEXT_PACK_ITEMS,
  MAX_CONTEXT_PACK_TOTAL_CHARS,
} from './context-pack.js';

describe('context pack bounds', () => {
  it('documents locked M6 limits and counting method', () => {
    expect(CONTEXT_PACK_SCHEMA_VERSION).toBe('context_pack.v1');
    expect(MAX_CONTEXT_PACK_ITEMS).toBe(10);
    expect(MAX_CONTEXT_PACK_CHARS_PER_ITEM).toBe(4096);
    expect(MAX_CONTEXT_PACK_TOTAL_CHARS).toBe(16384);
    expect(CONTEXT_PACK_BOUNDS.charCounting).toBe('js_string_length_utf16');
  });
});

describe('countPackChars', () => {
  it('uses JavaScript string length (UTF-16 code units)', () => {
    expect(countPackChars('abc')).toBe(3);
    expect(countPackChars('')).toBe(0);
    // Surrogate pair: one code point, two UTF-16 code units
    expect(countPackChars('😀')).toBe(2);
  });
});

describe('evidenceRefDedupeKey', () => {
  it('distinguishes scope and shareId', () => {
    expect(
      evidenceRefDedupeKey({
        contextItemId: 'a',
        scope: 'project_shared',
        shareId: 's1',
      }),
    ).toBe('project_shared:a:s1');
    expect(
      evidenceRefDedupeKey({
        contextItemId: 'a',
        scope: 'workspace_local',
      }),
    ).toBe('workspace_local:a:');
  });
});

describe('evaluateContentForPack', () => {
  it('accepts content within per-item and remaining total budgets', () => {
    expect(evaluateContentForPack('hello', 100)).toEqual({ ok: true, chars: 5 });
  });

  it('rejects content over the per-item bound without truncating', () => {
    const oversized = 'x'.repeat(MAX_CONTEXT_PACK_CHARS_PER_ITEM + 1);
    expect(evaluateContentForPack(oversized, MAX_CONTEXT_PACK_TOTAL_CHARS)).toEqual({
      ok: false,
      reason: 'bounds_exceeded',
    });
  });

  it('rejects content that would exceed remaining total budget', () => {
    expect(evaluateContentForPack('abcdef', 5)).toEqual({
      ok: false,
      reason: 'bounds_exceeded',
    });
  });

  it('accepts content exactly at the per-item bound when budget allows', () => {
    const exact = 'y'.repeat(MAX_CONTEXT_PACK_CHARS_PER_ITEM);
    expect(evaluateContentForPack(exact, MAX_CONTEXT_PACK_CHARS_PER_ITEM)).toEqual({
      ok: true,
      chars: MAX_CONTEXT_PACK_CHARS_PER_ITEM,
    });
  });
});
