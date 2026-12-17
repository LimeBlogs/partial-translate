import type { DomainId, ExamTag, LookupResult, PageStatus } from './types';

export type RuntimeRequest =
  | { type: 'MATCH_WORDS'; words: string[] }
  | {
      type: 'LOOKUP_CONTEXT';
      word: string;
      lemma: string;
      sentence: string;
      domain: DomainId;
    }
  | { type: 'MARK_KNOWN'; lemma: string }
  | { type: 'GET_DICT_COUNTS' };

export type TabRequest =
  | { type: 'GET_PAGE_STATUS' }
  | { type: 'WORD_MARKED_KNOWN'; lemma: string }
  | { type: 'SETTINGS_UPDATED' };

export interface MatchWordsResponse {
  matches: Record<string, string>;
}

export type LookupContextResponse = LookupResult | null;

export interface MarkKnownResponse {
  ok: boolean;
}

export type DictCountsResponse = Record<ExamTag, number>;

export type PageStatusResponse = PageStatus;

