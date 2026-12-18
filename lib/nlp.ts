import winkNLP from 'wink-nlp';
import model from 'wink-eng-lite-web-model';

const nlp = winkNLP(model);
const its = nlp.its;

const UNIVERSAL_POS_MAP: Record<string, string> = {
  NOUN: 'n',
  PROPN: 'n',
  VERB: 'v',
  AUX: 'v',
  ADJ: 'adj',
  ADV: 'adv',
  ADP: 'prep',
  CCONJ: 'conj',
  SCONJ: 'conj',
  PRON: 'pron',
  INTJ: 'int',
  NUM: 'num',
  DET: 'art',
};

const MODAL_OR_AUX = new Set([
  'will', 'would', 'can', 'could', 'may', 'might', 'must', 'shall', 'should',
  'do', 'does', 'did', "don't", "doesn't", "didn't", "won't", "can't", 'cannot',
  "couldn't", "shouldn't", "wouldn't",
]);

const HAVE_AUX = new Set(['have', 'has', 'had', "'ve", "'d"]);

const LINKING_VERBS = new Set([
  'be', 'am', 'is', 'are', 'was', 'were', 'been', 'being',
  'seem', 'seems', 'seemed', 'appear', 'appears', 'appeared',
  'become', 'becomes', 'became', 'remain', 'remains', 'remained',
  'feel', 'feels', 'felt', 'look', 'looks', 'looked',
  'sound', 'sounds', 'sounded', 'grow', 'grows', 'grew',
]);

const DEGREE_ADVERBS = new Set([
  'very', 'so', 'quite', 'too', 'extremely', 'highly', 'more', 'most',
  'really', 'rather', 'pretty', 'fairly', 'somewhat', 'deeply', 'truly',
  'incredibly', 'remarkably', 'particularly', 'especially', 'relatively',
]);

const OBJECT_STARTERS = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his',
  'her', 'its', 'our', 'their', 'some', 'any', 'every', 'each', 'no', 'another',
  'both', 'all', 'many', 'several', 'various', 'multiple', 'me', 'him', 'it',
  'us', 'them', 'you', 'myself', 'yourself', 'himself', 'herself', 'itself',
  'ourselves', 'themselves', 'someone', 'something', 'anyone', 'anything',
  'everyone', 'everything', 'nothing',
]);

const DETERMINER_OR_POSSESSIVE = new Set([
  'a', 'an', 'the', 'this', 'that', 'these', 'those', 'my', 'your', 'his',
  'her', 'its', 'our', 'their', 'some', 'any', 'every', 'each', 'no', 'many',
  'several', 'few', 'various', 'multiple', 'such', 'whose',
]);

const PREPOSITIONS = new Set([
  'of', 'in', 'on', 'at', 'for', 'with', 'by', 'from', 'about', 'through',
  'without', 'within', 'under', 'over', 'into', 'onto', 'between', 'among',
  'after', 'before', 'during', 'against', 'toward', 'towards', 'upon', 'beyond',
]);

const RELATIVE_PRONOUNS = new Set(['who', 'which', 'that']);

const SUBJECT_PRONOUNS = new Set(['i', 'you', 'he', 'she', 'it', 'we', 'they', 'who', 'that', 'which']);

const CLAUSE_BOUNDARY_PUNCT = new Set(['.', '!', '?', ';', ':', ',']);

