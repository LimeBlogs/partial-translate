import { DOMAIN_ECDICT_TAGS } from './domain';
import type { DictData, DomainId, ExamTag, SenseItem } from './types';

const POS_MAP: Record<string, string> = {
  'n.': 'n',
  'v.': 'v',
  'vt.': 'v',
  'vi.': 'v',
  'a.': 'adj',
  'adj.': 'adj',
  'ad.': 'adv',
  'adv.': 'adv',
  'prep.': 'prep',
  'conj.': 'conj',
  'pron.': 'pron',
  'int.': 'int',
  'interj.': 'int',
  'num.': 'num',
  'art.': 'art',
  'aux.': 'v',
  'pl.': 'n',
};

const POS_DISPLAY_LABELS: Record<string, string> = {
  n: '名词',
  v: '动词',
  adj: '形容词',
  adv: '副词',
  prep: '介词',
  conj: '连词',
  pron: '代词',
  int: '感叹词',
  num: '数词',
  art: '冠词',
  other: '其他',
};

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

const INFLECTED_STUB_REGEX = /的(复数|过去式|过去分词|现在分词|第三人称单数)/;

export function isInflectedStubTranslation(translation: string): boolean {
  return INFLECTED_STUB_REGEX.test(translation);
}

export function findMorphologicalBase(dict: DictData, rawWord: string): string | null {
  const lower = rawWord.toLowerCase();
  const inflected = dict.inflections[lower];
  if (inflected && dict.entries[inflected]) return inflected;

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

  if (lower.endsWith('ier') && lower.length > 4) {
    candidates.push(`${lower.slice(0, -3)}y`);
  } else if (lower.endsWith('er') && lower.length > 4) {
    candidates.push(lower.slice(0, -2));
    candidates.push(lower.slice(0, -1));
  }

  if (lower.endsWith('iest') && lower.length > 5) {
    candidates.push(`${lower.slice(0, -4)}y`);
  } else if (lower.endsWith('est') && lower.length > 5) {
    candidates.push(lower.slice(0, -3));
    candidates.push(lower.slice(0, -2));
  }

  for (const cand of candidates) {
    if (cand !== lower && dict.entries[cand]) {
      return cand;
    }
  }
  return null;
}

const DERIV_PREFIXES = [
  'counter', 'inter', 'super', 'hyper', 'under', 'multi', 'micro', 'macro',
  'trans', 'extra', 'ultra', 'pseudo', 'over', 'anti', 'auto', 'semi', 'post',
  'self', 'non', 'pre', 'sub', 'dis', 'mis', 'out', 'un', 're', 'co', 'de',
];

const DERIV_SUFFIXES: Array<[string, string[]]> = [
  ['ically', ['ic', 'ical', 'y']],
  ['ingly', ['', 'e']],
  ['edly', ['', 'e']],
  ['ally', ['al', '']],
  ['ation', ['e', '']],
  ['ness', ['', 'y']],
  ['ment', ['', 'e']],
  ['tion', ['te', 't', '']],
  ['sion', ['de', 'd', 'se', '']],
  ['ity', ['', 'e', 'le']],
  ['able', ['', 'e']],
  ['ible', ['', 'e']],
  ['ical', ['ic', 'y', '']],
  ['less', ['']],
  ['ful', ['', 'y']],
  ['ize', ['', 'e']],
  ['ise', ['', 'e']],
  ['ous', ['', 'e', 'y']],
  ['ive', ['', 'e']],
  ['al', ['', 'e']],
  ['ly', ['', 'e', 'y']],
  ['er', ['', 'e']],
  ['or', ['', 'e']],
  ['ist', ['', 'e', 'y']],
  ['ism', ['', 'e', 'y']],
];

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

  return items;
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

    if (hasDomainMatch) {
      score += 55;
    } else if (item.domainTag !== null && domain !== 'general') {
      score -= 8;
    }

    if (detectedPos !== 'other') {
      if (item.pos === detectedPos) {
        score += 36;
      } else if (item.pos === 'other' && hasDomainMatch) {
        score += 22;
      }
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
