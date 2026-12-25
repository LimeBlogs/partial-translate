import winkNLP from 'wink-nlp';
import model from 'wink-eng-lite-web-model';
import nlpRules from '../data/nlp-rules.json';
import {
  tagTokensWithPerceptron,
  tokenizeSentence,
  type PerceptronModelData,
} from './perceptron';

let winkInstance: ReturnType<typeof winkNLP> | null = null;

function getWinkNlp() {
  if (!winkInstance) {
    winkInstance = winkNLP(model);
  }
  return winkInstance;
}

export function releaseWinkNlp(): void {
  winkInstance = null;
}

const UNIVERSAL_POS_MAP: Record<string, string> = nlpRules.universalPosMap;
const MODAL_OR_AUX = new Set(nlpRules.modalOrAux);
const LINKING_VERBS = new Set(nlpRules.linkingVerbs);
const DEGREE_ADVERBS = new Set(nlpRules.degreeAdverbs);
const OBJECT_STARTERS = new Set(nlpRules.objectStarters);
const DETERMINER_OR_POSSESSIVE = new Set(nlpRules.determinerOrPossessive);
const SUBJECT_PRONOUNS = new Set(nlpRules.subjectPronouns);
const CLAUSE_BOUNDARY_PUNCT = new Set(nlpRules.clauseBoundaryPunct);
const SUBORDINATING_CONJ = new Set([
  'if',
  'when',
  'while',
  'because',
  'although',
  'though',
  'unless',
  'until',
  'before',
  'after',
  'since',
  'once',
  'whether',
  'whenever',
  'whereas',
]);

function computeTokenOffsets(sentence: string, texts: string[]): Array<[number, number]> {
  const offsets: Array<[number, number]> = [];
  let cursor = 0;
  for (const token of texts) {
    const idx = sentence.indexOf(token, cursor);
    if (idx >= 0) {
      offsets.push([idx, idx + token.length]);
      cursor = idx + token.length;
    } else {
      offsets.push([cursor, cursor]);
    }
  }
  return offsets;
}

function findPrevSyntacticIndex(texts: string[], poses: string[], fromIdx: number): number {
  let depth = 0;
  for (let i = fromIdx - 1; i >= 0; i -= 1) {
    const t = texts[i] ?? '';
    const p = poses[i] ?? '';
    if (t === ')' || t === ']') {
      depth += 1;
      continue;
    }
    if (t === '(' || t === '[') {
      if (depth > 0) {
        depth -= 1;
        continue;
      }
      return -1;
    }
    if (depth > 0) continue;
    if (p === 'ADV' && t.toLowerCase() !== 'not' && !DEGREE_ADVERBS.has(t.toLowerCase())) {
      continue;
    }
    if (CLAUSE_BOUNDARY_PUNCT.has(t)) return -1;
    return i;
  }
  return -1;
}

function findNextSyntacticIndex(texts: string[], poses: string[], fromIdx: number): number {
  let depth = 0;
  for (let i = fromIdx + 1; i < texts.length; i += 1) {
    const t = texts[i] ?? '';
    const p = poses[i] ?? '';
    if (t === '(' || t === '[') {
      depth += 1;
      continue;
    }
    if (t === ')' || t === ']') {
      if (depth > 0) {
        depth -= 1;
        continue;
      }
      return -1;
    }
    if (depth > 0) continue;
    if (p === 'ADV') continue;
    if (CLAUSE_BOUNDARY_PUNCT.has(t)) return -1;
    return i;
  }
  return -1;
}

function clauseHasFiniteVerb(texts: string[], poses: string[], targetIdx: number): boolean {
  let start = targetIdx;
  while (start > 0) {
    const prev = (texts[start - 1] ?? '').toLowerCase();
    if (CLAUSE_BOUNDARY_PUNCT.has(prev) || SUBORDINATING_CONJ.has(prev)) break;
    start -= 1;
  }
  let end = targetIdx;
  while (end < texts.length - 1) {
    const next = (texts[end + 1] ?? '').toLowerCase();
    if (CLAUSE_BOUNDARY_PUNCT.has(next) || SUBORDINATING_CONJ.has(next)) break;
    end += 1;
  }
  for (let i = start; i <= end; i += 1) {
    if (i === targetIdx) continue;
    const p = poses[i];
    if (p === 'VERB' || p === 'AUX') return true;
  }
  return false;
}

