import phraseRules from '../data/phrase-rules.json';
import {
  extractShortGloss,
  findDerivationalRoot,
  findMorphologicalBase,
  isInflectedStubTranslation,
  parseTranslationLines,
} from './ecdict';
import {
  getOrderedActiveGlossaries,
  isProperNounEntry,
  normalizeGlossaryPos,
  normalizeGlossaryTerm,
} from './glossary';
import type { PhraseIndex } from './phrases';
import type {
  CustomGlossary,
  DictData,
  QuickSearchExample,
  QuickSearchItem,
  QuickSearchRelatedWord,
  QuickSearchSense,
  RootWordInfo,
} from './types';

const STOP_EXAMPLE_WORDS = new Set<string>(phraseRules.commonFunctionWords);

const TAG_UPPER_LABELS: Record<string, string> = {
  zk: '中考',
  gk: '高考',
  cet4: 'CET4',
  cet6: 'CET6',
  ky: '考研',
  toefl: 'TOEFL',
  ielts: 'IELTS',
  gre: 'GRE',
  adv: '进阶',
};

export interface QuickSearchIndex {
  wordKeys: string[];
  examplesByWord: Map<string, QuickSearchExample[]>;
  derivedByRoot: Map<string, string[]>;
}

export function buildQuickSearchIndex(
  dict: DictData,
  phraseIndex: PhraseIndex,
): QuickSearchIndex {
  const wordKeys = Object.keys(dict.entries);
  const examplesByWord = new Map<string, QuickSearchExample[]>();
  const derivedByRoot = new Map<string, string[]>();

  for (const phrase of phraseIndex.byKey.values()) {
    const wordsInPhrase = phrase.display.toLowerCase().match(/[a-z]{3,}/g) ?? [];
    if (wordsInPhrase.length === 0) continue;
    const trWithEx = phrase.translations.find((t) => t.exampleEn && t.exampleCn);
    if (!trWithEx) continue;

    const seenInPhrase = new Set<string>();
    for (const w of wordsInPhrase) {
      if (STOP_EXAMPLE_WORDS.has(w) || seenInPhrase.has(w)) continue;
      seenInPhrase.add(w);
      const targetKey = dict.entries[w] ? w : (dict.inflections[w] ?? w);
      const list = examplesByWord.get(targetKey) ?? [];
      if (list.length < 3 && !list.some((item) => item.en === trWithEx.exampleEn)) {
        list.push({
          en: trWithEx.exampleEn,
          cn: trWithEx.exampleCn,
          phrase: phrase.display,
        });
        examplesByWord.set(targetKey, list);
      }
    }
  }

  for (const word of wordKeys) {
    const entry = dict.entries[word];
    if (!entry || isInflectedStubTranslation(entry[1])) continue;
    const root = findDerivationalRoot(dict, word);
    if (root && root !== word && dict.entries[root]) {
      const list = derivedByRoot.get(root) ?? [];
      if (list.length < 8 && !list.includes(word)) {
        list.push(word);
        derivedByRoot.set(root, list);
      }
    }
  }

  return {
    wordKeys,
    examplesByWord,
    derivedByRoot,
  };
}

function formatDictTags(tagStr: string, collins: number): string[] {
  const out: string[] = [];
  if (tagStr) {
    for (const raw of tagStr.split(' ')) {
      const label = TAG_UPPER_LABELS[raw];
      if (label && !out.includes(label)) {
        out.push(label);
      }
    }
  }
  if (collins >= 1) {
    out.push(`柯林斯 ${collins}★`);
  }
  return out.slice(0, 5);
}

function buildDerivedFamily(
  dict: DictData,
  index: QuickSearchIndex,
  word: string,
  rootKey: string | null,
): QuickSearchRelatedWord[] {
  const anchor = rootKey ?? word;
  const rawChildren = index.derivedByRoot.get(anchor) ?? [];
  const directChildren = rootKey ? (index.derivedByRoot.get(word) ?? []) : [];
  const candidates = Array.from(new Set([...directChildren, ...rawChildren])).filter(
    (w) => w !== word && w !== rootKey,
  );

  const out: QuickSearchRelatedWord[] = [];
  for (const cand of candidates) {
    const entry = dict.entries[cand];
    if (!entry) continue;
    const first = parseTranslationLines(entry[1])[0];
    if (!first) continue;
    out.push({
      word: cand,
      phonetic: entry[0],
      posLabel: first.posLabel || (first.domainTag ? `[${first.domainTag}]` : ''),
      meaning: extractShortGloss(first.meaning, 14),
    });
    if (out.length >= 6) break;
  }
  return out;
}

