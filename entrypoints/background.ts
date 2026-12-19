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
  loadGlossaries,
  lookupGlossaryMatch,
  parseGlossaryText,
  saveGlossaries,
  upsertLocalGlossaryEntry,
} from '../lib/glossary';
import type {
  AnalyzeTextsResponse,
  DictCountsResponse,
  ExplodeSelectionResponse,
  FetchRemoteGlossaryResponse,
  LookupBingWebResponse,
  LookupContextResponse,
  LookupPhraseResponse,
  LookupRubyBatchResponse,
  MarkKnownResponse,
  RuntimeRequest,
  UpsertGlossaryEntryResponse,
} from '../lib/messages';
import { detectPosInSentence, detectPosWithPerceptron, releaseWinkNlp } from '../lib/nlp';
import type { PerceptronModelData } from '../lib/perceptron';
import {
  analyzeTextSpans,
  buildPhraseIndex,
  explodeTextToChips,
  type PhraseIndex,
} from '../lib/phrases';
import { getSettings, onSettingsChanged, updateSettings } from '../lib/storage';
import {
  DOMAIN_LABELS,
  type BingWebResult,
  type CustomGlossary,
  type DictData,
  type InnerWordItem,
  type PhraseData,
  type PhraseTranslationItem,
  type RootWordInfo,
  type SenseItem,
  type UserSettings,
} from '../lib/types';