function constrainToAllowedPos(predicted: string, allowedPos?: Set<string>): string {
  if (!allowedPos || allowedPos.size === 0) return predicted;
  const concrete = Array.from(allowedPos).filter((p) => p !== 'other');
  if (concrete.length === 0) return predicted;
  if (predicted !== 'other' && allowedPos.has(predicted)) return predicted;
  if (predicted === 'v' && allowedPos.has('adj')) return 'adj';
  if (predicted === 'adj' && allowedPos.has('n')) return 'n';
  if (predicted === 'n' && allowedPos.has('v')) return 'v';
  if (concrete.length === 1 && concrete[0]) return concrete[0];
  return predicted;
}

function refinePosWithSyntax(
  texts: string[],
  poses: string[],
  targetIdx: number,
  rawPos: string,
  allowedPos?: Set<string>,
): string {
  const canBeVerb = !allowedPos || allowedPos.has('v');
  const canBeNoun = !allowedPos || allowedPos.has('n');
  const canBeAdj = !allowedPos || allowedPos.has('adj');
  const canBeAdv = !allowedPos || allowedPos.has('adv');
  const targetLower = (texts[targetIdx] ?? '').toLowerCase();

  const prevIdx = findPrevSyntacticIndex(texts, poses, targetIdx);
  const nextIdx = findNextSyntacticIndex(texts, poses, targetIdx);
  const prevText = prevIdx >= 0 ? (texts[prevIdx] ?? '').toLowerCase() : '';
  const prevPos = prevIdx >= 0 ? (poses[prevIdx] ?? '') : '';
  const nextText = nextIdx >= 0 ? (texts[nextIdx] ?? '').toLowerCase() : '';
  const nextPos = nextIdx >= 0 ? (poses[nextIdx] ?? '') : '';

  const prevIsDetOrPoss =
    prevPos === 'DET' ||
    DETERMINER_OR_POSSESSIVE.has(prevText) ||
    prevText.endsWith("'s") ||
    prevText === "'s";

  if (DEGREE_ADVERBS.has(prevText)) {
    if (canBeAdv && targetLower.endsWith('ly')) {
      return 'adv';
    }
    if (canBeAdj) {
      return 'adj';
    }
  }

  if (canBeAdj && (prevIsDetOrPoss || prevPos === 'ADJ' || prevPos === 'ADP')) {
    if (nextPos === 'NOUN' || nextPos === 'PROPN') {
      if (rawPos === 'v' || targetLower.endsWith('ed') || targetLower.endsWith('ing')) {
        return 'adj';
      }
    }
  }

  if (canBeAdj && LINKING_VERBS.has(prevText)) {
    const nextBlocksAdj =
      nextText === 'by' ||
      OBJECT_STARTERS.has(nextText) ||
      nextPos === 'NOUN' ||
      nextPos === 'PROPN';
    if (!nextBlocksAdj) {
      return 'adj';
    }
  }

  if (canBeVerb) {
    if (MODAL_OR_AUX.has(prevText)) {
      return 'v';
    }

    if (
      prevText === 'to' &&
      (nextIdx === -1 ||
        OBJECT_STARTERS.has(nextText) ||
        nextPos === 'NOUN' ||
        nextPos === 'PROPN')
    ) {
      return 'v';
    }

    const prevBlocksVerb = prevIsDetOrPoss || prevPos === 'ADJ' || prevPos === 'ADP';

    const prevIsSubject =
      prevPos === 'NOUN' ||
      prevPos === 'PROPN' ||
      prevPos === 'PRON' ||
      prevPos === 'NUM' ||
      SUBJECT_PRONOUNS.has(prevText);

    if (rawPos === 'n' && !prevBlocksVerb && prevIsSubject) {
      if (OBJECT_STARTERS.has(nextText)) {
        return 'v';
      }

      if (!clauseHasFiniteVerb(texts, poses, targetIdx)) {
        const looksFiniteVerb =
          targetLower.endsWith('s') ||
          targetLower.endsWith('ed') ||
          SUBJECT_PRONOUNS.has(prevText);
        if (looksFiniteVerb) {
          return 'v';
        }
      }
    }
  }

  if (canBeNoun && rawPos === 'v') {
    if (prevIsDetOrPoss && !MODAL_OR_AUX.has(prevText) && nextPos !== 'NOUN' && nextPos !== 'PROPN') {
      return 'n';
    }
    if (
      prevPos === 'ADP' &&
      prevText !== 'to' &&
      targetLower.endsWith('ing') &&
      !OBJECT_STARTERS.has(nextText) &&
      nextPos !== 'NOUN' &&
      nextPos !== 'PROPN'
    ) {
      return 'n';
    }
  }

  return constrainToAllowedPos(rawPos, allowedPos);
}