function findPrevRawIndex(texts: string[], fromIdx: number): number {
  let depth = 0;
  for (let i = fromIdx - 1; i >= 0; i -= 1) {
    const t = texts[i] ?? '';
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
    if (CLAUSE_BOUNDARY_PUNCT.has(t)) return -1;
    return i;
  }
  return -1;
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
    if (p === 'ADV' && t.toLowerCase() !== 'not') continue;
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
  while (start > 0 && !CLAUSE_BOUNDARY_PUNCT.has(texts[start - 1] ?? '')) {
    start -= 1;
  }
  let end = targetIdx;
  while (end < texts.length - 1 && !CLAUSE_BOUNDARY_PUNCT.has(texts[end + 1] ?? '')) {
    end += 1;
  }
  for (let i = start; i <= end; i += 1) {
    if (i === targetIdx) continue;
    const p = poses[i];
    if (p === 'VERB' || p === 'AUX') return true;
  }
  return false;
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

  const prevRawIdx = findPrevRawIndex(texts, targetIdx);
  const prevRawText = prevRawIdx >= 0 ? (texts[prevRawIdx] ?? '').toLowerCase() : '';

  const prevIdx = findPrevSyntacticIndex(texts, poses, targetIdx);
  const nextIdx = findNextSyntacticIndex(texts, poses, targetIdx);
  const prevText = prevIdx >= 0 ? (texts[prevIdx] ?? '').toLowerCase() : '';
  const prevPos = prevIdx >= 0 ? (poses[prevIdx] ?? '') : '';
  const nextText = nextIdx >= 0 ? (texts[nextIdx] ?? '').toLowerCase() : '';
  const nextPos = nextIdx >= 0 ? (poses[nextIdx] ?? '') : '';

  if (DEGREE_ADVERBS.has(prevRawText)) {
    if (targetLower.endsWith('ly') && canBeAdv) return 'adv';
    if (canBeAdj) return 'adj';
  }

  if (canBeVerb) {
    if (MODAL_OR_AUX.has(prevText)) {
      return 'v';
    }

    if (HAVE_AUX.has(prevText) && !DETERMINER_OR_POSSESSIVE.has(prevRawText)) {
      return 'v';
    }

    if (LINKING_VERBS.has(prevText)) {
      if (targetLower.endsWith('ed') && nextText === 'by') {
        return 'v';
      }
      if (
        targetLower.endsWith('ing') &&
        (OBJECT_STARTERS.has(nextText) || nextPos === 'NOUN' || nextPos === 'PROPN')
      ) {
        return 'v';
      }
      if (canBeAdj && nextPos !== 'NOUN' && nextPos !== 'PROPN') {
        return 'adj';
      }
    }

    if (
      prevText === 'to' &&
      (nextIdx === -1 ||
        OBJECT_STARTERS.has(nextText) ||
        nextPos === 'NOUN' ||
        nextPos === 'PROPN' ||
        nextPos === 'ADP')
    ) {
      return 'v';
    }

    if (
      RELATIVE_PRONOUNS.has(prevText) &&
      (OBJECT_STARTERS.has(nextText) ||
        nextPos === 'ADP' ||
        targetLower.endsWith('s') ||
        targetLower.endsWith('ed'))
    ) {
      return 'v';
    }

    if ((prevText === 'and' || prevText === 'or') && prevIdx > 0) {
      const beforeCoordIdx = findPrevSyntacticIndex(texts, poses, prevIdx);
      const beforeCoordPos = beforeCoordIdx >= 0 ? (poses[beforeCoordIdx] ?? '') : '';
      if (beforeCoordPos === 'VERB') {
        return 'v';
      }
    }

    if (prevIdx === -1 && rawPos === 'n' && OBJECT_STARTERS.has(nextText)) {
      return 'v';
    }

    if (
      PREPOSITIONS.has(prevText) &&
      targetLower.endsWith('ing') &&
      (OBJECT_STARTERS.has(nextText) || nextPos === 'NOUN' || nextPos === 'PROPN')
    ) {
      return 'v';
    }

    const prevBlocksVerb =
      prevPos === 'DET' ||
      prevPos === 'ADJ' ||
      prevPos === 'ADP' ||
      DETERMINER_OR_POSSESSIVE.has(prevText) ||
      PREPOSITIONS.has(prevText) ||
      prevText.endsWith("'s") ||
      prevText === "'s";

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
          SUBJECT_PRONOUNS.has(prevText) ||
          nextPos === 'ADP';
        if (looksFiniteVerb) {
          return 'v';
        }
      }
    }
  }

  if (canBeAdj && (rawPos === 'v' || rawPos === 'n')) {
    const prevAllowsModifier =
      DETERMINER_OR_POSSESSIVE.has(prevText) ||
      PREPOSITIONS.has(prevText) ||
      prevPos === 'ADJ';
    if (prevAllowsModifier && (nextPos === 'NOUN' || nextPos === 'PROPN')) {
      if (rawPos === 'v' || targetLower.endsWith('ed') || targetLower.endsWith('ing')) {
        return 'adj';
      }
    }
  }

  if (canBeNoun && rawPos === 'v') {
    if (DETERMINER_OR_POSSESSIVE.has(prevText) && !MODAL_OR_AUX.has(prevText)) {
      if (nextPos !== 'NOUN' && nextPos !== 'PROPN') {
        return 'n';
      }
    }
    if (
      PREPOSITIONS.has(prevText) &&
      !targetLower.endsWith('ing') &&
      (nextIdx === -1 || nextPos === 'ADP' || nextPos === 'VERB' || nextPos === 'AUX' || nextPos === 'CCONJ')
    ) {
      return 'n';
    }
  }

  return rawPos;
}

export function detectPosInSentence(
  sentence: string,
  targetWord: string,
  lemma: string,
  allowedPos?: Set<string>,
): string {
  const cleanSentence = sentence.trim().slice(0, 600);
  if (!cleanSentence) return 'other';

  const doc = nlp.readDoc(cleanSentence);
  const tokens = doc.tokens();
  const texts = tokens.out(its.value) as string[];
  const poses = tokens.out(its.pos) as string[];

  const lowerTarget = targetWord.toLowerCase();
  const lowerLemma = lemma.toLowerCase();

  let targetIdx = -1;
  for (let i = 0; i < texts.length; i += 1) {
    const tokenText = texts[i];
    if (tokenText && tokenText.toLowerCase() === lowerTarget) {
      targetIdx = i;
      break;
    }
  }

  if (targetIdx === -1) {
    for (let i = 0; i < texts.length; i += 1) {
      const tokenText = texts[i];
      if (!tokenText) continue;
      const t = tokenText.toLowerCase();
      if (t === lowerLemma || t.startsWith(lowerLemma)) {
        targetIdx = i;
        break;
      }
    }
  }

  if (targetIdx === -1) return 'other';

  const tokenPos = poses[targetIdx];
  const mapped = (tokenPos ? UNIVERSAL_POS_MAP[tokenPos] : undefined) ?? 'other';
  return refinePosWithSyntax(texts, poses, targetIdx, mapped, allowedPos);
}
