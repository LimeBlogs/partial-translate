import { matchesSelectedTags, resolveLemma } from './ecdict';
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

const IRREGULAR_VERB_LEMMAS: Record<string, string> = {
  arose: 'arise',
  arisen: 'arise',
  ate: 'eat',
  eaten: 'eat',
  became: 'become',
  began: 'begin',
  begun: 'begin',
  bent: 'bend',
  bit: 'bite',
  bitten: 'bite',
  blew: 'blow',
  blown: 'blow',
  bore: 'bear',
  born: 'bear',
  borne: 'bear',
  bought: 'buy',
  bound: 'bind',
  broke: 'break',
  broken: 'break',
  brought: 'bring',
  built: 'build',
  burnt: 'burn',
  came: 'come',
  caught: 'catch',
  chose: 'choose',
  chosen: 'choose',
  dealt: 'deal',
  did: 'do',
  done: 'do',
  drank: 'drink',
  drunk: 'drink',
  drew: 'draw',
  drawn: 'draw',
  driven: 'drive',
  drove: 'drive',
  dug: 'dig',
  fallen: 'fall',
  fed: 'feed',
  fell: 'fall',
  felt: 'feel',
  fled: 'flee',
  flew: 'fly',
  flown: 'fly',
  forbade: 'forbid',
  forbidden: 'forbid',
  forgot: 'forget',
  forgotten: 'forget',
  forgave: 'forgive',
  forgiven: 'forgive',
  fought: 'fight',
  found: 'find',
  froze: 'freeze',
  frozen: 'freeze',
  gave: 'give',
  given: 'give',
  gone: 'go',
  got: 'get',
  gotten: 'get',
  grew: 'grow',
  ground: 'grind',
  grown: 'grow',
  had: 'have',
  heard: 'hear',
  held: 'hold',
  hid: 'hide',
  hidden: 'hide',
  hung: 'hang',
  kept: 'keep',
  knew: 'know',
  known: 'know',
  laid: 'lay',
  lain: 'lie',
  lay: 'lie',
  led: 'lead',
  left: 'leave',
  lent: 'lend',
  lit: 'light',
  lost: 'lose',
  made: 'make',
  meant: 'mean',
  met: 'meet',
  paid: 'pay',
  ran: 'run',
  rang: 'ring',
  ridden: 'ride',
  risen: 'rise',
  rode: 'ride',
  rose: 'rise',
  rung: 'ring',
  said: 'say',
  sang: 'sing',
  sank: 'sink',
  sat: 'sit',
  saw: 'see',
  seen: 'see',
  sent: 'send',
  shaken: 'shake',
  shone: 'shine',
  shook: 'shake',
  shot: 'shoot',
  shown: 'show',
  shrank: 'shrink',
  shrunk: 'shrink',
  slept: 'sleep',
  slid: 'slide',
  sold: 'sell',
  sought: 'seek',
  spent: 'spend',
  spoke: 'speak',
  spoken: 'speak',
  sprang: 'spring',
  sprung: 'spring',
  spun: 'spin',
  stole: 'steal',
  stolen: 'steal',
  stood: 'stand',
  struck: 'strike',
  stuck: 'stick',
  stung: 'sting',
  sung: 'sing',
  sunk: 'sink',
  swam: 'swim',
  swept: 'sweep',
  swore: 'swear',
  sworn: 'swear',
  swum: 'swim',
  swung: 'swing',
  taken: 'take',
  taught: 'teach',
  thought: 'think',
  threw: 'throw',
  thrown: 'throw',
  told: 'tell',
  took: 'take',
  tore: 'tear',
  torn: 'tear',
  understood: 'understand',
  was: 'be',
  went: 'go',
  were: 'be',
  woke: 'wake',
  woken: 'wake',
  won: 'win',
  wore: 'wear',
  worn: 'wear',
  wound: 'wind',
  written: 'write',
  wrote: 'write',
};