function findTargetTokenIndex(
  sentence: string,
  texts: string[],
  lowerTarget: string,
  lowerLemma: string,
  charOffset?: number,
): number {
  const normTarget = lowerTarget.replace(/’/g, "'");
  const normLemma = lowerLemma.replace(/’/g, "'");
  if (typeof charOffset === 'number' && charOffset >= 0) {
    const offsets = computeTokenOffsets(sentence, texts);
    let bestIdx = -1;
    let bestDist = Number.POSITIVE_INFINITY;
    for (let i = 0; i < texts.length; i += 1) {
      const tokenText = texts[i];
      const span = offsets[i];
      if (!tokenText || !span) continue;
      const lower = tokenText.toLowerCase().replace(/’/g, "'");
      if (lower !== normTarget && lower !== normLemma && !lower.startsWith(normLemma)) {
        continue;
      }
      const dist = Math.abs(span[0] - charOffset);
      if (dist < bestDist) {
        bestDist = dist;
        bestIdx = i;
      }
    }
    if (bestIdx !== -1 && bestDist <= 24) {
      return bestIdx;
    }
  }

  for (let i = 0; i < texts.length; i += 1) {
    const tokenText = texts[i];
    if (tokenText && tokenText.toLowerCase().replace(/’/g, "'") === normTarget) {
      return i;
    }
  }

  for (let i = 0; i < texts.length; i += 1) {
    const tokenText = texts[i];
    if (!tokenText) continue;
    const t = tokenText.toLowerCase().replace(/’/g, "'");
    if (t === normLemma || t.startsWith(normLemma)) {
      return i;
    }
  }

  return -1;
}

const SENTENCE_CACHE_LIMIT = 120;
const winkSentenceCache = new Map<string, { texts: string[]; poses: string[] }>();
const perceptronSentenceCache = new Map<string, { texts: string[]; tags: string[] }>();

function setBoundedCache<T>(cache: Map<string, T>, key: string, value: T): void {
  if (cache.size >= SENTENCE_CACHE_LIMIT) {
    const oldest = cache.keys().next().value;
    if (oldest !== undefined) cache.delete(oldest);
  }
  cache.set(key, value);
}

export function clearPosSentenceCaches(): void {
  winkSentenceCache.clear();
  perceptronSentenceCache.clear();
}

export function detectPosInSentence(
  sentence: string,
  targetWord: string,
  lemma: string,
  allowedPos?: Set<string>,
  charOffset?: number,
): string {
  const cleanSentence = sentence.trim().slice(0, 600);
  if (!cleanSentence) return 'other';

  let cached = winkSentenceCache.get(cleanSentence);
  if (!cached) {
    const nlp = getWinkNlp();
    const doc = nlp.readDoc(cleanSentence);
    const tokens = doc.tokens();
    cached = {
      texts: tokens.out(nlp.its.value) as string[],
      poses: tokens.out(nlp.its.pos) as string[],
    };
    setBoundedCache(winkSentenceCache, cleanSentence, cached);
  }

  const { texts, poses } = cached;
  const lowerTarget = targetWord.toLowerCase();
  const lowerLemma = lemma.toLowerCase();

  const targetIdx = findTargetTokenIndex(
    cleanSentence,
    texts,
    lowerTarget,
    lowerLemma,
    charOffset,
  );

  if (targetIdx === -1) return constrainToAllowedPos('other', allowedPos);

  const tokenPos = poses[targetIdx];
  const mapped = (tokenPos ? UNIVERSAL_POS_MAP[tokenPos] : undefined) ?? 'other';
  return refinePosWithSyntax(texts, poses, targetIdx, mapped, allowedPos);
}

