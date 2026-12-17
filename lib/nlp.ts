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

export function detectPosInSentence(
  sentence: string,
  targetWord: string,
  lemma: string,
): string {
  const cleanSentence = sentence.trim().slice(0, 600);
  if (!cleanSentence) return 'other';

  const doc = nlp.readDoc(cleanSentence);
  const tokens = doc.tokens();
  const texts = tokens.out(its.value) as string[];
  const poses = tokens.out(its.pos) as string[];

  const lowerTarget = targetWord.toLowerCase();
  const lowerLemma = lemma.toLowerCase();

  for (let i = 0; i < texts.length; i += 1) {
    const tokenText = texts[i];
    const tokenPos = poses[i];
    if (tokenText && tokenText.toLowerCase() === lowerTarget) {
      return (tokenPos ? UNIVERSAL_POS_MAP[tokenPos] : undefined) ?? 'other';
    }
  }

  for (let i = 0; i < texts.length; i += 1) {
    const tokenText = texts[i];
    const tokenPos = poses[i];
    if (!tokenText) continue;
    const t = tokenText.toLowerCase();
    if (t === lowerLemma || t.startsWith(lowerLemma)) {
      return (tokenPos ? UNIVERSAL_POS_MAP[tokenPos] : undefined) ?? 'other';
    }
  }

  return 'other';
}