const WORD_REGEX = /\b([A-Za-z0-9][A-Za-z0-9'-]{0,28})\b/g;
const SENTENCE_BREAK_REGEX = /[.!?;:()[\]{}\n\r"“”]/;
const MAX_GAP_TOKENS = 2;

const GAP_FORBIDDEN_WORDS = new Set([
  'not', 'no', 'never', "don't", "doesn't", "didn't", "won't", "wouldn't",
  "can't", 'cannot', "couldn't", "shouldn't", "isn't", "aren't", "wasn't",
  "weren't", "hasn't", "haven't", "hadn't", 'will', 'would', 'shall', 'should',
  'can', 'could', 'may', 'might', 'must', 'do', 'does', 'did', 'is', 'are',
  'was', 'were', 'be', 'been', 'being', 'have', 'has', 'had', 'that', 'which',
  'who', 'whom', 'whose', 'where', 'when', 'while', 'if', 'unless', 'because',
  'although', 'though', 'since', 'until', 'before', 'after', 'and', 'or', 'but',
  'nor', 'yet', 'so', 'than', 'as', 'to', 'for', 'of', 'with', 'from', 'by',
  'about', 'into', 'onto', 'upon', 'between', 'through', 'during', 'without',
  'within', 'whether',
]);

const POSSESSIVE_OR_REFLEXIVE = new Set([
  'my',
  'your',
  'his',
  'her',
  'its',
  'our',
  'their',
  "one's",
  'myself',
  'yourself',
  'himself',
  'herself',
  'itself',
  'ourselves',
  'yourselves',
  'themselves',
  'oneself',
]);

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
  const irregular = IRREGULAR_VERB_LEMMAS[lower];
  if (irregular) result.add(irregular);
  return Array.from(result);
}

function tokenizeText(text: string, dict: DictData): TextToken[] {
  const tokens: TextToken[] = [];
  WORD_REGEX.lastIndex = 0;
  let lastEnd = 0;
  let match = WORD_REGEX.exec(text);

  while (match) {
    const raw = match[1];
    if (raw) {
      const start = match.index;
      const end = start + raw.length;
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

export function analyzeTextSpans(
  text: string,
  dict: DictData,
  phraseIndex: PhraseIndex | null,
  options: {
    phraseEnabled: boolean;
    selectedTags: ExamTag[];
    knownWords: Set<string>;
    knownPhrases: Set<string>;
  },
): TextMarkSpan[] {
  const tokens = tokenizeText(text, dict);
  if (tokens.length === 0) return [];

  const spans: TextMarkSpan[] = [];
  const usedTokenIndices = new Set<number>();

  if (options.phraseEnabled && phraseIndex && tokens.length >= 2) {
    let i = 0;
    while (i < tokens.length) {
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

  if (options.selectedTags.length > 0) {
    for (let i = 0; i < tokens.length; i += 1) {
      if (usedTokenIndices.has(i)) continue;
      const tk = tokens[i];
      if (!tk || tk.raw.length < 2) continue;
      const lemma = resolveLemma(dict, tk.lower);
      if (!lemma) continue;
      if (options.knownWords.has(lemma) || options.knownWords.has(tk.lower)) continue;
      if (!matchesSelectedTags(dict, lemma, options.selectedTags)) continue;

      spans.push({
        kind: 'word',
        start: tk.start,
        end: tk.end,
        id: lemma,
      });
    }
  }

  spans.sort((a, b) => a.start - b.start);
  return spans;
}

const COMMON_FUNCTION_WORDS = new Set([
  'the', 'a', 'an', 'is', 'are', 'was', 'were', 'be', 'been', 'being',
  'to', 'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'as',
  'and', 'or', 'but', 'if', 'it', 'its', 'this', 'that', 'these', 'those',
  'he', 'she', 'we', 'they', 'you', 'me', 'him', 'her', 'us', 'them',
  'my', 'your', 'his', 'our', 'their', 'not', 'no', 'so', 'do', 'does',
  'did', 'have', 'has', 'had', 'will', 'would', 'can', 'could', 'may',
  'might', 'must', 'shall', 'should', 'up', 'out', 'into', 'about', 'than',
  'then', 'there', 'here', 'what', 'when', 'where', 'who', 'which', 'how',
  'all', 'some', 'any', 'more', 'most', 'very', 'just', 'also', 'only',
]);

export function sanitizeSelectionText(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/gi, ' ')
    .replace(/\b\d+(?:[.,:/-]\d+)*\b/g, ' ')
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

  if (phraseIndex && tokens.length >= 2) {
    let i = 0;
    while (i < tokens.length) {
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
    if (!/[A-Za-z]{2,}/.test(tk.raw)) continue;

    const lemma = resolveLemma(dict, tk.lower);
    if (!lemma) continue;
    const isCommon = COMMON_FUNCTION_WORDS.has(tk.lower);
    const isTarget =
      !isCommon &&
      !options.knownWords.has(lemma) &&
      !options.knownWords.has(tk.lower) &&
      matchesSelectedTags(dict, lemma, options.selectedTags);

    wordChips.push({
      start: tk.start,
      chip: {
        id: `w-${tk.start}-${tk.lower}`,
        kind: 'word',
        text: tk.raw,
        lookupKey: lemma,
        isTarget,
        isCommon,
        hasDict: true,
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
