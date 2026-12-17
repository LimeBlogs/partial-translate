import { getPosDisplayLabel, matchesSelectedTags, rankSenses, resolveLemma } from '../lib/ecdict';
import type {
  DictCountsResponse,
  LookupContextResponse,
  MarkKnownResponse,
  MatchWordsResponse,
  RuntimeRequest,
} from '../lib/messages';
import { detectPosInSentence } from '../lib/nlp';
import { getSettings, onSettingsChanged, updateSettings } from '../lib/storage';
import { DOMAIN_LABELS, type DictData, type UserSettings } from '../lib/types';

let dictPromise: Promise<DictData> | null = null;
let cachedSettings: UserSettings | null = null;

function loadDict(): Promise<DictData> {
  if (!dictPromise) {
    dictPromise = fetch(browser.runtime.getURL('/ecdict.json'))
      .then((res) => res.json() as Promise<DictData>);
  }
  return dictPromise;
}

async function ensureSettings(): Promise<UserSettings> {
  if (!cachedSettings) {
    cachedSettings = await getSettings();
  }
  return cachedSettings;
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
    cachedSettings = next;
  });

  browser.runtime.onMessage.addListener((rawMessage: unknown) => {
    const msg = rawMessage as RuntimeRequest | undefined;
    if (!msg || typeof msg !== 'object' || !('type' in msg)) {
      return undefined;
    }

    if (msg.type === 'MATCH_WORDS') {
      return (async (): Promise<MatchWordsResponse> => {
        const [dict, settings] = await Promise.all([loadDict(), ensureSettings()]);
        const knownSet = new Set(settings.knownWords.map((w) => w.toLowerCase()));
        const matches: Record<string, string> = {};

        for (const raw of msg.words) {
          const lower = raw.toLowerCase();
          const lemma = resolveLemma(dict, lower);
          if (!lemma) continue;
          if (knownSet.has(lemma) || knownSet.has(lower)) continue;
          if (!matchesSelectedTags(dict, lemma, settings.selectedTags)) continue;
          matches[lower] = lemma;
        }

        return { matches };
      })();
    }

    if (msg.type === 'LOOKUP_CONTEXT') {
      return (async (): Promise<LookupContextResponse> => {
        const dict = await loadDict();
        const lemma = resolveLemma(dict, msg.lemma) ?? resolveLemma(dict, msg.word);
        if (!lemma) return null;

        const entry = dict.entries[lemma];
        if (!entry) return null;

        const [phonetic, translation, tagStr] = entry;
        const detectedPos = detectPosInSentence(msg.sentence, msg.word, lemma);
        const senses = rankSenses(translation, detectedPos, msg.domain);
        const tags = tagStr ? tagStr.split(' ').filter(Boolean) : [];

        return {
          word: msg.word,
          lemma,
          phonetic,
          detectedPos,
          detectedPosLabel: getPosDisplayLabel(detectedPos),
          domain: msg.domain,
          domainLabel: DOMAIN_LABELS[msg.domain],
          tags,
          senses,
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

    if (msg.type === 'GET_DICT_COUNTS') {
      return (async (): Promise<DictCountsResponse> => {
        const dict = await loadDict();
        return dict.counts;
      })();
    }

    return undefined;
  });
});
