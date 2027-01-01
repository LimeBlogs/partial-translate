import phraseRules from '../data/phrase-rules.json';
import { fetchBingWebDefinition } from '../lib/bing-dict';
import {
  detectInflectionLabel,
  extractShortGloss,
  findDerivationalRoot,
  findMorphologicalBase,
  getPosDisplayLabel,
  isInflectedStubTranslation,
  matchesSelectedTags,
  parseTranslationLines,
  rankSenses,
  resolveLemma,
} from '../lib/ecdict';
import {
  GLOSSARY_STORAGE_KEY,
  collectActiveGlossaryTerms,
  glossaryHasMultiPosMatch,
  loadGlossaries,
  lookupGlossaryMatch,
  parseGlossaryMetaFromPrefix,
  parseGlossaryPayload,
  saveGlossaries,
  upsertLocalGlossaryEntry,
} from '../lib/glossary';
import { runLlmBatchAgent } from '../lib/llm-agent';
import {
  clearLlmCache,
  getLlmCacheStats,
  lookupLlmCacheBatch,
  saveLlmCacheBatch,
} from '../lib/llm-cache';
import {
  fetchOpenAIModels,
  streamOpenAIChat,
  testOpenAIConnection,
  type OpenAIChatMessage,
} from '../lib/llm-client';
import type {
  AnalyzeSentencePosResponse,
  AnalyzeTextsResponse,
  DictCountsResponse,
  ExplodeSelectionResponse,
  FetchLlmModelsResponse,
  FetchRemoteGlossaryResponse,
  LlmCacheLookupResponse,
  LlmCacheStatsResponse,
  LlmTranslateBatchResponse,
  LookupBingWebResponse,
  LookupContextResponse,
  LookupPhraseResponse,
  LookupRubyBatchResponse,
  MarkKnownResponse,
  PeekRemoteGlossaryMetaResponse,
  RuntimeRequest,
  SearchDictionaryResponse,
  TestLlmConnectionResponse,
  UpsertGlossaryEntryResponse,
} from '../lib/messages';
import {
  clearPosSentenceCaches,
  detectPosInSentence,
  detectPosWithPerceptron,
  releaseWinkNlp,
} from '../lib/nlp';
import type { PerceptronModelData } from '../lib/perceptron';
import {
  analyzeTextSpans,
  buildPhraseIndex,
  explodeTextToChips,
  type PhraseIndex,
} from '../lib/phrases';
import {
  buildQuickSearchIndex,
  searchAllSources,
  type QuickSearchIndex,
} from '../lib/quick-search';
import { getSettings, onSettingsChanged, updateSettings } from '../lib/storage';
import {
  DOMAIN_LABELS,
  type BingWebResult,
  type CustomGlossary,
  type DictData,
  type DomainId,
  type GlossaryScope,
  type InnerWordItem,
  type PhraseData,
  type PhraseTranslationItem,
  type RootWordInfo,
  type SenseItem,
  type SentencePosToken,
  type UserSettings,
} from '../lib/types';

const COMMON_FUNCTION_WORDS = new Set(phraseRules.commonFunctionWords);

const POS_SHORT_MAP: Record<string, string> = {
  n: 'n.',
  v: 'v.',
  adj: 'adj.',
  adv: 'adv.',
  prep: 'prep.',
  conj: 'conj.',
  pron: 'pron.',
  art: 'art.',
  num: 'num.',
  int: 'int.',
};

let dictPromise: Promise<DictData> | null = null;
let phraseIndexPromise: Promise<PhraseIndex> | null = null;
let quickSearchIndexPromise: Promise<QuickSearchIndex> | null = null;
let perceptronModelPromise: Promise<PerceptronModelData> | null = null;
let cachedSettings: UserSettings | null = null;
let cachedGlossaries: CustomGlossary[] | null = null;
const bingWebCache = new Map<string, BingWebResult>();
const activeLlmJobs = new Map<string, { tabId?: number; controller: AbortController }>();

function loadPerceptronModel(): Promise<PerceptronModelData> {
  if (!perceptronModelPromise) {
    perceptronModelPromise = fetch(browser.runtime.getURL('/perceptron-pos.json'))
      .then((res) => res.json() as Promise<PerceptronModelData>);
  }
  return perceptronModelPromise;
}

async function detectContextPos(
  sentence: string,
  word: string,
  lemma: string,
  allowedPos?: Set<string>,
  charOffset?: number,
): Promise<string> {
  const settings = await ensureSettings();
  if (settings.posEngine === 'perceptron') {
    const modelData = await loadPerceptronModel();
    return detectPosWithPerceptron(modelData, sentence, word, lemma, allowedPos, charOffset);
  }
  return detectPosInSentence(sentence, word, lemma, allowedPos, charOffset);
}

function loadDict(): Promise<DictData> {
  if (!dictPromise) {
    dictPromise = fetch(browser.runtime.getURL('/ecdict.json'))
      .then((res) => res.json() as Promise<DictData>);
  }
  return dictPromise;
}

