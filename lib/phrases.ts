import phraseRules from '../data/phrase-rules.json';
import {
  findDerivationalRoot,
  findMorphologicalBase,
  matchesSelectedTags,
  resolveLemma,
} from './ecdict';
import type {
  DictData,
  ExamTag,
  ExplodeChip,
  ExplodeResult,
  PhraseData,
  PhraseTranslationItem,
  TextMarkSpan,
} from './types';

export interface CompiledPhrase {
  key: string;
  display: string;
  patternTokens: string[];
  rawTokens: string[];
  tags: string[];
  translations: PhraseTranslationItem[];
  realWordCount: number;
  hasWildcard: boolean;
}

export interface PhraseIndex {
  byKey: Map<string, CompiledPhrase>;
  byFirst: Map<string, CompiledPhrase[]>;
}

interface TextToken {
  raw: string;
  lower: string;
  lemmas: string[];
  start: number;
  end: number;
  breakBefore: boolean;
}

const IRREGULAR_VERB_LEMMAS: Record<string, string> = phraseRules.irregularVerbLemmas;
const GAP_FORBIDDEN_WORDS = new Set(phraseRules.gapForbiddenWords);
const POSSESSIVE_OR_REFLEXIVE = new Set(phraseRules.possessiveOrReflexive);
const COMMON_FUNCTION_WORDS = new Set(phraseRules.commonFunctionWords);