function buildWordSearchItem(
  dict: DictData,
  index: QuickSearchIndex,
  lemma: string,
  customSenses?: QuickSearchSense[],
  inflectedFrom?: string,
): QuickSearchItem | null {
  let effectiveLemma = lemma;
  let entry = dict.entries[effectiveLemma];
  if (entry && isInflectedStubTranslation(entry[1])) {
    const base = findMorphologicalBase(dict, effectiveLemma);
    if (base && dict.entries[base]) {
      effectiveLemma = base;
      entry = dict.entries[base];
    }
  }

  if (!entry && (!customSenses || customSenses.length === 0)) {
    return null;
  }

  const phonetic = entry ? entry[0] : '';
  const rawTrans = entry ? entry[1] : '';
  const tagStr = entry ? entry[2] : '';
  const collins = entry ? entry[3] : 0;

  const parsedSenses: QuickSearchSense[] = rawTrans
    ? parseTranslationLines(rawTrans).map((s) => ({
        posLabel: s.posLabel,
        domainTag: s.domainTag,
        meaning: s.meaning,
      }))
    : [];

  const senses = customSenses && customSenses.length > 0
    ? [...customSenses, ...parsedSenses]
    : parsedSenses;
  if (senses.length === 0) return null;

  const rootKey = findDerivationalRoot(dict, effectiveLemma);
  let rootWord: RootWordInfo | undefined;
  if (rootKey && rootKey !== effectiveLemma && dict.entries[rootKey]) {
    const rEntry = dict.entries[rootKey]!;
    const rFirst = parseTranslationLines(rEntry[1])[0];
    if (rFirst) {
      rootWord = {
        word: rootKey,
        phonetic: rEntry[0],
        posLabel: rFirst.posLabel || (rFirst.domainTag ? `[${rFirst.domainTag}]` : ''),
        meaning: rFirst.meaning,
      };
    }
  }

  const derivedWords = buildDerivedFamily(dict, index, effectiveLemma, rootKey);
  const directExamples = index.examplesByWord.get(effectiveLemma) ?? [];
  const rootExamples =
    directExamples.length === 0 && rootKey ? (index.examplesByWord.get(rootKey) ?? []) : [];
  const examples = directExamples.length > 0 ? directExamples : rootExamples;

  const tags = formatDictTags(tagStr, collins);
  if (customSenses && customSenses.length > 0) {
    tags.unshift('自定义词表');
  }

  return {
    id: `w:${effectiveLemma}`,
    kind: customSenses && !entry ? 'glossary' : 'word',
    term: effectiveLemma,
    phonetic,
    inflectedFrom:
      inflectedFrom && inflectedFrom.toLowerCase() !== effectiveLemma ? inflectedFrom : undefined,
    tags: tags.slice(0, 5),
    senses,
    rootWord,
    derivedWords,
    examples,
  };
}

function scoreChineseMatch(text: string, query: string): number {
  const idx = text.indexOf(query);
  if (idx === -1) return 0;
  const cleaned = text.replace(/\([^)]*\)|（[^）]*）|\[[^\]]*\]|[a-z]{1,6}\./gi, '');
  const segments = cleaned
    .split(/[,，;；、\n\\]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const seg of segments) {
    if (seg === query) return 940;
  }
  for (const seg of segments) {
    if (seg.startsWith(query)) return 810 - Math.min(40, (seg.length - query.length) * 4);
  }
  return 640 - Math.min(60, idx * 2);
}

function rankBonusForDictEntry(tagStr: string, collins: number): number {
  let bonus = collins * 6;
  if (tagStr.includes('cet4') || tagStr.includes('gk')) bonus += 18;
  else if (tagStr.includes('cet6') || tagStr.includes('ky')) bonus += 14;
  else if (tagStr.includes('toefl') || tagStr.includes('ielts') || tagStr.includes('gre')) {
    bonus += 10;
  }
  return bonus;
}