function loadPhraseIndex(): Promise<PhraseIndex> {
  if (!phraseIndexPromise) {
    phraseIndexPromise = Promise.all([
      loadDict(),
      fetch(browser.runtime.getURL('/phrases.json')).then((res) => res.json() as Promise<PhraseData>),
    ]).then(([dict, phraseData]) => buildPhraseIndex(phraseData, dict));
  }
  return phraseIndexPromise;
}

function loadQuickSearchIndex(): Promise<QuickSearchIndex> {
  if (!quickSearchIndexPromise) {
    quickSearchIndexPromise = Promise.all([loadDict(), loadPhraseIndex()]).then(
      ([dict, phraseIndex]) => buildQuickSearchIndex(dict, phraseIndex),
    );
  }
  return quickSearchIndexPromise;
}

async function ensureSettings(): Promise<UserSettings> {
  if (!cachedSettings) {
    cachedSettings = await getSettings();
  }
  return cachedSettings;
}

async function ensureGlossaries(): Promise<CustomGlossary[]> {
  if (!cachedGlossaries) {
    cachedGlossaries = await loadGlossaries();
  }
  return cachedGlossaries;
}

interface ResolvedWordContext {
  lemma: string;
  phonetic: string;
  tags: string[];
  detectedPos: string;
  senses: SenseItem[];
  bestSense: SenseItem | undefined;
  lemmaPosSet: Set<string>;
}

async function resolveContextualWord(params: {
  dict: DictData;
  glossaries: CustomGlossary[];
  word: string;
  lemmaHint: string;
  sentence: string;
  charOffset?: number;
  domain: DomainId;
  hostname?: string;
  allowDerivationalFallback?: boolean;
}): Promise<ResolvedWordContext | null> {
  const {
    dict,
    glossaries,
    word,
    lemmaHint,
    sentence,
    charOffset,
    domain,
    hostname,
    allowDerivationalFallback,
  } = params;

  const normalizedWord = word.replace(/’/g, "'");
  const strippedPossessive =
    normalizedWord.toLowerCase().endsWith("'s") && normalizedWord.length > 2
      ? normalizedWord.slice(0, -2)
      : normalizedWord;
  const normalizedHint = lemmaHint.replace(/’/g, "'");

  const directLemma =
    resolveLemma(dict, normalizedHint) ??
    resolveLemma(dict, normalizedWord) ??
    resolveLemma(dict, strippedPossessive) ??
    (allowDerivationalFallback
      ? (findDerivationalRoot(dict, normalizedWord) ?? findDerivationalRoot(dict, strippedPossessive))
      : null);
  const directEntry = directLemma ? dict.entries[directLemma] : undefined;

  const baseLemma =
    findMorphologicalBase(dict, normalizedWord) ?? findMorphologicalBase(dict, strippedPossessive);
  const baseEntry = baseLemma ? dict.entries[baseLemma] : undefined;

  const directPosSet = directEntry
    ? new Set(parseTranslationLines(directEntry[1]).map((item) => item.pos))
    : new Set<string>();
  const combinedPosSet = new Set(directPosSet);
  const basePosSet = baseEntry
    ? new Set(parseTranslationLines(baseEntry[1]).map((item) => item.pos))
    : null;
  if (basePosSet) {
    for (const p of basePosSet) combinedPosSet.add(p);
  }

  const glossaryCandidates = [word, baseLemma ?? '', directLemma ?? '', lemmaHint];
  const concretePos = Array.from(combinedPosSet).filter((p) => p !== 'other');
  const needsNlpForCustom = glossaryHasMultiPosMatch(glossaries, hostname, glossaryCandidates);

  let detectedPos: string;
  if (concretePos.length === 1 && !needsNlpForCustom && concretePos[0]) {
    detectedPos = concretePos[0];
  } else {
    detectedPos = await detectContextPos(
      sentence,
      word,
      baseLemma ?? directLemma ?? lemmaHint,
      combinedPosSet.size > 0 ? combinedPosSet : undefined,
      charOffset,
    );
  }

  const customMatch = lookupGlossaryMatch(glossaries, hostname, glossaryCandidates, detectedPos);
  if (customMatch?.isProperNoun) return null;
  if (!directEntry && !customMatch) return null;

  const preferBase =
    Boolean(directEntry && baseLemma && baseEntry && basePosSet) &&
    (isInflectedStubTranslation(directEntry![1]) ||
      (detectedPos !== 'other' &&
        !directPosSet.has(detectedPos) &&
        Boolean(basePosSet?.has(detectedPos))));

  const lemma =
    preferBase && baseLemma
      ? baseLemma
      : (directLemma ?? customMatch?.entry.term.toLowerCase() ?? word.toLowerCase());
  const entry = preferBase && baseEntry ? baseEntry : directEntry;

  const phonetic = entry ? entry[0] : '';
  const translation = entry ? entry[1] : '';
  const tagStr = entry ? entry[2] : '';
  const dictSenses: SenseItem[] = translation ? rankSenses(translation, detectedPos, domain) : [];
  let senses: SenseItem[] = dictSenses;
  if (customMatch && customMatch.senses.length > 0) {
    const demoted = dictSenses.map((s) => ({ ...s, isBest: false }));
    senses = [...customMatch.senses, ...demoted];
  }

  const tags = tagStr ? tagStr.split(' ').filter(Boolean) : [];
  const lemmaPosSet = preferBase && basePosSet ? basePosSet : directPosSet;

  return {
    lemma,
    phonetic,
    tags,
    detectedPos,
    senses,
    bestSense: senses[0],
    lemmaPosSet,
  };
}

