import derivationsData from '../data/derivations.json';
import phraseRules from '../data/phrase-rules.json';
import { DOMAIN_ECDICT_TAGS } from './domain';
import type { DictData, DomainId, ExamTag, SenseItem } from './types';

const POS_MAP: Record<string, string> = derivationsData.posMap;
const POS_DISPLAY_LABELS: Record<string, string> = derivationsData.posDisplayLabels;
const DERIV_PREFIXES: string[] = derivationsData.derivPrefixes;
const DERIV_SUFFIXES = derivationsData.derivSuffixes as Array<[string, string[]]>;
const IRREGULAR_VERB_LEMMAS: Record<string, string> = phraseRules.irregularVerbLemmas;

const PURE_STUB_LINE_REGEX =
  /^([a-zA-Z][a-zA-Z-]*)\s*的(?:名词|动词)?(?:复数|过去式|过去分词|现在分词|第三人称单数|三单|比较级|最高级|所有格|变形)(?:(?:和|及|、|与|或)?(?:名词|动词)?(?:复数|过去式|过去分词|现在分词|第三人称单数|三单|比较级|最高级|所有格|变形|形式))*$/;
const STUB_BASE_EXTRACT_REGEX =
  /([a-zA-Z][a-zA-Z-]*)\s*的(?:名词|动词)?(?:复数|过去式|过去分词|现在分词|第三人称单数|三单|比较级|最高级|所有格)/;

export function getPosDisplayLabel(pos: string): string {
  return POS_DISPLAY_LABELS[pos] ?? '通用';
}

export function resolveLemma(dict: DictData, rawWord: string): string | null {
  const lower = rawWord.toLowerCase();
  if (dict.entries[lower]) return lower;
  const inflected = dict.inflections[lower];
  if (inflected && dict.entries[inflected]) return inflected;
  return null;
}

const AUX_PP_BEFORE_REGEX =
  /\b(?:am|is|are|was|were|be|been|being|has|have|had|get|gets|got|gotten)\s+(?:[a-z]+ly\s+|not\s+|never\s+|always\s+|already\s+|still\s+|just\s+|often\s+|also\s+){0,2}$/i;

function inferPastOrParticiple(
  sentence: string | undefined,
  charOffset: number | undefined,
  detectedPos: string,
): '过去式' | '过去分词' {
  if (detectedPos === 'adj') return '过去分词';
  if (sentence && typeof charOffset === 'number' && charOffset > 0) {
    const before = sentence.slice(Math.max(0, charOffset - 48), charOffset);
    if (AUX_PP_BEFORE_REGEX.test(before)) {
      return '过去分词';
    }
  }
  return '过去式';
}

export function detectInflectionLabel(
  rawWord: string,
  lemma: string,
  directTranslation: string | undefined,
  detectedPos: string,
  lemmaPosSet?: Set<string>,
  sentence?: string,
  charOffset?: number,
): string | undefined {
  const lower = rawWord.toLowerCase();
  const base = lemma.toLowerCase();
  if (lower === base) return undefined;

  const isVerb =
    detectedPos === 'verb' ||
    (detectedPos === 'other' && Boolean(lemmaPosSet?.has('verb') && !lemmaPosSet?.has('noun')));
  const isNoun =
    detectedPos === 'noun' ||
    (detectedPos === 'other' && Boolean(lemmaPosSet?.has('noun') && !lemmaPosSet?.has('verb')));

  if (directTranslation) {
    const hasPastAndPp = /过去式(?:和|及|、|与)过去分词/.test(directTranslation);
    const hasPp = /过去分词/.test(directTranslation);
    const hasPast = /过去式/.test(directTranslation);
    const hasPresPart = /现在分词/.test(directTranslation);
    const hasThirdSing = /第三人称单数|三单/.test(directTranslation);
    const hasPlural = /复数/.test(directTranslation);
    const hasComp = /比较级/.test(directTranslation);
    const hasSuper = /最高级/.test(directTranslation);

    if (isVerb) {
      if (hasPastAndPp) return inferPastOrParticiple(sentence, charOffset, detectedPos);
      if (hasPp && !hasPast) return '过去分词';
      if (hasPast && !hasPp) return '过去式';
      if (hasPresPart) return '现在分词';
      if (hasThirdSing) return '三单';
    } else if (isNoun) {
      if (hasPlural) return '复数';
    } else if (detectedPos === 'adj' || detectedPos === 'adv') {
      if (hasComp) return '比较级';
      if (hasSuper) return '最高级';
    }

    if (hasPastAndPp) return inferPastOrParticiple(sentence, charOffset, detectedPos);
    if (hasPp) return '过去分词';
    if (hasPast) return '过去式';
    if (hasPresPart) return '现在分词';
    if (hasThirdSing && !hasPlural) return '三单';
    if (hasPlural && !hasThirdSing) return '复数';
    if (hasComp) return '比较级';
    if (hasSuper) return '最高级';
  }

  if (lower.endsWith('ing') && !base.endsWith('ing')) {
    return '现在分词';
  }
  if (lower.endsWith('ed') && !base.endsWith('ed')) {
    return inferPastOrParticiple(sentence, charOffset, detectedPos);
  }
  if (lower.endsWith('s') && (!base.endsWith('s') || lower.endsWith('es'))) {
    if (isVerb) return '三单';
    if (isNoun) return '复数';
    return undefined;
  }
  if (lower.endsWith('est') && !base.endsWith('est') && (detectedPos === 'adj' || detectedPos === 'adv')) {
    return '最高级';
  }
  if (lower.endsWith('er') && !base.endsWith('er') && (detectedPos === 'adj' || detectedPos === 'adv')) {
    return '比较级';
  }
  if (lower.endsWith('en') && !base.endsWith('en') && (isVerb || detectedPos === 'adj')) {
    return '过去分词';
  }
  if (isVerb) {
    return inferPastOrParticiple(sentence, charOffset, detectedPos);
  }
  if (isNoun) {
    return '复数';
  }
  return undefined;
}