export function searchAllSources(params: {
  query: string;
  dict: DictData;
  phraseIndex: PhraseIndex;
  searchIndex: QuickSearchIndex;
  glossaries: CustomGlossary[];
  hostname?: string;
  limit?: number;
}): QuickSearchItem[] {
  const { query, dict, phraseIndex, searchIndex, glossaries, hostname, limit = 24 } = params;
  const cleanQuery = normalizeGlossaryTerm(query);
  if (!cleanQuery) return [];

  const lowerQuery = cleanQuery.toLowerCase();
  const isChineseQuery = /[\u4e00-\u9fff]/.test(cleanQuery);
  const activeGlossaries = getOrderedActiveGlossaries(glossaries, hostname);

  const customWordSensesMap = new Map<string, QuickSearchSense[]>();
  for (const g of activeGlossaries) {
    for (const entry of g.entries) {
      if (isProperNounEntry(entry)) continue;
      const key = normalizeGlossaryTerm(entry.term).toLowerCase();
      if (!key || customWordSensesMap.has(key)) continue;
      customWordSensesMap.set(
        key,
        entry.senses.map((s) => ({
          posLabel: normalizeGlossaryPos(s.pos) || '词表',
          domainTag: null,
          meaning: s.meaning,
          glossaryName: g.name,
        })),
      );
    }
  }

  interface ScoredCandidate {
    score: number;
    key: string;
    build: () => QuickSearchItem | null;
  }

  const candidates: ScoredCandidate[] = [];
  const seenKeys = new Set<string>();

  if (isChineseQuery) {
    for (const [termKey, customSenses] of customWordSensesMap.entries()) {
      const joined = customSenses.map((s) => s.meaning).join('；');
      const sc = scoreChineseMatch(joined, cleanQuery);
      if (sc <= 0) continue;
      const idKey = termKey.includes(' ') ? `p:${termKey}` : `w:${termKey}`;
      if (seenKeys.has(idKey)) continue;
      seenKeys.add(idKey);
      candidates.push({
        score: sc + 120,
        key: idKey,
        build: () => {
          if (!termKey.includes(' ')) {
            return buildWordSearchItem(dict, searchIndex, termKey, customSenses);
          }
          const builtinPhrase = phraseIndex.byKey.get(termKey);
          return {
            id: idKey,
            kind: 'phrase',
            term: builtinPhrase?.display ?? termKey,
            phonetic: '',
            tags: ['自定义词表', '固定短语'],
            senses: customSenses,
            derivedWords: [],
            examples: (builtinPhrase?.translations ?? [])
              .filter((t) => t.exampleEn || t.exampleCn)
              .slice(0, 3)
              .map((t) => ({ en: t.exampleEn, cn: t.exampleCn })),
          };
        },
      });
    }

    for (const phrase of phraseIndex.byKey.values()) {
      const idKey = `p:${phrase.key}`;
      if (seenKeys.has(idKey)) continue;
      const joined = phrase.translations.map((t) => t.meaning).join('；');
      const sc = scoreChineseMatch(joined, cleanQuery);
      if (sc <= 0) continue;
      seenKeys.add(idKey);
      candidates.push({
        score: sc + 12,
        key: idKey,
        build: () => ({
          id: idKey,
          kind: 'phrase',
          term: phrase.display,
          phonetic: '',
          tags: ['固定短语', ...phrase.tags.slice(0, 3)],
          senses: phrase.translations.map((t) => ({
            posLabel: '短语',
            domainTag: null,
            meaning: t.meaning,
          })),
          derivedWords: [],
          examples: phrase.translations
            .filter((t) => t.exampleEn || t.exampleCn)
            .slice(0, 3)
            .map((t) => ({ en: t.exampleEn, cn: t.exampleCn })),
        }),
      });
    }

    for (const word of searchIndex.wordKeys) {
      const entry = dict.entries[word];
      if (!entry) continue;
      const idKey = `w:${word}`;
      if (seenKeys.has(idKey)) continue;
      if (!entry[1].includes(cleanQuery)) continue;
      if (isInflectedStubTranslation(entry[1])) continue;
      const sc = scoreChineseMatch(entry[1], cleanQuery);
      if (sc <= 0) continue;
      seenKeys.add(idKey);
      candidates.push({
        score: sc + rankBonusForDictEntry(entry[2], entry[3]),
        key: idKey,
        build: () =>
          buildWordSearchItem(dict, searchIndex, word, customWordSensesMap.get(word)),
      });
    }
  } else {
    for (const [termKey, customSenses] of customWordSensesMap.entries()) {
      let sc = 0;
      if (termKey === lowerQuery) sc = 1150;
      else if (termKey.startsWith(lowerQuery)) sc = 980 - Math.min(60, termKey.length - lowerQuery.length);
      else if (lowerQuery.length >= 2 && termKey.includes(lowerQuery)) sc = 760;
      if (sc <= 0) continue;

      const idKey = termKey.includes(' ') ? `p:${termKey}` : `w:${termKey}`;
      if (seenKeys.has(idKey)) continue;
      seenKeys.add(idKey);
      candidates.push({
        score: sc,
        key: idKey,
        build: () => {
          if (!termKey.includes(' ')) {
            return buildWordSearchItem(dict, searchIndex, termKey, customSenses);
          }
          const builtinPhrase = phraseIndex.byKey.get(termKey);
          return {
            id: idKey,
            kind: 'phrase',
            term: builtinPhrase?.display ?? termKey,
            phonetic: '',
            tags: ['自定义词表', '固定短语'],
            senses: customSenses,
            derivedWords: [],
            examples: (builtinPhrase?.translations ?? [])
              .filter((t) => t.exampleEn || t.exampleCn)
              .slice(0, 3)
              .map((t) => ({ en: t.exampleEn, cn: t.exampleCn })),
          };
        },
      });
    }

    const directInflected =
      dict.inflections[lowerQuery] ?? findMorphologicalBase(dict, lowerQuery);
    if (directInflected && directInflected !== lowerQuery && dict.entries[directInflected]) {
      const idKey = `w:${directInflected}`;
      if (!seenKeys.has(idKey)) {
        seenKeys.add(idKey);
        candidates.push({
          score: 1060,
          key: idKey,
          build: () =>
            buildWordSearchItem(
              dict,
              searchIndex,
              directInflected,
              customWordSensesMap.get(directInflected),
              lowerQuery,
            ),
        });
      }
    }

    for (const phrase of phraseIndex.byKey.values()) {
      const idKey = `p:${phrase.key}`;
      if (seenKeys.has(idKey)) continue;
      const pLower = phrase.display.toLowerCase();
      let sc = 0;
      if (pLower === lowerQuery || phrase.key === lowerQuery) {
        sc = 1090;
      } else if (pLower.startsWith(lowerQuery)) {
        sc = 880 - Math.min(50, pLower.length - lowerQuery.length);
      } else if (lowerQuery.length >= 3 && pLower.includes(` ${lowerQuery}`)) {
        sc = 720;
      }
      if (sc <= 0) continue;
      seenKeys.add(idKey);
      candidates.push({
        score: sc,
        key: idKey,
        build: () => ({
          id: idKey,
          kind: 'phrase',
          term: phrase.display,
          phonetic: '',
          tags: ['固定短语', ...phrase.tags.slice(0, 3)],
          senses: phrase.translations.map((t) => ({
            posLabel: '短语',
            domainTag: null,
            meaning: t.meaning,
          })),
          derivedWords: [],
          examples: phrase.translations
            .filter((t) => t.exampleEn || t.exampleCn)
            .slice(0, 3)
            .map((t) => ({ en: t.exampleEn, cn: t.exampleCn })),
        }),
      });
    }

    for (const word of searchIndex.wordKeys) {
      const entry = dict.entries[word];
      if (!entry) continue;
      let sc = 0;
      let targetWord = word;
      let inflectedFrom: string | undefined;

      if (word === lowerQuery) {
        sc = 1100;
        if (isInflectedStubTranslation(entry[1])) {
          const base = findMorphologicalBase(dict, word);
          if (base && dict.entries[base]) {
            targetWord = base;
            inflectedFrom = word;
          }
        }
      } else if (word.startsWith(lowerQuery)) {
        if (isInflectedStubTranslation(entry[1])) continue;
        const lenDiff = word.length - lowerQuery.length;
        sc = 920 - Math.min(120, lenDiff * 9) + rankBonusForDictEntry(entry[2], entry[3]);
      } else if (lowerQuery.length >= 4 && word.includes(lowerQuery)) {
        if (isInflectedStubTranslation(entry[1])) continue;
        sc = 580 - Math.min(80, word.length * 3) + rankBonusForDictEntry(entry[2], entry[3]);
      }

      if (sc <= 0) continue;
      const idKey = `w:${targetWord}`;
      if (seenKeys.has(idKey)) continue;
      seenKeys.add(idKey);
      const finalTarget = targetWord;
      const finalInflected = inflectedFrom;
      candidates.push({
        score: sc,
        key: idKey,
        build: () =>
          buildWordSearchItem(
            dict,
            searchIndex,
            finalTarget,
            customWordSensesMap.get(finalTarget),
            finalInflected,
          ),
      });
    }
  }

  candidates.sort((a, b) => b.score - a.score);

  const results: QuickSearchItem[] = [];
  for (const cand of candidates) {
    if (results.length >= limit) break;
    const built = cand.build();
    if (built) {
      results.push(built);
    }
  }
  return results;
}
