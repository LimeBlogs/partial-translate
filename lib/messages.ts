import type {
  BingWebResult,
  CustomGlossary,
  DomainId,
  ExamTag,
  ExplodeResult,
  GlossaryScope,
  LlmContextWindow,
  LlmModelInfo,
  LlmPageContext,
  LlmPageStatus,
  LlmRecentTranslation,
  LlmSentencePayload,
  LookupResult,
  PageStatus,
  PhraseLookupResult,
  QuickSearchItem,
  RubyGloss,
  SentencePosResult,
  TextMarkSpan,
  WordLookupResult,
} from './types';

export interface RubyBatchItem {
  id: string;
  kind: 'word' | 'phrase';
  text: string;
  key: string;
  sentence: string;
  charOffset?: number;
}

export type RuntimeRequest =
  | {
      type: 'ANALYZE_TEXTS';
      texts: string[];
      contexts?: Array<{ before: string; after: string }>;
      hostname?: string;
    }
  | { type: 'EXPLODE_SELECTION'; text: string; hostname?: string }
  | { type: 'LOOKUP_RUBY_BATCH'; domain: DomainId; hostname?: string; items: RubyBatchItem[] }
  | { type: 'LOOKUP_BING_WEB'; word: string }
  | {
      type: 'LOOKUP_CONTEXT';
      word: string;
      lemma: string;
      sentence: string;
      charOffset?: number;
      domain: DomainId;
      hostname?: string;
    }
  | {
      type: 'LOOKUP_PHRASE';
      key: string;
      matchedText: string;
      sentence: string;
      domain: DomainId;
      hostname?: string;
    }
  | { type: 'MARK_KNOWN'; lemma: string }
  | { type: 'MARK_PHRASE_KNOWN'; key: string }
  | { type: 'GET_DICT_COUNTS' }
  | { type: 'SEARCH_DICTIONARY'; query: string; hostname?: string; limit?: number }
  | { type: 'ANALYZE_SENTENCE_POS'; sentence: string; hostname?: string }
  | { type: 'PEEK_REMOTE_GLOSSARY_META'; url: string }
  | { type: 'FETCH_REMOTE_GLOSSARY'; id: string; url: string }
  | { type: 'FETCH_LLM_MODELS'; baseUrl: string; apiKey: string }
  | { type: 'TEST_LLM_CONNECTION'; baseUrl: string; apiKey: string; model: string }
  | {
      type: 'LLM_TRANSLATE_BATCH';
      jobId: string;
      pageContext: LlmPageContext;
      sentences: LlmSentencePayload[];
      contextMap: Record<string, LlmContextWindow>;
      recentTranslations?: LlmRecentTranslation[];
    }
  | { type: 'LLM_CANCEL_JOB'; jobId?: string }
  | {
      type: 'LLM_CACHE_LOOKUP';
      hostname: string;
      model: string;
      items: Array<{ id: string; text: string }>;
    }
  | { type: 'LLM_CACHE_GET_STATS' }
  | { type: 'LLM_CACHE_CLEAR' }
  | { type: 'OPEN_OPTIONS_PAGE'; hash?: string }
  | {
      type: 'UPSERT_GLOSSARY_ENTRY';
      term: string;
      pos?: string;
      meaning: string;
      scope: GlossaryScope;
      hostname?: string;
    };

export type TabRequest =
  | { type: 'GET_PAGE_STATUS' }
  | { type: 'WORD_MARKED_KNOWN'; lemma: string }
  | { type: 'PHRASE_MARKED_KNOWN'; key: string }
  | { type: 'SETTINGS_UPDATED' }
  | {
      type: 'LLM_TRANSLATIONS_CHUNK';
      jobId: string;
      items: Array<{ id: string; translation: string }>;
    }
  | { type: 'LLM_START_PAGE' }
  | { type: 'LLM_RETRANSLATE_PAGE' }
  | { type: 'LLM_PAUSE_PAGE' }
  | { type: 'LLM_TOGGLE_VISIBILITY' }
  | { type: 'LLM_RESTORE_PAGE' }
  | { type: 'LLM_GET_STATUS' };

export interface FetchRemoteGlossaryResponse {
  ok: boolean;
  glossary?: CustomGlossary;
  entryCount?: number;
  error?: string;
}

export interface PeekRemoteGlossaryMetaResponse {
  ok: boolean;
  name?: string;
  scope?: GlossaryScope;
  domains?: string[];
}

export interface FetchLlmModelsResponse {
  ok: boolean;
  models: LlmModelInfo[];
  error?: string;
}

export interface TestLlmConnectionResponse {
  ok: boolean;
  latencyMs?: number;
  error?: string;
}

export interface LlmTranslateBatchResponse {
  ok: boolean;
  translated: Array<{ id: string; translation: string }>;
  remainingIds: string[];
  turns: number;
  cancelled?: boolean;
  error?: string;
}

export interface LlmCacheLookupResponse {
  hits: Record<string, string>;
}

export interface LlmCacheStatsResponse {
  count: number;
  max: number;
}

export interface UpsertGlossaryEntryResponse {
  ok: boolean;
}

export interface SearchDictionaryResponse {
  items: QuickSearchItem[];
}

export type AnalyzeSentencePosResponse = SentencePosResult;

export interface AnalyzeTextsResponse {
  spans: TextMarkSpan[][];
}

export type ExplodeSelectionResponse = ExplodeResult;

export interface LookupRubyBatchResponse {
  results: Record<string, RubyGloss>;
}

export interface LookupBingWebResponse {
  ok: boolean;
  data: BingWebResult | null;
}

export type LookupContextResponse = WordLookupResult | null;

export type LookupPhraseResponse = PhraseLookupResult | null;

export type AnyLookupResponse = LookupResult | null;

export interface MarkKnownResponse {
  ok: boolean;
}

export type DictCountsResponse = Record<ExamTag, number>;

export type PageStatusResponse = PageStatus & { llmStatus?: LlmPageStatus };

export type LlmPageStatusResponse = LlmPageStatus;