export function isInflectedStubTranslation(translation: string): boolean {
  const lines = translation
    .split(/\\n|\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);
  return lines.length > 0 && lines.every((line) => PURE_STUB_LINE_REGEX.test(line));
}

export function findMorphologicalBase(dict: DictData, rawWord: string): string | null {
  const lower = rawWord.toLowerCase();
  const inflected = dict.inflections[lower];
  if (inflected && dict.entries[inflected]) return inflected;

  const direct = dict.entries[lower];
  if (direct) {
    const stubMatch = STUB_BASE_EXTRACT_REGEX.exec(direct[1]);
    if (stubMatch && stubMatch[1]) {
      const extracted = stubMatch[1].toLowerCase();
      if (extracted !== lower) {
        if (dict.entries[extracted]) return extracted;
        const resolved = dict.inflections[extracted];
        if (resolved && resolved !== lower && dict.entries[resolved]) return resolved;
      }
    }
  }

  const irregularBase = IRREGULAR_VERB_LEMMAS[lower];
  if (irregularBase && irregularBase !== lower && dict.entries[irregularBase]) {
    return irregularBase;
  }

  const candidates: string[] = [];

  if (lower.endsWith('ies') && lower.length > 4) {
    candidates.push(`${lower.slice(0, -3)}y`);
  }
  if (lower.endsWith('es') && lower.length > 3) {
    candidates.push(lower.slice(0, -2));
    candidates.push(lower.slice(0, -1));
  } else if (
    lower.endsWith('s') &&
    lower.length > 3 &&
    !lower.endsWith('ss') &&
    !lower.endsWith('us') &&
    !lower.endsWith('is')
  ) {
    candidates.push(lower.slice(0, -1));
  }

  if (lower.endsWith('ied') && lower.length > 4) {
    candidates.push(`${lower.slice(0, -3)}y`);
  } else if (lower.endsWith('ed') && lower.length > 3) {
    candidates.push(lower.slice(0, -2));
    candidates.push(lower.slice(0, -1));
    if (lower.length > 4 && lower[lower.length - 3] === lower[lower.length - 4]) {
      candidates.push(lower.slice(0, -3));
    }
  }

  if (lower.endsWith('ing') && lower.length > 5) {
    candidates.push(lower.slice(0, -3));
    candidates.push(`${lower.slice(0, -3)}e`);
    if (lower.length > 6 && lower[lower.length - 4] === lower[lower.length - 5]) {
      candidates.push(lower.slice(0, -4));
    }
  }

  for (const cand of candidates) {
    if (cand !== lower && dict.entries[cand]) {
      return cand;
    }
  }
  return null;
}

export function findDerivationalRoot(dict: DictData, rawWord: string): string | null {
  const lower = rawWord.toLowerCase();
  if (lower.length < 5) return null;

  for (const [suffix, replacements] of DERIV_SUFFIXES) {
    if (!lower.endsWith(suffix) || lower.length - suffix.length < 3) continue;
    const stem = lower.slice(0, -suffix.length);
    for (const rep of replacements) {
      const cand = `${stem}${rep}`;
      if (cand !== lower && dict.entries[cand]) return cand;
      const inf = dict.inflections[cand];
      if (inf && dict.entries[inf]) return inf;
    }
  }

  for (const prefix of DERIV_PREFIXES) {
    if (!lower.startsWith(prefix) || lower.length - prefix.length < 4) continue;
    const rest = lower.slice(prefix.length).replace(/^-/, '');
    if (dict.entries[rest]) return rest;
    const inf = dict.inflections[rest];
    if (inf && dict.entries[inf]) return inf;
  }

  if (lower.startsWith('im') && lower.length >= 8) {
    const rest = lower.slice(2);
    if (dict.entries[rest]) return rest;
  }

  return null;
}