let dictPromise: Promise<DictData> | null = null;
let phraseIndexPromise: Promise<PhraseIndex> | null = null;
let perceptronModelPromise: Promise<PerceptronModelData> | null = null;
let cachedSettings: UserSettings | null = null;
let cachedGlossaries: CustomGlossary[] | null = null;
const bingWebCache = new Map<string, BingWebResult>();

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

  browser.runtime.onMessage.addListener((rawMessage: unknown) => {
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

        const spans = msg.texts.map((text) =>
          analyzeTextSpans(text, dict, phraseIndex, {
            phraseEnabled: settings.phraseEnabled,
            selectedTags: settings.selectedTags,
            knownWords,
            knownPhrases,
            customWords: customTerms.words,
            customPhrases: customTerms.phrases,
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

          const directLemma = resolveLemma(dict, item.key) ?? resolveLemma(dict, item.text);
          const directEntry = directLemma ? dict.entries[directLemma] : undefined;
          const baseLemma = findMorphologicalBase(dict, item.text);
          const baseEntry = baseLemma ? dict.entries[baseLemma] : undefined;

          const directPosSet = directEntry
            ? new Set(parseTranslationLines(directEntry[1]).map((s) => s.pos))
            : new Set<string>();
          const combinedPosSet = new Set(directPosSet);
          const basePosSet = baseEntry
            ? new Set(parseTranslationLines(baseEntry[1]).map((s) => s.pos))
            : null;
          if (basePosSet) {
            for (const p of basePosSet) combinedPosSet.add(p);
          }

          const detectedPos = await detectContextPos(
            item.sentence,
            item.text,
            baseLemma ?? directLemma ?? item.key,
            combinedPosSet.size > 0 ? combinedPosSet : undefined,
            item.charOffset,
          );

          const customWord = lookupGlossaryMatch(
            glossaries,
            msg.hostname,
            [item.text, baseLemma ?? '', directLemma ?? '', item.key],
            detectedPos,
          );
          if (customWord && customWord.senses[0]) {
            const topCustom = customWord.senses[0];
            results[item.id] = {
              pos: topCustom.posLabel === '词表' ? '' : topCustom.posLabel,
              gloss: extractShortGloss(topCustom.meaning, 7),
            };
            continue;
          }

          if (!directEntry) continue;

          const preferBase =
            Boolean(baseLemma && baseEntry && basePosSet) &&
            (isInflectedStubTranslation(directEntry[1]) ||
              (detectedPos !== 'other' &&
                !directPosSet.has(detectedPos) &&
                Boolean(basePosSet?.has(detectedPos))));

          const entry = preferBase && baseEntry ? baseEntry : directEntry;
          const senses = rankSenses(entry[1], detectedPos, msg.domain);
          const best = senses[0];
          if (!best) continue;

          results[item.id] = {
            pos: best.posLabel || (best.domainTag ? `[${best.domainTag}]` : ''),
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
        const directLemma =
          resolveLemma(dict, msg.lemma) ??
          resolveLemma(dict, msg.word) ??
          findDerivationalRoot(dict, msg.word);
        const directEntry = directLemma ? dict.entries[directLemma] : undefined;

        const baseLemma = findMorphologicalBase(dict, msg.word);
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

        const detectedPos = await detectContextPos(
          msg.sentence,
          msg.word,
          baseLemma ?? directLemma ?? msg.lemma,
          combinedPosSet.size > 0 ? combinedPosSet : undefined,
          msg.charOffset,
        );

        const customMatch = lookupGlossaryMatch(
          glossaries,
          msg.hostname,
          [msg.word, baseLemma ?? '', directLemma ?? '', msg.lemma],
          detectedPos,
        );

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
            : (directLemma ?? customMatch?.entry.term.toLowerCase() ?? msg.word.toLowerCase());
        const entry = preferBase && baseEntry ? baseEntry : directEntry;

        const phonetic = entry ? entry[0] : '';
        const translation = entry ? entry[1] : '';
        const tagStr = entry ? entry[2] : '';
        const dictSenses: SenseItem[] = translation
          ? rankSenses(translation, detectedPos, msg.domain)
          : [];
        let senses: SenseItem[] = dictSenses;
        if (customMatch && customMatch.senses.length > 0) {
          const demoted = dictSenses.map((s) => ({ ...s, isBest: false }));
          senses = [...customMatch.senses, ...demoted];
        }

        const tags = tagStr ? tagStr.split(' ').filter(Boolean) : [];
        const rawEntry = dict.entries[msg.word.toLowerCase()];
        const lemmaPosSet = preferBase && basePosSet ? basePosSet : directPosSet;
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
        if (!phrase && !customMatch) return null;

        const knownWords = new Set(settings.knownWords.map((w) => w.toLowerCase()));
        const seenLemmas = new Set<string>();
        const innerWords: InnerWordItem[] = [];
        const rawWords = msg.matchedText.match(/[A-Za-z][A-Za-z'-]{1,28}/g) ?? [];

        for (const rawWord of rawWords) {
          const lower = rawWord.toLowerCase();
          const lemma = resolveLemma(dict, lower);
          if (!lemma || seenLemmas.has(lemma)) continue;
          if (knownWords.has(lemma) || knownWords.has(lower)) continue;
          if (!matchesSelectedTags(dict, lemma, settings.selectedTags)) continue;

          const directEntry = dict.entries[lemma];
          if (!directEntry) continue;
          seenLemmas.add(lemma);

          const baseLemma = findMorphologicalBase(dict, rawWord);
          const baseEntry = baseLemma ? dict.entries[baseLemma] : undefined;
          const directPosSet = new Set(parseTranslationLines(directEntry[1]).map((item) => item.pos));
          const basePosSet = baseEntry
            ? new Set(parseTranslationLines(baseEntry[1]).map((item) => item.pos))
            : null;
          const combinedPosSet = new Set(directPosSet);
          if (basePosSet) {
            for (const p of basePosSet) combinedPosSet.add(p);
          }

          const detectedPos = await detectContextPos(
            msg.sentence,
            rawWord,
            baseLemma ?? lemma,
            combinedPosSet,
          );

          const preferBase =
            Boolean(baseLemma && baseEntry && basePosSet) &&
            (isInflectedStubTranslation(directEntry[1]) ||
              (detectedPos !== 'other' &&
                !directPosSet.has(detectedPos) &&
                Boolean(basePosSet?.has(detectedPos))));

          const resolvedEntry = preferBase && baseEntry ? baseEntry : directEntry;
          const resolvedLemma = preferBase && baseLemma ? baseLemma : lemma;
          const [phonetic, translation] = resolvedEntry;
          const senses = rankSenses(translation, detectedPos, msg.domain);
          const best = senses[0];
          if (!best) continue;

          innerWords.push({
            word: rawWord,
            lemma: resolvedLemma,
            phonetic,
            posLabel: best.posLabel || (best.domainTag ? `[${best.domainTag}]` : ''),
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
          const entries = parseGlossaryText(rawText);
          if (entries.length === 0) {
            return { ok: false, error: '未解析到有效词条，请检查 JSON 或 CSV 格式' };
          }
          const current = await ensureGlossaries();
          const now = Date.now();
          let updatedGlossary: CustomGlossary | undefined;
          const next = current.map((g) => {
            if (g.id !== msg.id) return g;
            updatedGlossary = {
              ...g,
              url,
              entries,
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
            entryCount: entries.length,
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
});