async function broadcastToTabs(message: unknown): Promise<void> {
  const tabs = await browser.tabs.query({});
  await Promise.allSettled(
    tabs
      .filter((tab) => typeof tab.id === 'number')
      .map((tab) => browser.tabs.sendMessage(tab.id as number, message)),
  );
}

export default defineBackground(() => {
  onSettingsChanged((next) => {
    const prevEngine = cachedSettings?.posEngine;
    cachedSettings = next;
    if (prevEngine && prevEngine !== next.posEngine) {
      clearPosSentenceCaches();
      if (next.posEngine === 'wink') {
        perceptronModelPromise = null;
      } else {
        releaseWinkNlp();
      }
    }
  });

  browser.storage.onChanged.addListener((changes, areaName) => {
    if (areaName === 'local' && changes[GLOSSARY_STORAGE_KEY]) {
      const next = changes[GLOSSARY_STORAGE_KEY].newValue as CustomGlossary[] | undefined;
      cachedGlossaries = Array.isArray(next) ? next : null;
      void broadcastToTabs({ type: 'SETTINGS_UPDATED' });
    }
  });

  const abortLlmJobsForTab = (tabId: number) => {
    for (const [jobId, entry] of activeLlmJobs.entries()) {
      if (entry.tabId === tabId) {
        entry.controller.abort();
        activeLlmJobs.delete(jobId);
      }
    }
  };

  browser.tabs.onRemoved.addListener((tabId) => {
    abortLlmJobsForTab(tabId);
  });

  browser.tabs.onUpdated.addListener((tabId, changeInfo) => {
    if (changeInfo.status === 'loading') {
      abortLlmJobsForTab(tabId);
    }
  });

  browser.runtime.onMessage.addListener((rawMessage: unknown, sender) => {
    const msg = rawMessage as RuntimeRequest | undefined;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) {
      return undefined;
    }

    if (msg.type === 'ANALYZE_TEXTS') {
      return (async (): Promise<AnalyzeTextsResponse> => {
        const [dict, settings, glossaries] = await Promise.all([
          loadDict(),
          ensureSettings(),
          ensureGlossaries(),
        ]);
        const phraseIndex = settings.phraseEnabled ? await loadPhraseIndex() : null;
        const knownWords = new Set(settings.knownWords.map((w) => w.toLowerCase()));
        const knownPhrases = new Set(settings.knownPhrases.map((p) => p.toLowerCase()));
        const customTerms = collectActiveGlossaryTerms(glossaries, msg.hostname);

        const spans = msg.texts.map((text, idx) =>
          analyzeTextSpans(text, dict, phraseIndex, {
            phraseEnabled: settings.phraseEnabled,
            selectedTags: settings.selectedTags,
            knownWords,
            knownPhrases,
            customWords: customTerms.words,
            customPhrases: customTerms.phrases,
            ignoredWords: customTerms.ignoredWords,
            ignoredPhrases: customTerms.ignoredPhrases,
            before: msg.contexts?.[idx]?.before,
            after: msg.contexts?.[idx]?.after,
          }),
        );

        return { spans };
      })();
    }

    if (msg.type === 'EXPLODE_SELECTION') {
      return (async (): Promise<ExplodeSelectionResponse> => {
        const [dict, phraseIndex, settings, glossaries] = await Promise.all([
          loadDict(),
          loadPhraseIndex(),
          ensureSettings(),
          ensureGlossaries(),
        ]);
        const knownWords = new Set(settings.knownWords.map((w) => w.toLowerCase()));
        const knownPhrases = new Set(settings.knownPhrases.map((p) => p.toLowerCase()));
        const customTerms = collectActiveGlossaryTerms(glossaries, msg.hostname);
        return explodeTextToChips(msg.text, dict, phraseIndex, {
          selectedTags: settings.selectedTags,
          knownWords,
          knownPhrases,
          broadMode: settings.bingWebEnabled && settings.bigBangBroadMode,
          customWords: customTerms.words,
          customPhrases: customTerms.phrases,
          ignoredWords: customTerms.ignoredWords,
          ignoredPhrases: customTerms.ignoredPhrases,
        });
      })();
    }

    if (msg.type === 'LOOKUP_RUBY_BATCH') {
      return (async (): Promise<LookupRubyBatchResponse> => {
        const [dict, phraseIndex, glossaries] = await Promise.all([
          loadDict(),
          loadPhraseIndex(),
          ensureGlossaries(),
        ]);
        const results: LookupRubyBatchResponse['results'] = {};

        for (const item of msg.items) {
          if (item.kind === 'phrase') {
            const customPhrase = lookupGlossaryMatch(
              glossaries,
              msg.hostname,
              [item.key, item.text],
              'other',
            );
            if (customPhrase?.isProperNoun) continue;
            if (customPhrase && customPhrase.senses[0]) {
              results[item.id] = {
                pos: '',
                gloss: extractShortGloss(customPhrase.senses[0].meaning, 10),
              };
              continue;
            }
            const phrase = phraseIndex.byKey.get(item.key.toLowerCase());
            const firstTr = phrase?.translations[0];
            if (!firstTr) continue;
            results[item.id] = {
              pos: '',
              gloss: extractShortGloss(firstTr.meaning, 10),
            };
            continue;
          }

          const resolved = await resolveContextualWord({
            dict,
            glossaries,
            word: item.text,
            lemmaHint: item.key,
            sentence: item.sentence,
            charOffset: item.charOffset,
            domain: msg.domain,
            hostname: msg.hostname,
          });
          const best = resolved?.bestSense;
          if (!best) continue;

          results[item.id] = {
            pos:
              best.posLabel === '词表'
                ? ''
                : best.posLabel || (best.domainTag ? `[${best.domainTag}]` : ''),
            gloss: extractShortGloss(best.meaning, 7),
          };
        }

        return { results };
      })();
    }

    if (msg.type === 'LOOKUP_BING_WEB') {
      return (async (): Promise<LookupBingWebResponse> => {
        const settings = await ensureSettings();
        if (!settings.bingWebEnabled) {
          return { ok: false, data: null };
        }
        const key = msg.word.trim().toLowerCase();
        if (!key) return { ok: false, data: null };

        const cached = bingWebCache.get(key);
        if (cached) {
          return { ok: true, data: cached };
        }

        const data = await fetchBingWebDefinition(msg.word);
        if (!data) {
          return { ok: false, data: null };
        }

        if (bingWebCache.size >= 300) {
          const oldest = bingWebCache.keys().next().value;
          if (oldest) bingWebCache.delete(oldest);
        }
        bingWebCache.set(key, data);
        return { ok: true, data };
      })();
    }

    if (msg.type === 'LOOKUP_CONTEXT') {
      return (async (): Promise<LookupContextResponse> => {
        const [dict, glossaries] = await Promise.all([loadDict(), ensureGlossaries()]);
        const resolved = await resolveContextualWord({
          dict,
          glossaries,
          word: msg.word,
          lemmaHint: msg.lemma,
          sentence: msg.sentence,
          charOffset: msg.charOffset,
          domain: msg.domain,
          hostname: msg.hostname,
          allowDerivationalFallback: true,
        });
        if (!resolved) return null;

        const { lemma, phonetic, tags, detectedPos, senses, lemmaPosSet } = resolved;
        const rawEntry = dict.entries[msg.word.toLowerCase()];
        const inflectionLabel = detectInflectionLabel(
          msg.word,
          lemma,
          rawEntry?.[1],
          detectedPos,
          lemmaPosSet,
          msg.sentence,
          msg.charOffset,
        );

        let rootWord: RootWordInfo | undefined;
        const rootKey = findDerivationalRoot(dict, lemma);
        if (rootKey && rootKey !== lemma && rootKey !== msg.word.toLowerCase()) {
          const rootEntry = dict.entries[rootKey];
          if (rootEntry) {
            const rootFirst = parseTranslationLines(rootEntry[1])[0];
            if (rootFirst) {
              rootWord = {
                word: rootKey,
                phonetic: rootEntry[0],
                posLabel: rootFirst.posLabel || (rootFirst.domainTag ? `[${rootFirst.domainTag}]` : ''),
                meaning: rootFirst.meaning,
              };
            }
          }
        }

        return {
          kind: 'word',
          word: msg.word,
          lemma,
          phonetic,
          detectedPos,
          detectedPosLabel: getPosDisplayLabel(detectedPos),
          inflectionLabel,
          domain: msg.domain,
          domainLabel: DOMAIN_LABELS[msg.domain],
          tags,
          senses,
          rootWord,
        };
      })();
    }

    if (msg.type === 'LOOKUP_PHRASE') {
      return (async (): Promise<LookupPhraseResponse> => {
        const [dict, phraseIndex, settings, glossaries] = await Promise.all([
          loadDict(),
          loadPhraseIndex(),
          ensureSettings(),
          ensureGlossaries(),
        ]);
        const phrase = phraseIndex.byKey.get(msg.key.toLowerCase());
        const customMatch = lookupGlossaryMatch(
          glossaries,
          msg.hostname,
          [msg.key, msg.matchedText],
          'other',
        );
        if (customMatch?.isProperNoun) return null;
        if (!phrase && !customMatch) return null;

        const knownWords = new Set(settings.knownWords.map((w) => w.toLowerCase()));
        const seenLemmas = new Set<string>();
        const innerWords: InnerWordItem[] = [];
        const rawWords = msg.matchedText.match(/[A-Za-z][A-Za-z'-]{1,28}/g) ?? [];

        for (const rawWord of rawWords) {
          const lower = rawWord.toLowerCase();
          const lemma = resolveLemma(dict, lower);
          const customInner = lookupGlossaryMatch(glossaries, msg.hostname, [lower, lemma ?? ''], 'other');
          if (customInner?.isProperNoun) continue;
          const keyId = lemma ?? lower;
          if (seenLemmas.has(keyId)) continue;
          if (knownWords.has(keyId) || knownWords.has(lower)) continue;
          if (!customInner && (!lemma || !matchesSelectedTags(dict, lemma, settings.selectedTags))) {
            continue;
          }
          seenLemmas.add(keyId);

          const resolved = await resolveContextualWord({
            dict,
            glossaries,
            word: rawWord,
            lemmaHint: keyId,
            sentence: msg.sentence,
            domain: msg.domain,
            hostname: msg.hostname,
          });
          const best = resolved?.bestSense;
          if (!resolved || !best) continue;

          innerWords.push({
            word: rawWord,
            lemma: resolved.lemma,
            phonetic: resolved.phonetic,
            posLabel:
              best.posLabel === '词表'
                ? '词表'
                : best.posLabel || (best.domainTag ? `[${best.domainTag}]` : ''),
            meaning: best.meaning,
          });
        }

        const customTranslations: PhraseTranslationItem[] = customMatch
          ? customMatch.senses.map((s) => ({
              meaning: s.meaning,
              exampleEn: '',
              exampleCn: '',
              glossaryName: customMatch.glossaryName,
            }))
          : [];
        const baseTranslations = phrase ? phrase.translations : [];

        return {
          kind: 'phrase',
          key: phrase?.key ?? msg.key.toLowerCase(),
          display: phrase?.display ?? customMatch?.entry.term ?? msg.matchedText,
          matchedText: msg.matchedText,
          tags: phrase?.tags ?? [],
          translations: [...customTranslations, ...baseTranslations],
          innerWords,
        };
      })();
    }

    if (msg.type === 'MARK_KNOWN') {
      return (async (): Promise<MarkKnownResponse> => {
        const settings = await ensureSettings();
        const clean = msg.lemma.trim().toLowerCase();
        if (!clean) return { ok: false };

        if (!settings.knownWords.includes(clean)) {
          const next = await updateSettings({
            knownWords: [...settings.knownWords, clean],
          });
          cachedSettings = next;
        }

        await broadcastToTabs({ type: 'WORD_MARKED_KNOWN', lemma: clean });
        return { ok: true };
      })();
    }

    if (msg.type === 'MARK_PHRASE_KNOWN') {
      return (async (): Promise<MarkKnownResponse> => {
        const settings = await ensureSettings();
        const clean = msg.key.trim().toLowerCase();
        if (!clean) return { ok: false };

        if (!settings.knownPhrases.includes(clean)) {
          const next = await updateSettings({
            knownPhrases: [...settings.knownPhrases, clean],
          });
          cachedSettings = next;
        }

        await broadcastToTabs({ type: 'PHRASE_MARKED_KNOWN', key: clean });
        return { ok: true };
      })();
    }

    if (msg.type === 'GET_DICT_COUNTS') {
      return (async (): Promise<DictCountsResponse> => {
        const dict = await loadDict();
        return dict.counts;
      })();
    }

    if (msg.type === 'SEARCH_DICTIONARY') {
      return (async (): Promise<SearchDictionaryResponse> => {
        const q = msg.query.trim();
        if (!q) return { items: [] };
        const [dict, phraseIndex, searchIndex, glossaries] = await Promise.all([
          loadDict(),
          loadPhraseIndex(),
          loadQuickSearchIndex(),
          ensureGlossaries(),
        ]);
        const items = searchAllSources({
          query: q,
          dict,
          phraseIndex,
          searchIndex,
          glossaries,
          hostname: msg.hostname,
          limit: msg.limit ?? 24,
        });
        return { items };
      })();
    }

    if (msg.type === 'ANALYZE_SENTENCE_POS') {
      return (async (): Promise<AnalyzeSentencePosResponse> => {
        const sentence = msg.sentence.trim().slice(0, 600);
        if (!sentence) return { sentence: '', tokens: [] };

        const [dict, glossaries] = await Promise.all([loadDict(), ensureGlossaries()]);
        const tokens: SentencePosToken[] = [];
        const wordRegex = /[A-Za-z]+(?:['’][A-Za-z]+)*/g;
        let lastIndex = 0;
        let match: RegExpExecArray | null;
        let idx = 0;

        while ((match = wordRegex.exec(sentence)) !== null) {
          const raw = match[0];
          const start = match.index;
          const end = start + raw.length;

          if (start > lastIndex) {
            tokens.push({
              id: `t-${idx++}`,
              kind: 'text',
              text: sentence.slice(lastIndex, start),
              start: lastIndex,
              end: start,
            });
          }

          const normalized = raw.replace(/’/g, "'");
          const lower = normalized.toLowerCase();
          const lookupWord =
            lower.endsWith("'s") && lower.length > 2 ? normalized.slice(0, -2) : normalized;
          const directLemma =
            resolveLemma(dict, normalized) ??
            resolveLemma(dict, lookupWord) ??
            findDerivationalRoot(dict, normalized) ??
            findDerivationalRoot(dict, lookupWord);
          const baseLemma =
            findMorphologicalBase(dict, normalized) ?? findMorphologicalBase(dict, lookupWord);
          const directEntry = directLemma ? dict.entries[directLemma] : undefined;
          const baseEntry = baseLemma ? dict.entries[baseLemma] : undefined;

          const allowedPos = new Set<string>();
          if (directEntry) {
            for (const item of parseTranslationLines(directEntry[1])) {
              if (item.pos !== 'other') allowedPos.add(item.pos);
            }
          }
          if (baseEntry) {
            for (const item of parseTranslationLines(baseEntry[1])) {
              if (item.pos !== 'other') allowedPos.add(item.pos);
            }
          }

          const lookupLemma = baseLemma ?? directLemma ?? lookupWord.toLowerCase();
          const glossaryCandidates = [normalized, lookupWord, baseLemma ?? '', directLemma ?? '', lower];
          const concretePos = Array.from(allowedPos).filter((p) => p !== 'other');
          const needsNlpForCustom = glossaryHasMultiPosMatch(
            glossaries,
            msg.hostname,
            glossaryCandidates,
          );

          let detectedPos: string;
          if (concretePos.length === 1 && !needsNlpForCustom && concretePos[0]) {
            detectedPos = concretePos[0];
          } else {
            detectedPos = await detectContextPos(
              sentence,
              normalized,
              lookupLemma,
              allowedPos.size > 0 ? allowedPos : undefined,
              start,
            );
          }

          const customMatch = lookupGlossaryMatch(
            glossaries,
            msg.hostname,
            glossaryCandidates,
            detectedPos,
          );
          const hasDict =
            !customMatch?.isProperNoun && Boolean(directEntry || baseEntry || customMatch);
          const isCommon =
            COMMON_FUNCTION_WORDS.has(lower) ||
            detectedPos === 'art' ||
            detectedPos === 'prep' ||
            detectedPos === 'conj' ||
            detectedPos === 'pron';

          tokens.push({
            id: `w-${idx++}`,
            kind: 'word',
            text: raw,
            start,
            end,
            pos: detectedPos,
            posLabel: getPosDisplayLabel(detectedPos),
            posShort: POS_SHORT_MAP[detectedPos] ?? '',
            lemma: lookupLemma,
            isCommon,
            hasDict,
          });

          lastIndex = end;
        }

        if (lastIndex < sentence.length) {
          tokens.push({
            id: `t-${idx++}`,
            kind: 'text',
            text: sentence.slice(lastIndex),
            start: lastIndex,
            end: sentence.length,
          });
        }

        return { sentence, tokens };
      })();
    }

    if (msg.type === 'PEEK_REMOTE_GLOSSARY_META') {
      return (async (): Promise<PeekRemoteGlossaryMetaResponse> => {
        const url = msg.url.trim();
        if (!/^https?:\/\//i.test(url)) {
          return { ok: false };
        }
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 8000);
        try {
          const res = await fetch(url, {
            cache: 'no-cache',
            headers: { Range: 'bytes=0-4095' },
            signal: controller.signal,
          });
          if (!res.ok) {
            return { ok: false };
          }
          let prefix = '';
          const maxBytes = 4096;
          if (res.body) {
            const reader = res.body.getReader();
            const decoder = new TextDecoder('utf-8');
            let total = 0;
            try {
              while (total < maxBytes) {
                const { done, value } = await reader.read();
                if (done || !value) break;
                const remaining = maxBytes - total;
                const chunk = value.byteLength > remaining ? value.subarray(0, remaining) : value;
                total += chunk.byteLength;
                prefix += decoder.decode(chunk, { stream: true });
                if (/"entries"\s*:/.test(prefix)) {
                  break;
                }
              }
              prefix += decoder.decode();
            } finally {
              void reader.cancel().catch(() => {});
              controller.abort();
            }
          } else {
            prefix = (await res.text()).slice(0, maxBytes);
          }

          const meta = parseGlossaryMetaFromPrefix(prefix);
          return {
            ok: true,
            name: meta.name,
            scope: meta.scope,
            domains: meta.domains,
          };
        } catch {
          return { ok: false };
        } finally {
          clearTimeout(timer);
        }
      })();
    }

    if (msg.type === 'FETCH_REMOTE_GLOSSARY') {
      return (async (): Promise<FetchRemoteGlossaryResponse> => {
        const url = msg.url.trim();
        if (!/^https?:\/\//i.test(url)) {
          return { ok: false, error: '请输入以 http:// 或 https:// 开头的地址' };
        }
        try {
          const res = await fetch(url, { cache: 'no-cache' });
          if (!res.ok) {
            return { ok: false, error: `拉取失败，状态码 ${res.status}` };
          }
          const rawText = await res.text();
          const parsed = parseGlossaryPayload(rawText);
          if (parsed.entries.length === 0) {
            return { ok: false, error: '未解析到有效词条，请检查 JSON 或 CSV 格式' };
          }
          const current = await ensureGlossaries();
          const now = Date.now();
          let updatedGlossary: CustomGlossary | undefined;
          const next = current.map((g) => {
            if (g.id !== msg.id) return g;
            const shouldUseRemoteName =
              Boolean(parsed.name) && (!g.name.trim() || g.name === '远程订阅词表');
            const shouldUseRemoteDomains =
              Boolean(parsed.domains && parsed.domains.length > 0) && g.domains.length === 0;
            const nextScope: GlossaryScope = shouldUseRemoteDomains
              ? (parsed.scope ?? 'domains')
              : g.scope;
            const nextDomains = shouldUseRemoteDomains ? (parsed.domains ?? []) : g.domains;
            updatedGlossary = {
              ...g,
              name: shouldUseRemoteName ? parsed.name! : g.name,
              scope: nextScope,
              domains: nextDomains,
              url,
              entries: parsed.entries,
              lastSyncedAt: now,
              lastError: undefined,
            };
            return updatedGlossary;
          });
          if (updatedGlossary) {
            cachedGlossaries = await saveGlossaries(next);
          }
          return {
            ok: true,
            glossary: updatedGlossary,
            entryCount: parsed.entries.length,
          };
        } catch (err) {
          const message = err instanceof Error ? err.message : '网络请求失败';
          const current = await ensureGlossaries();
          const next = current.map((g) =>
            g.id === msg.id ? { ...g, lastError: message } : g,
          );
          cachedGlossaries = await saveGlossaries(next);
          return { ok: false, error: message };
        }
      })();
    }

    if (msg.type === 'FETCH_LLM_MODELS') {
      return (async (): Promise<FetchLlmModelsResponse> => {
        return fetchOpenAIModels(msg.baseUrl, msg.apiKey);
      })();
    }

    if (msg.type === 'TEST_LLM_CONNECTION') {
      return (async (): Promise<TestLlmConnectionResponse> => {
        return testOpenAIConnection({
          baseUrl: msg.baseUrl,
          apiKey: msg.apiKey,
          model: msg.model,
        });
      })();
    }

    if (msg.type === 'LLM_CANCEL_JOB') {
      const senderTabId = sender.tab?.id;
      if (msg.jobId) {
        const entry = activeLlmJobs.get(msg.jobId);
        if (entry) {
          entry.controller.abort();
          activeLlmJobs.delete(msg.jobId);
        }
      } else if (typeof senderTabId === 'number') {
        for (const [jobId, entry] of activeLlmJobs.entries()) {
          if (entry.tabId === senderTabId) {
            entry.controller.abort();
            activeLlmJobs.delete(jobId);
          }
        }
      }
      return Promise.resolve({ ok: true });
    }

    if (msg.type === 'LLM_CACHE_LOOKUP') {
      return (async (): Promise<LlmCacheLookupResponse> => {
        const hits = await lookupLlmCacheBatch(msg.hostname, msg.model, msg.items);
        return { hits };
      })();
    }

    if (msg.type === 'LLM_CACHE_GET_STATS') {
      return (async (): Promise<LlmCacheStatsResponse> => {
        return getLlmCacheStats();
      })();
    }

    if (msg.type === 'LLM_CACHE_CLEAR') {
      return (async (): Promise<{ ok: boolean }> => {
        await clearLlmCache();
        return { ok: true };
      })();
    }

    if (msg.type === 'OPEN_OPTIONS_PAGE') {
      return (async (): Promise<{ ok: boolean }> => {
        const base = browser.runtime.getURL('/options.html');
        const url = msg.hash ? `${base}#${msg.hash}` : base;
        await browser.tabs.create({ url });
        return { ok: true };
      })();
    }

    if (msg.type === 'LLM_TRANSLATE_BATCH') {
      return (async (): Promise<LlmTranslateBatchResponse> => {
        const settings = await ensureSettings();
        const senderTabId = sender.tab?.id;
        const prev = activeLlmJobs.get(msg.jobId);
        if (prev) {
          prev.controller.abort();
        }
        const controller = new AbortController();
        activeLlmJobs.set(msg.jobId, { tabId: senderTabId, controller });
        const textById = new Map<string, string>();
        for (const s of msg.sentences) {
          textById.set(s.id, s.text);
        }

        try {
          return await runLlmBatchAgent({
            config: settings.llm,
            pageContext: msg.pageContext,
            sentences: msg.sentences,
            contextMap: msg.contextMap,
            recentTranslations: msg.recentTranslations,
            signal: controller.signal,
            onTranslations: (items) => {
              const cacheItems: Array<{ text: string; translation: string }> = [];
              for (const item of items) {
                const text = textById.get(item.id);
                if (text) {
                  cacheItems.push({ text, translation: item.translation });
                }
              }
              if (cacheItems.length > 0) {
                void saveLlmCacheBatch(
                  msg.pageContext.hostname,
                  settings.llm.model,
                  cacheItems,
                );
              }
              if (typeof senderTabId === 'number' && !controller.signal.aborted) {
                void browser.tabs
                  .sendMessage(senderTabId, {
                    type: 'LLM_TRANSLATIONS_CHUNK',
                    jobId: msg.jobId,
                    items,
                  })
                  .catch(() => {});
              }
            },
          });
        } finally {
          const cur = activeLlmJobs.get(msg.jobId);
          if (cur?.controller === controller) {
            activeLlmJobs.delete(msg.jobId);
          }
        }
      })();
    }

    if (msg.type === 'UPSERT_GLOSSARY_ENTRY') {
      return (async (): Promise<UpsertGlossaryEntryResponse> => {
        const current = await ensureGlossaries();
        const next = upsertLocalGlossaryEntry(current, {
          term: msg.term,
          pos: msg.pos,
          meaning: msg.meaning,
          scope: msg.scope,
          hostname: msg.hostname,
        });
        cachedGlossaries = await saveGlossaries(next);
        return { ok: true };
      })();
    }

    return undefined;
  });

  const yamlScalar = (value: string): string => {
    if (
      !value ||
      /^\s|\s$/.test(value) ||
      /[\r\n\t]/.test(value) ||
      /:\s|:$|\s#|^#/.test(value) ||
      /^[-?:,[\]{}&*!|>'"%@`]/.test(value)
    ) {
      return JSON.stringify(value);
    }
    return value;
  };

  browser.runtime.onConnect.addListener((port) => {
    if (port.name !== 'pt-bigbang-translate') return;

    let controller: AbortController | null = null;
    let disconnected = false;

    const safePost = (msg: Record<string, unknown>) => {
      if (disconnected) return;
      try {
        port.postMessage(msg);
      } catch {
      }
    };

    port.onDisconnect.addListener(() => {
      disconnected = true;
      if (controller) {
        controller.abort();
        controller = null;
      }
    });

    port.onMessage.addListener((raw: unknown) => {
      const msg = raw as
        | {
            type?: string;
            payload?: {
              text: string;
              fullSentence?: string;
              isCompleteSentence: boolean;
              cacheText?: string;
              prevSentences: string[];
              nextSentences: string[];
              hostname: string;
              title: string;
              domainLabel: string;
              forceRetranslate?: boolean;
            };
          }
        | undefined;
      if (!msg || msg.type !== 'START' || !msg.payload) return;

      if (controller) {
        controller.abort();
      }
      const currentController = new AbortController();
      controller = currentController;
      const payload = msg.payload;

      void (async () => {
        const settings = await ensureSettings();
        const llm = settings.llm;
        if (!llm.baseUrl.trim() || !llm.model.trim()) {
          safePost({ type: 'NOT_CONFIGURED' });
          return;
        }

        if (!payload.forceRetranslate && payload.isCompleteSentence && payload.cacheText) {
          const hits = await lookupLlmCacheBatch(payload.hostname, llm.model, [
            { id: 'sel', text: payload.cacheText },
          ]);
          if (currentController.signal.aborted || disconnected) return;
          const cached = hits.sel;
          if (cached) {
            safePost({ type: 'CACHE_HIT', text: cached });
            return;
          }
        }

        const lines: string[] = [
          'page:',
          `  title: ${yamlScalar(payload.title)}`,
          `  hostname: ${yamlScalar(payload.hostname)}`,
          `  topic: ${yamlScalar(payload.domainLabel)}`,
        ];

        if (payload.prevSentences.length > 0) {
          lines.push('contextBefore:');
          for (const s of payload.prevSentences.slice(-3)) {
            lines.push(`  - ${yamlScalar(s)}`);
          }
        }

        if (!payload.isCompleteSentence && payload.fullSentence) {
          lines.push(`enclosingSentence: ${yamlScalar(payload.fullSentence)}`);
        }

        lines.push(`target: ${yamlScalar(payload.text)}`);

        if (payload.nextSentences.length > 0) {
          lines.push('contextAfter:');
          for (const s of payload.nextSentences.slice(0, 3)) {
            lines.push(`  - ${yamlScalar(s)}`);
          }
        }

        lines.push(
          payload.isCompleteSentence
            ? 'instruction: 结合以上上下文，仅输出 target 的简体中文译文，不要附加解释、前缀或引号。'
            : 'instruction: target 是上下文中的一部分，请结合 enclosingSentence 与前后文语境，仅输出 target 本身对应的简体中文译文，不要补翻未选中的部分，也不要附加解释、前缀或引号。',
        );

        const messages: OpenAIChatMessage[] = [];
        const sysPrompt = llm.systemPrompt.trim();
        if (sysPrompt) {
          messages.push({ role: 'system', content: sysPrompt });
        }
        messages.push({ role: 'user', content: lines.join('\n') });

        const res = await streamOpenAIChat({
          config: llm,
          messages,
          signal: currentController.signal,
          onDelta: (chunk) => {
            if (!currentController.signal.aborted && !disconnected) {
              safePost({ type: 'DELTA', chunk });
            }
          },
        });

        if (currentController.signal.aborted || disconnected) return;

        if (!res.ok) {
          safePost({ type: 'ERROR', error: res.error || '翻译失败' });
          return;
        }

        const cleanTranslation = res.text.trim();
        if (payload.isCompleteSentence && payload.cacheText && cleanTranslation) {
          await saveLlmCacheBatch(payload.hostname, llm.model, [
            { text: payload.cacheText, translation: cleanTranslation },
          ]);
        }
        safePost({ type: 'DONE', text: cleanTranslation });
      })();
    });
  });
});
