import type {
  BingWebResult,
  DomainId,
  ExamTag,
  ExplodeResult,
  LookupResult,
  PageStatus,
  PhraseLookupResult,
  RubyGloss,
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
  | { type: 'ANALYZE_TEXTS'; texts: string[] }
  | { type: 'EXPLODE_SELECTION'; text: string }
  | { type: 'LOOKUP_RUBY_BATCH'; domain: DomainId; items: RubyBatchItem[] }
  | { type: 'LOOKUP_BING_WEB'; word: string }
  | {
      type: 'LOOKUP_CONTEXT';
      word: string;
      lemma: string;
      sentence: string;
      charOffset?: number;
      domain: DomainId;
    }
  | {
      type: 'LOOKUP_PHRASE';
      key: string;
      matchedText: string;
      sentence: string;
      domain: DomainId;
    }
  | { type: 'MARK_KNOWN'; lemma: string }
  | { type: 'MARK_PHRASE_KNOWN'; key: string }
  | { type: 'GET_DICT_COUNTS' };

export type TabRequest =
  | { type: 'GET_PAGE_STATUS' }
  | { type: 'WORD_MARKED_KNOWN'; lemma: string }
  | { type: 'PHRASE_MARKED_KNOWN'; key: string }
  | { type: 'SETTINGS_UPDATED' };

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