const WORD_REGEX = /\b([A-Za-z0-9][A-Za-z0-9'-]{0,28})\b/g;
const SENTENCE_BREAK_REGEX = /[.!?;:()[\]{}\n\r"“”]/;
const MAX_GAP_TOKENS = 2;

const EXCLUDED_TOKEN_PATTERNS: RegExp[] = [
  /(?:https?|ftp):\/\/[^\s<>"')\]}]+/gi,
  /\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+(?:\/[^\s<>"')\]}]*)?/gi,
  /\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|net|edu|gov|io|ai|dev|app|co|cn|uk|de|jp|fr|me|info|pdf|html?|php|jsp|xml|json)(?:\/[^\s<>"')\]}]*)?/gi,
  /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g,
  /\b(?:doi:\s*10\.\d{4,9}\/[^\s,;"')\]}]+|10\.\d{4,9}\/[^\s,;"')\]}]+|arXiv:\d{4}\.\d{4,5}(?:v\d+)?)\b/gi,
  /\$\$[\s\S]+?\$\$/g,
  /\\\[[\s\S]+?\\\]/g,
  /\\\([\s\S]+?\\\)/g,
  /(?<!\$)\$(?!\s|\d+(?:[.,]\d+)?(?:\s|$))[^$\n]{1,120}(?<!\s)\$(?!\$)/g,
  /\\(?:begin|end)\{[^}]+\}/g,
  /\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})?/g,
];

function collectExcludedRanges(text: string): Array<[number, number]> {
  const ranges: Array<[number, number]> = [];
  for (const pattern of EXCLUDED_TOKEN_PATTERNS) {
    pattern.lastIndex = 0;
    let m = pattern.exec(text);
    while (m) {
      if (m[0].length > 0) {
        ranges.push([m.index, m.index + m[0].length]);
      }
      m = pattern.exec(text);
    }
  }
  if (ranges.length <= 1) return ranges;
  ranges.sort((a, b) => a[0] - b[0]);
  const merged: Array<[number, number]> = [ranges[0]!];
  for (let i = 1; i < ranges.length; i += 1) {
    const cur = ranges[i]!;
    const last = merged[merged.length - 1]!;
    if (cur[0] <= last[1]) {
      if (cur[1] > last[1]) last[1] = cur[1];
    } else {
      merged.push(cur);
    }
  }
  return merged;
}

function isRangeExcluded(start: number, end: number, excluded: Array<[number, number]>): boolean {
  for (const [s, e] of excluded) {
    if (e <= start) continue;
    if (s >= end) break;
    return true;
  }
  return false;
}

function normalizeToLemma(dict: DictData, token: string): string {
  if (token === '*' || token === '$') return token;
  return resolveLemma(dict, token) ?? token;
}

export function buildPhraseIndex(data: PhraseData, dict: DictData): PhraseIndex {
  const byKey = new Map<string, CompiledPhrase>();
  const byFirst = new Map<string, CompiledPhrase[]>();

  for (const row of data.entries) {
    const [key, display, patternStr, tagsStr, rawTranslations] = row;
    const rawTokens = patternStr.split(' ').filter(Boolean);
    if (rawTokens.length < 2) continue;

    const patternTokens = rawTokens.map((t) => normalizeToLemma(dict, t));
    const realWordCount = patternTokens.filter((t) => t !== '*' && t !== '$').length;
    if (realWordCount < 2) continue;

    const compiled: CompiledPhrase = {
      key,
      display,
      patternTokens,
      rawTokens,
      tags: tagsStr ? tagsStr.split(' ').filter(Boolean) : [],
      translations: rawTranslations.map(([meaning, exampleEn, exampleCn]) => ({
        meaning,
        exampleEn,
        exampleCn,
      })),
      realWordCount,
      hasWildcard: patternTokens.includes('*') || patternTokens.includes('$'),
    };

    byKey.set(key, compiled);

    const firstLemma = patternTokens[0];
    const firstRaw = rawTokens[0];
    if (firstLemma) {
      const list = byFirst.get(firstLemma) ?? [];
      list.push(compiled);
      byFirst.set(firstLemma, list);
    }
    if (firstRaw && firstRaw !== firstLemma) {
      const list = byFirst.get(firstRaw) ?? [];
      list.push(compiled);
      byFirst.set(firstRaw, list);
    }
  }

  for (const list of byFirst.values()) {
    list.sort((a, b) => {
      if (a.hasWildcard !== b.hasWildcard) return a.hasWildcard ? 1 : -1;
      if (b.realWordCount !== a.realWordCount) return b.realWordCount - a.realWordCount;
      return b.patternTokens.length - a.patternTokens.length;
    });
  }

  return { byKey, byFirst };
}

function getCandidateLemmas(dict: DictData, lower: string): string[] {
  const result = new Set<string>([lower]);
  const resolved = resolveLemma(dict, lower);
  if (resolved) result.add(resolved);
  const morphBase = findMorphologicalBase(dict, lower);
  if (morphBase) result.add(morphBase);
  const irregular = IRREGULAR_VERB_LEMMAS[lower];
  if (irregular) result.add(irregular);
  return Array.from(result);
}

function tokenizeText(text: string, dict: DictData): TextToken[] {
  const tokens: TextToken[] = [];
  const excluded = collectExcludedRanges(text);
  WORD_REGEX.lastIndex = 0;
  let lastEnd = 0;
  let match = WORD_REGEX.exec(text);

  while (match) {
    const raw = match[1];
    if (raw) {
      const start = match.index;
      const end = start + raw.length;
      if (!isRangeExcluded(start, end, excluded)) {
        const between = tokens.length > 0 ? text.slice(lastEnd, start) : '';
        const lower = raw.toLowerCase();
        tokens.push({
          raw,
          lower,
          lemmas: getCandidateLemmas(dict, lower),
          start,
          end,
          breakBefore: SENTENCE_BREAK_REGEX.test(between),
        });
        lastEnd = end;
      }
    }
    match = WORD_REGEX.exec(text);
  }

  return tokens;
}

function isPossessiveToken(token: TextToken): boolean {
  if (POSSESSIVE_OR_REFLEXIVE.has(token.lower)) return true;
  return token.lower.endsWith("'s") || token.lower.endsWith("s'");
}

function tokenMatchesPattern(token: TextToken, pLemma: string, pRaw: string): boolean {
  if (token.lower === pRaw || token.lower === pLemma) return true;
  return token.lemmas.includes(pLemma) || token.lemmas.includes(pRaw);
}

function matchPatternRecursive(
  tokens: TextToken[],
  tokenIdx: number,
  patternTokens: string[],
  rawTokens: string[],
  patIdx: number,
): number {
  if (patIdx >= patternTokens.length) {
    return tokenIdx - 1;
  }
  if (tokenIdx >= tokens.length) {
    return -1;
  }

  const pat = patternTokens[patIdx];
  const rawPat = rawTokens[patIdx];
  if (!pat || !rawPat) return -1;

  if (pat === '*') {
    for (let gap = 1; gap <= MAX_GAP_TOKENS; gap += 1) {
      const nextTokenIdx = tokenIdx + gap;
      if (nextTokenIdx >= tokens.length) break;

      let invalidGap = false;
      for (let k = tokenIdx; k < nextTokenIdx; k += 1) {
        const tk = tokens[k];
        if (!tk || GAP_FORBIDDEN_WORDS.has(tk.lower)) {
          invalidGap = true;
          break;
        }
        if (k > tokenIdx && tk.breakBefore) {
          invalidGap = true;
          break;
        }
      }
      if (invalidGap) break;
      if (tokens[nextTokenIdx]?.breakBefore) break;

      const endIdx = matchPatternRecursive(
        tokens,
        nextTokenIdx,
        patternTokens,
        rawTokens,
        patIdx + 1,
      );
      if (endIdx !== -1) {
        return endIdx;
      }
    }
    return -1;
  }

  const current = tokens[tokenIdx];
  if (!current) return -1;
  if (patIdx > 0 && current.breakBefore) return -1;

  if (pat === '$') {
    if (!isPossessiveToken(current)) return -1;
    return matchPatternRecursive(tokens, tokenIdx + 1, patternTokens, rawTokens, patIdx + 1);
  }

  if (!tokenMatchesPattern(current, pat, rawPat)) {
    return -1;
  }

  return matchPatternRecursive(tokens, tokenIdx + 1, patternTokens, rawTokens, patIdx + 1);
}

function matchCustomPhrasesOnTokens(
  tokens: TextToken[],
  customPhrases: Map<string, string>,
  knownPhrases: Set<string>,
  usedTokenIndices: Set<number>,
): Array<{ startIdx: number; endIdx: number; key: string }> {
  if (customPhrases.size === 0 || tokens.length < 2) return [];

  const byFirst = new Map<string, Array<{ key: string; parts: string[] }>>();
  for (const key of customPhrases.keys()) {
    if (knownPhrases.has(key)) continue;
    const parts = key.split(/\s+/).filter(Boolean);
    if (parts.length < 2) continue;
    const first = parts[0];
    if (!first) continue;
    const bucket = byFirst.get(first) ?? [];
    bucket.push({ key, parts });
    byFirst.set(first, bucket);
  }
  for (const bucket of byFirst.values()) {
    bucket.sort((a, b) => b.parts.length - a.parts.length);
  }

  const hits: Array<{ startIdx: number; endIdx: number; key: string }> = [];
  let i = 0;
  while (i < tokens.length) {
    if (usedTokenIndices.has(i)) {
      i += 1;
      continue;
    }
    const tk = tokens[i];
    if (!tk) {
      i += 1;
      continue;
    }
    const bucket = byFirst.get(tk.lower);
    if (!bucket) {
      i += 1;
      continue;
    }

    let matched: { endIdx: number; key: string } | null = null;
    for (const cand of bucket) {
      if (i + cand.parts.length > tokens.length) continue;
      let ok = true;
      for (let j = 0; j < cand.parts.length; j += 1) {
        const cur = tokens[i + j];
        if (
          !cur ||
          usedTokenIndices.has(i + j) ||
          (j > 0 && cur.breakBefore) ||
          cur.lower !== cand.parts[j]
        ) {
          ok = false;
          break;
        }
      }
      if (ok) {
        matched = { endIdx: i + cand.parts.length - 1, key: cand.key };
        break;
      }
    }

    if (matched) {
      hits.push({ startIdx: i, endIdx: matched.endIdx, key: matched.key });
      for (let k = i; k <= matched.endIdx; k += 1) {
        usedTokenIndices.add(k);
      }
      i = matched.endIdx + 1;
    } else {
      i += 1;
    }
  }
  return hits;
}

export function analyzeTextSpans(
  text: string,
  dict: DictData,
  phraseIndex: PhraseIndex | null,
  options: {
    phraseEnabled: boolean;
    selectedTags: ExamTag[];
    knownWords: Set<string>;
    knownPhrases: Set<string>;
    customWords?: Set<string>;
    customPhrases?: Map<string, string>;
    ignoredWords?: Set<string>;
    ignoredPhrases?: Set<string>;
    before?: string;
    after?: string;
  },
): TextMarkSpan[] {
  const tokens = tokenizeText(text, dict);
  if (tokens.length === 0) return [];

  const spans: TextMarkSpan[] = [];
  const usedTokenIndices = new Set<number>();

  if (options.ignoredPhrases && options.ignoredPhrases.size > 0) {
    const ignoredMap = new Map<string, string>();
    for (const p of options.ignoredPhrases) {
      ignoredMap.set(p, p);
    }
    const before = options.before ?? '';
    const after = options.after ?? '';
    if (before || after) {
      const windowText = `${before}${text}${after}`;
      const textStart = before.length;
      const windowTokens = tokenizeText(windowText, dict);
      const windowUsed = new Set<number>();
      const hits = matchCustomPhrasesOnTokens(
        windowTokens,
        ignoredMap,
        new Set<string>(),
        windowUsed,
      );
      for (const hit of hits) {
        const sTk = windowTokens[hit.startIdx];
        const eTk = windowTokens[hit.endIdx];
        if (!sTk || !eTk) continue;
        for (let idx = 0; idx < tokens.length; idx += 1) {
          const tk = tokens[idx];
          if (!tk) continue;
          const absStart = textStart + tk.start;
          const absEnd = textStart + tk.end;
          if (absStart < eTk.end && absEnd > sTk.start) {
            usedTokenIndices.add(idx);
          }
        }
      }
    } else if (tokens.length >= 2) {
      matchCustomPhrasesOnTokens(tokens, ignoredMap, new Set<string>(), usedTokenIndices);
    }
  }

  if (options.customPhrases && options.customPhrases.size > 0 && tokens.length >= 2) {
    const customHits = matchCustomPhrasesOnTokens(
      tokens,
      options.customPhrases,
      options.knownPhrases,
      usedTokenIndices,
    );
    for (const hit of customHits) {
      const startToken = tokens[hit.startIdx];
      const endToken = tokens[hit.endIdx];
      if (startToken && endToken) {
        spans.push({
          kind: 'phrase',
          start: startToken.start,
          end: endToken.end,
          id: hit.key,
        });
      }
    }
  }

  if (options.phraseEnabled && phraseIndex && tokens.length >= 2) {
    let i = 0;
    while (i < tokens.length) {
      if (usedTokenIndices.has(i)) {
        i += 1;
        continue;
      }
      const tk = tokens[i];
      if (!tk) {
        i += 1;
        continue;
      }

      const candidates: CompiledPhrase[] = [];
      const seenKeys = new Set<string>();
      for (const keyLemma of tk.lemmas) {
        const list = phraseIndex.byFirst.get(keyLemma);
        if (!list) continue;
        for (const item of list) {
          if (!seenKeys.has(item.key)) {
            seenKeys.add(item.key);
            candidates.push(item);
          }
        }
      }

      let matched: { endIdx: number; key: string } | null = null;

      if (candidates.length > 0) {
        for (const cand of candidates) {
          if (options.knownPhrases.has(cand.key)) continue;
          const endIdx = matchPatternRecursive(
            tokens,
            i,
            cand.patternTokens,
            cand.rawTokens,
            0,
          );
          if (endIdx !== -1) {
            matched = { endIdx, key: cand.key };
            break;
          }
        }
      }

      if (matched) {
        const endToken = tokens[matched.endIdx];
        if (endToken) {
          spans.push({
            kind: 'phrase',
            start: tk.start,
            end: endToken.end,
            id: matched.key,
          });
          for (let k = i; k <= matched.endIdx; k += 1) {
            usedTokenIndices.add(k);
          }
          i = matched.endIdx + 1;
          continue;
        }
      }

      i += 1;
    }
  }

  const hasCustomWords = Boolean(options.customWords && options.customWords.size > 0);
  if (options.selectedTags.length > 0 || hasCustomWords) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (usedTokenIndices.has(i)) continue;
      const tk = tokens[i];
      if (!tk || tk.raw.length < 2) continue;
      const lemma = resolveLemma(dict, tk.lower);
      const baseLemma = findMorphologicalBase(dict, tk.lower);
      if (
        options.ignoredWords?.has(tk.lower) ||
        (lemma && options.ignoredWords?.has(lemma)) ||
        (baseLemma && options.ignoredWords?.has(baseLemma))
      ) {
        continue;
      }
      const isCustom = Boolean(
        options.customWords?.has(tk.lower) ||
          (lemma && options.customWords?.has(lemma)) ||
          (baseLemma && options.customWords?.has(baseLemma)),
      );
      if (isCustom) {
        if (
          options.knownWords.has(tk.lower) ||
          (lemma && options.knownWords.has(lemma)) ||
          (baseLemma && options.knownWords.has(baseLemma))
        ) {
          continue;
        }
        spans.push({
          kind: 'word',
          start: tk.start,
          end: tk.end,
          id: lemma ?? baseLemma ?? tk.lower,
        });
        continue;
      }
      const effectiveLemma = lemma ?? baseLemma;
      if (!effectiveLemma || options.selectedTags.length === 0) continue;
      if (
        options.knownWords.has(tk.lower) ||
        (lemma && options.knownWords.has(lemma)) ||
        (baseLemma && options.knownWords.has(baseLemma))
      ) {
        continue;
      }
      const matchesDirect = Boolean(lemma && matchesSelectedTags(dict, lemma, options.selectedTags));
      const matchesBase = Boolean(
        !matchesDirect && baseLemma && matchesSelectedTags(dict, baseLemma, options.selectedTags),
      );
      if (!matchesDirect && !matchesBase) continue;

      spans.push({
        kind: 'word',
        start: tk.start,
        end: tk.end,
        id: matchesDirect && lemma ? lemma : (baseLemma ?? effectiveLemma),
      });
    }
  }

  spans.sort((a, b) => a.start - b.start);
  return spans;
}

export function sanitizeSelectionText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/(?<![A-Za-z0-9-])\b\d+(?:[.,:/-]\d+)*\b(?![A-Za-z])/g, ' ')
    .replace(/[^A-Za-z0-9'\-\s.!?;:,]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 600);
}

export function explodeTextToChips(
  rawText: string,
  dict: DictData,
  phraseIndex: PhraseIndex | null,
  options: {
    selectedTags: ExamTag[];
    knownWords: Set<string>;
    knownPhrases: Set<string>;
    broadMode: boolean;
    customWords?: Set<string>;
    customPhrases?: Map<string, string>;
    ignoredWords?: Set<string>;
    ignoredPhrases?: Set<string>;
  },
): ExplodeResult {
  const cleanedText = sanitizeSelectionText(rawText);
  if (!cleanedText) {
    return { cleanedText: '', chips: [] };
  }

  const tokens = tokenizeText(cleanedText, dict);
  if (tokens.length === 0) {
    return { cleanedText, chips: [] };
  }

  const chips: ExplodeChip[] = [];
  const usedTokenIndices = new Set<number>();

  if (options.ignoredPhrases && options.ignoredPhrases.size > 0 && tokens.length >= 2) {
    const ignoredMap = new Map<string, string>();
    for (const p of options.ignoredPhrases) {
      ignoredMap.set(p, p);
    }
    matchCustomPhrasesOnTokens(tokens, ignoredMap, new Set<string>(), usedTokenIndices);
  }

  if (options.customPhrases && options.customPhrases.size > 0 && tokens.length >= 2) {
    const customHits = matchCustomPhrasesOnTokens(
      tokens,
      options.customPhrases,
      new Set<string>(),
      usedTokenIndices,
    );
    for (const hit of customHits) {
      const startToken = tokens[hit.startIdx];
      const endToken = tokens[hit.endIdx];
      if (startToken && endToken) {
        const slice = cleanedText.slice(startToken.start, endToken.end);
        chips.push({
          id: `p-${startToken.start}-${hit.key}`,
          kind: 'phrase',
          text: slice,
          lookupKey: hit.key,
          isTarget: !options.knownPhrases.has(hit.key),
          isCommon: false,
          hasDict: true,
        });
      }
    }
  }

  if (phraseIndex && tokens.length >= 2) {
    let i = 0;
    while (i < tokens.length) {
      if (usedTokenIndices.has(i)) {
        i += 1;
        continue;
      }
      const tk = tokens[i];
      if (!tk) {
        i += 1;
        continue;
      }

      const candidates: CompiledPhrase[] = [];
      const seenKeys = new Set<string>();
      for (const keyLemma of tk.lemmas) {
        const list = phraseIndex.byFirst.get(keyLemma);
        if (!list) continue;
        for (const item of list) {
          if (!seenKeys.has(item.key)) {
            seenKeys.add(item.key);
            candidates.push(item);
          }
        }
      }

      let matched: { endIdx: number; key: string } | null = null;
      for (const cand of candidates) {
        const endIdx = matchPatternRecursive(
          tokens,
          i,
          cand.patternTokens,
          cand.rawTokens,
          0,
        );
        if (endIdx !== -1) {
          matched = { endIdx, key: cand.key };
          break;
        }
      }

      if (matched) {
        const endToken = tokens[matched.endIdx];
        if (endToken) {
          const slice = cleanedText.slice(tk.start, endToken.end);
          chips.push({
            id: `p-${tk.start}-${matched.key}`,
            kind: 'phrase',
            text: slice,
            lookupKey: matched.key,
            isTarget: !options.knownPhrases.has(matched.key),
            isCommon: false,
            hasDict: true,
          });
          for (let k = i; k <= matched.endIdx; k += 1) {
            usedTokenIndices.add(k);
          }
          i = matched.endIdx + 1;
          continue;
        }
      }

      i += 1;
    }
  }

  const wordChips: Array<{ start: number; chip: ExplodeChip }> = [];
  for (let i = 0; i < tokens.length; i += 1) {
    if (usedTokenIndices.has(i)) continue;
    const tk = tokens[i];
    if (!tk) continue;
    const validBroadToken = tk.raw.length >= 2 && /[A-Za-z]/.test(tk.raw);
    const validStrictToken = /[A-Za-z]{2,}/.test(tk.raw);
    if (options.broadMode ? !validBroadToken : !validStrictToken) continue;

    const lemma = resolveLemma(dict, tk.lower);
    const baseLemma = findMorphologicalBase(dict, tk.lower);
    const isIgnored = Boolean(
      options.ignoredWords?.has(tk.lower) ||
        (lemma && options.ignoredWords?.has(lemma)) ||
        (baseLemma && options.ignoredWords?.has(baseLemma)),
    );
    if (isIgnored) continue;
    const isCustom = Boolean(
      options.customWords?.has(tk.lower) ||
        (lemma && options.customWords?.has(lemma)) ||
        (baseLemma && options.customWords?.has(baseLemma)),
    );
    const hasDict = isCustom || Boolean(lemma || baseLemma || findDerivationalRoot(dict, tk.lower));
    if (!options.broadMode && !hasDict) continue;

    const isKnown = Boolean(
      options.knownWords.has(tk.lower) ||
        (lemma && options.knownWords.has(lemma)) ||
        (baseLemma && options.knownWords.has(baseLemma)),
    );
    const matchesTag = Boolean(
      (lemma && matchesSelectedTags(dict, lemma, options.selectedTags)) ||
        (baseLemma && matchesSelectedTags(dict, baseLemma, options.selectedTags)),
    );
    const isCommon = !isCustom && COMMON_FUNCTION_WORDS.has(tk.lower);
    const isTarget = isCustom || (!isCommon && !isKnown && matchesTag);

    wordChips.push({
      start: tk.start,
      chip: {
        id: `w-${tk.start}-${tk.lower}`,
        kind: 'word',
        text: tk.raw,
        lookupKey: lemma ?? baseLemma ?? tk.lower,
        isTarget,
        isCommon,
        hasDict,
      },
    });
  }

  const merged: Array<{ start: number; chip: ExplodeChip }> = [];
  for (const c of chips) {
    const startMatch = c.id.match(/^p-(\d+)-/);
    const start = startMatch && startMatch[1] ? Number(startMatch[1]) : 0;
    merged.push({ start, chip: c });
  }
  for (const w of wordChips) {
    merged.push(w);
  }

  merged.sort((a, b) => a.start - b.start);

  return {
    cleanedText,
    chips: merged.slice(0, 60).map((item) => item.chip),
  };
}
