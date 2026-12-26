import type {
  BingWebResult,
  CustomGlossary,
  DomainId,
  ExamTag,
  ExplodeResult,
  GlossaryScope,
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
  | { type: 'SETTINGS_UPDATED' };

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

export type PageStatusResponse = PageStatus;
