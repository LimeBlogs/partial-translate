export interface PerceptronModelData {
  classes: string[];
  tagdict: Record<string, number>;
  weights: Record<string, number[]>;
}

export interface TokenizedItem {
  text: string;
  start: number;
  end: number;
}

const TOKEN_REGEX = /[A-Za-z]+(?:['’][A-Za-z]+)?|\d+(?:[.,:/-]\d+)*|[^\s]/g;

export function tokenizeSentence(sentence: string): TokenizedItem[] {
  const items: TokenizedItem[] = [];
  TOKEN_REGEX.lastIndex = 0;
  let match = TOKEN_REGEX.exec(sentence);
  while (match) {
    const text = match[0];
    items.push({
      text,
      start: match.index,
      end: match.index + text.length,
    });
    match = TOKEN_REGEX.exec(sentence);
  }
  return items;
}

function normalizeWord(word: string): string {
  if (/^\d{4}$/.test(word)) return '!YEAR';
  if (/^\d/.test(word) && /^[\d.,:/-]+$/.test(word)) return '!DIGITS';
  return word.toLowerCase().replace(/’/g, "'");
}

function getFeatures(
  i: number,
  context: string[],
  rawWords: string[],
  prev: number,
  prev2: number,
): string[] {
  const w = context[i] ?? '';
  const prevW = context[i - 1] ?? '';
  const prev2W = context[i - 2] ?? '';
  const nextW = context[i + 1] ?? '';
  const next2W = context[i + 2] ?? '';
  const raw = rawWords[i - 2] ?? '';

  const feats = [
    'b',
    `s3=${w.slice(-3)}`,
    `s2=${w.slice(-2)}`,
    `p1=${w[0] ?? ''}`,
    `t-1=${prev}`,
    `t-2=${prev2}`,
    `t-12=${prev}+${prev2}`,
    `w=${w}`,
    `t-1w=${prev}+${w}`,
    `w-1=${prevW}`,
    `w-1s3=${prevW.slice(-3)}`,
    `w-2=${prev2W}`,
    `w+1=${nextW}`,
    `w+1s3=${nextW.slice(-3)}`,
    `w+2=${next2W}`,
  ];

  if (raw.length > 0 && raw[0]! >= 'A' && raw[0]! <= 'Z') {
    feats.push(i === 2 ? 'cap0' : 'cap');
  }
  if (raw.includes('-')) {
    feats.push('hyph');
  }
  if (/\d/.test(raw)) {
    feats.push('dig');
  }

  return feats;
}

export function tagTokensWithPerceptron(
  model: PerceptronModelData,
  rawWords: string[],
): string[] {
  const classCount = model.classes.length;
  const context = ['!S1', '!S2', ...rawWords.map(normalizeWord), '!E1', '!E2'];
  const result: string[] = [];
  let prev = -1;
  let prev2 = -2;

  for (let i = 0; i < rawWords.length; i += 1) {
    const raw = rawWords[i] ?? '';
    let guess = model.tagdict[raw];
    if (guess === undefined) {
      const feats = getFeatures(i + 2, context, rawWords, prev, prev2);
      const scores = new Int32Array(classCount);
      for (const f of feats) {
        const pairs = model.weights[f];
        if (!pairs) continue;
        for (let k = 0; k < pairs.length; k += 2) {
          const c = pairs[k];
          const val = pairs[k + 1];
          if (c !== undefined && val !== undefined) {
            scores[c] = (scores[c] ?? 0) + val;
          }
        }
      }
      let best = 0;
      for (let c = 1; c < classCount; c += 1) {
        if ((scores[c] ?? 0) > (scores[best] ?? 0)) {
          best = c;
        }
      }
      guess = best;
    }

    result.push(model.classes[guess] ?? 'other');
    prev2 = prev;
    prev = guess;
  }

  return result;
}