export function matchesSelectedTags(
  dict: DictData,
  lemma: string,
  selectedTags: ExamTag[],
): boolean {
  if (selectedTags.length === 0) return false;
  const entry = dict.entries[lemma];
  if (!entry) return false;
  const tagString = entry[2];
  const collins = entry[3];
  const wordTags = tagString ? tagString.split(' ') : [];

  for (const wanted of selectedTags) {
    if (wanted === 'collins') {
      if (collins >= 1) return true;
    } else if (wordTags.includes(wanted)) {
      return true;
    }
  }
  return false;
}

function dedupeMeaning(raw: string): string {
  const parts = raw
    .split(/[;；]/)
    .map((part) => part.trim())
    .filter(Boolean);
  const seen = new Set<string>();
  const unique: string[] = [];
  for (const part of parts) {
    if (!seen.has(part)) {
      seen.add(part);
      unique.push(part);
    }
  }
  return unique.join('；');
}

export function parseTranslationLines(rawTranslation: string): Omit<SenseItem, 'score' | 'isBest'>[] {
  const lines = rawTranslation
    .split(/\\n|\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean);

  const items: Omit<SenseItem, 'score' | 'isBest'>[] = [];

  for (const line of lines) {
    let rest = line;
    let domainTag: string | null = null;
    let posLabel = '';
    let pos = 'other';

    const domainMatch = rest.match(/^\[([^\]]+)\]\s*/);
    if (domainMatch && domainMatch[1]) {
      domainTag = domainMatch[1].trim();
      rest = rest.slice(domainMatch[0].length).trim();
    }

    const posMatch = rest.match(/^([a-z]{1,6}\.)\s*/i);
    if (posMatch && posMatch[1]) {
      posLabel = posMatch[1].toLowerCase();
      pos = POS_MAP[posLabel] ?? 'other';
      rest = rest.slice(posMatch[0].length).trim();
    }

    if (!domainTag) {
      const innerDomainMatch = rest.match(/^\[([^\]]+)\]\s*/);
      if (innerDomainMatch && innerDomainMatch[1]) {
        domainTag = innerDomainMatch[1].trim();
        rest = rest.slice(innerDomainMatch[0].length).trim();
      }
    }

    const cleaned = dedupeMeaning(rest);
    if (!cleaned) continue;

    items.push({
      pos,
      posLabel: posLabel || (domainTag ? '' : '释义'),
      domainTag,
      meaning: cleaned,
    });
  }

  const nonStubItems = items.filter((item) => !PURE_STUB_LINE_REGEX.test(item.meaning));
  return nonStubItems.length > 0 ? nonStubItems : items;
}

export function rankSenses(
  rawTranslation: string,
  detectedPos: string,
  domain: DomainId,
): SenseItem[] {
  const parsed = parseTranslationLines(rawTranslation);
  if (parsed.length === 0) return [];

  const targetDomainTags = DOMAIN_ECDICT_TAGS[domain] ?? [];

  const scored: SenseItem[] = parsed.map((item, index) => {
    let score = Math.max(0, 10 - index * 0.6);

    const hasDomainMatch =
      item.domainTag !== null &&
      targetDomainTags.some((tag) => item.domainTag?.includes(tag));

    const posMatches = detectedPos !== 'other' && item.pos === detectedPos;
    const posCompatible = detectedPos === 'other' || item.pos === 'other' || posMatches;

    if (posMatches) {
      score += 60;
    }

    if (hasDomainMatch) {
      if (posMatches) {
        score += 45;
      } else if (item.pos === 'other' && detectedPos === 'other') {
        score += 45;
      } else if (item.pos === 'other') {
        score += 28;
      } else {
        score += 12;
      }
    } else if (item.domainTag !== null && domain !== 'general') {
      score -= 8;
    }

    return {
      ...item,
      score,
      isBest: false,
    };
  });

  let bestIndex = 0;
  for (let i = 1; i < scored.length; i += 1) {
    const candidate = scored[i];
    const currentBest = scored[bestIndex];
    if (candidate && currentBest && candidate.score > currentBest.score) {
      bestIndex = i;
    }
  }

  const bestItem = scored[bestIndex];
  if (!bestItem) return scored;
  bestItem.isBest = true;

  const others = scored.filter((_, idx) => idx !== bestIndex);
  return [bestItem, ...others];
}

export function extractShortGloss(rawMeaning: string, maxLen = 8): string {
  const withoutParens = rawMeaning
    .replace(/\([^)]*\)/g, '')
    .replace(/（[^）]*）/g, '')
    .replace(/\[[^\]]*\]/g, '')
    .trim();

  const segments = withoutParens
    .split(/[,，;；、]/)
    .map((s) => s.trim())
    .filter(Boolean);

  if (segments.length === 0) {
    return rawMeaning.trim().slice(0, maxLen);
  }

  const cleanPreferred = segments.find(
    (s) => !s.includes('...') && !s.includes('…') && s.length <= maxLen,
  );
  if (cleanPreferred) {
    return cleanPreferred;
  }

  const first = segments[0] ?? rawMeaning.trim();
  if (first.length <= maxLen) return first;
  return `${first.slice(0, maxLen - 1)}…`;
}
