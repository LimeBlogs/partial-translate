import winkNLP from 'wink-nlp';
import model from 'wink-eng-lite-web-model';
import nlpRules from '../data/nlp-rules.json';

const nlp = winkNLP(model);
const its = nlp.its;

const UNIVERSAL_POS_MAP: Record<string, string> = nlpRules.universalPosMap;
const MODAL_OR_AUX = new Set(nlpRules.modalOrAux);
const OBJECT_STARTERS = new Set(nlpRules.objectStarters);
const DETERMINER_OR_POSSESSIVE = new Set(nlpRules.determinerOrPossessive);
const SUBJECT_PRONOUNS = new Set(nlpRules.subjectPronouns);
const CLAUSE_BOUNDARY_PUNCT = new Set(nlpRules.clauseBoundaryPunct);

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
  const targetLower = (texts[targetIdx] ?? '').toLowerCase();

  const prevIdx = findPrevSyntacticIndex(texts, poses, targetIdx);
  const nextIdx = findNextSyntacticIndex(texts, poses, targetIdx);
  const prevText = prevIdx >= 0 ? (texts[prevIdx] ?? '').toLowerCase() : '';
  const prevPos = prevIdx >= 0 ? (poses[prevIdx] ?? '') : '';
  const nextText = nextIdx >= 0 ? (texts[nextIdx] ?? '').toLowerCase() : '';

  if (canBeVerb) {
    if (MODAL_OR_AUX.has(prevText)) {
      return 'v';
    }

    if (
      prevText === 'to' &&
      (nextIdx === -1 ||
        OBJECT_STARTERS.has(nextText) ||
        poses[nextIdx] === 'NOUN' ||
        poses[nextIdx] === 'PROPN')
    ) {
      return 'v';
    }

    const prevBlocksVerb =
      prevPos === 'DET' ||
      prevPos === 'ADJ' ||
      prevPos === 'ADP' ||
      DETERMINER_OR_POSSESSIVE.has(prevText) ||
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
          SUBJECT_PRONOUNS.has(prevText);
        if (looksFiniteVerb) {
          return 'v';
        }
      }
    }
  }

  if (canBeNoun && rawPos === 'v') {
    if (DETERMINER_OR_POSSESSIVE.has(prevText) && !MODAL_OR_AUX.has(prevText)) {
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