function refinePerceptronClauseVerb(
  texts: string[],
  tags: string[],
  targetIdx: number,
  rawPos: string,
  allowedPos?: Set<string>,
): string {
  if (rawPos !== 'n') return rawPos;
  if (allowedPos && !allowedPos.has('v')) return rawPos;

  let start = targetIdx;
  while (start > 0) {
    const prevWord = (texts[start - 1] ?? '').toLowerCase();
    if (CLAUSE_BOUNDARY_PUNCT.has(prevWord) || SUBORDINATING_CONJ.has(prevWord)) {
      break;
    }
    start -= 1;
  }

  let end = targetIdx;
  while (end < texts.length - 1) {
    const nextWord = (texts[end + 1] ?? '').toLowerCase();
    if (CLAUSE_BOUNDARY_PUNCT.has(nextWord) || SUBORDINATING_CONJ.has(nextWord)) {
      break;
    }
    end += 1;
  }

  for (let i = start; i <= end; i += 1) {
    if (i !== targetIdx && tags[i] === 'v') {
      return rawPos;
    }
  }

  if (targetIdx <= start || targetIdx >= end) return rawPos;

  const prevTag = tags[targetIdx - 1] ?? '';
  const prevLower = (texts[targetIdx - 1] ?? '').toLowerCase();
  if (prevTag !== 'n' && prevTag !== 'pron' && !SUBJECT_PRONOUNS.has(prevLower)) {
    return rawPos;
  }

  const targetLower = (texts[targetIdx] ?? '').toLowerCase();
  const looksFiniteVerb =
    targetLower.endsWith('s') ||
    targetLower.endsWith('ed') ||
    SUBJECT_PRONOUNS.has(prevLower);
  if (!looksFiniteVerb) return rawPos;

  const nextTag = tags[targetIdx + 1] ?? '';
  const nextLower = (texts[targetIdx + 1] ?? '').toLowerCase();
  if (nextTag === 'adj' || nextTag === 'adv' || OBJECT_STARTERS.has(nextLower)) {
    return 'v';
  }

  return rawPos;
}

export function detectPosWithPerceptron(
  perceptronModel: PerceptronModelData,
  sentence: string,
  targetWord: string,
  lemma: string,
  allowedPos?: Set<string>,
  charOffset?: number,
): string {
  const cleanSentence = sentence.trim().slice(0, 600);
  if (!cleanSentence) return 'other';

  let cached = perceptronSentenceCache.get(cleanSentence);
  if (!cached) {
    const tokenItems = tokenizeSentence(cleanSentence);
    const texts = tokenItems.map((item) => item.text);
    const tags = texts.length > 0 ? tagTokensWithPerceptron(perceptronModel, texts) : [];
    cached = { texts, tags };
    setBoundedCache(perceptronSentenceCache, cleanSentence, cached);
  }

  const { texts, tags } = cached;
  if (texts.length === 0) return constrainToAllowedPos('other', allowedPos);

  const lowerTarget = targetWord.toLowerCase();
  const lowerLemma = lemma.toLowerCase();

  const targetIdx = findTargetTokenIndex(
    cleanSentence,
    texts,
    lowerTarget,
    lowerLemma,
    charOffset,
  );

  if (targetIdx === -1) return constrainToAllowedPos('other', allowedPos);

  const rawPos = tags[targetIdx] ?? 'other';
  const refined = refinePerceptronClauseVerb(texts, tags, targetIdx, rawPos, allowedPos);
  return constrainToAllowedPos(refined, allowedPos);
}
