export type ExamTag =
  | 'zk'
  | 'gk'
  | 'cet4'
  | 'cet6'
  | 'ky'
  | 'toefl'
  | 'ielts'
  | 'gre'
  | 'collins'
  | 'adv';

export type DomainId =
  | 'tech'
  | 'finance'
  | 'medicine'
  | 'law'
  | 'science'
  | 'general';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type ColorSource = 'seed' | 'page';

export type PosEngine = 'perceptron' | 'wink';

export type CardAnimationStyle = 'fade' | 'spring' | 'reveal' | 'none';

export type CardTriggerMode = 'hover' | 'alt-hover' | 'ctrl-hover' | 'click';

export type RubyRenderMode = 'light' | 'shadow';

export type QuickSearchShortcut = 'ctrl-space' | 'alt-space' | 'ctrl-shift-k' | 'alt-q';

export interface LlmConfig {
  baseUrl: string;
  apiKey: string;
  model: string;
  systemPrompt: string;
  batchSize: number;
  maxTurns: number;
  temperature: number;
  maxTokens: number;
  contextCount: number;
}

export interface LlmModelInfo {
  id: string;
  ownedBy?: string;
}

export interface LlmSentencePayload {
  id: string;
  paragraphId: string;
  text: string;
  order: number;
}

export interface LlmPageContext {
  title: string;
  hostname: string;
  domain: DomainId;
  domainLabel: string;
  totalSentences: number;
  totalParagraphs: number;
}

export interface LlmContextWindow {
  paragraphId: string;
  sentences: LlmSentencePayload[];
  prevParagraph?: { id: string; text: string };
  nextParagraph?: { id: string; text: string };
}

export interface LlmRecentTranslation {
  id: string;
  text: string;
  translation: string;
}

export type LlmRunStatus = 'idle' | 'running' | 'paused' | 'done' | 'error';

export interface LlmPageStatus {
  status: LlmRunStatus;
  total: number;
  done: number;
  failed?: number;
  hidden: boolean;
  error?: string;
}

export interface UserSettings {
  enabled: boolean;
  phraseEnabled: boolean;
  selectionEnabled: boolean;
  rubyMode: boolean;
  rubyRenderMode: RubyRenderMode;
  focusMode: boolean;
  bingWebEnabled: boolean;
  bigBangBroadMode: boolean;
  posEngine: PosEngine;
  cardAnimation: CardAnimationStyle;
  cardTrigger: CardTriggerMode;
  strictHoverOnly: boolean;
  quickSearchEnabled: boolean;
  quickSearchShortcut: QuickSearchShortcut;
  selectedTags: ExamTag[];
  blacklist: string[];
  knownWords: string[];
  knownPhrases: string[];
  themeMode: ThemeMode;
  colorSource: ColorSource;
  seedColor: string;
  underlineOpacity: number;
  hoverDelayMs: number;
  llm: LlmConfig;
}

export type DictTuple = [string, string, string, number];

export interface DictData {
  entries: Record<string, DictTuple>;
  inflections: Record<string, string>;
  counts: Record<ExamTag, number>;
}

export type PhraseTranslationTuple = [string, string, string];

export type PhraseEntryTuple = [
  string,
  string,
  string,
  string,
  PhraseTranslationTuple[],
];

export interface PhraseData {
  entries: PhraseEntryTuple[];
}

export interface TextMarkSpan {
  kind: 'word' | 'phrase';
  start: number;
  end: number;
  id: string;
}

export interface SenseItem {
  pos: string;
  posLabel: string;
  domainTag: string | null;
  meaning: string;
  score: number;
  isBest: boolean;
  glossaryName?: string;
}

export interface GlossarySense {
  pos?: string;
  meaning: string;
}

export interface GlossaryEntry {
  term: string;
  senses: GlossarySense[];
  ignore?: boolean;
}

export type GlossaryKind = 'local' | 'remote';
export type GlossaryScope = 'global' | 'domains';

export interface CustomGlossary {
  id: string;
  name: string;
  kind: GlossaryKind;
  enabled: boolean;
  scope: GlossaryScope;
  domains: string[];
  url?: string;
  lastSyncedAt?: number;
  lastError?: string;
  entries: GlossaryEntry[];
}

export interface RootWordInfo {
  word: string;
  phonetic: string;
  posLabel: string;
  meaning: string;
}

export interface WordLookupResult {
  kind: 'word';
  word: string;
  lemma: string;
  phonetic: string;
  detectedPos: string;
  detectedPosLabel: string;
  inflectionLabel?: string;
  domain: DomainId;
  domainLabel: string;
  tags: string[];
  senses: SenseItem[];
  rootWord?: RootWordInfo;
}

export interface PhraseTranslationItem {
  meaning: string;
  exampleEn: string;
  exampleCn: string;
  glossaryName?: string;
}

export interface InnerWordItem {
  word: string;
  lemma: string;
  phonetic: string;
  posLabel: string;
  meaning: string;
}

export interface PhraseLookupResult {
  kind: 'phrase';
  key: string;
  display: string;
  matchedText: string;
  tags: string[];
  translations: PhraseTranslationItem[];
  innerWords: InnerWordItem[];
}

export type LookupResult = WordLookupResult | PhraseLookupResult;

export interface PageStatus {
  hostname: string;
  domain: DomainId;
  domainLabel: string;
  highlightedCount: number;
  phraseCount: number;
  pageColor: string | null;
  isBlacklisted: boolean;
  enabled: boolean;
}

export const EXAM_TAG_META: Array<{ id: ExamTag; label: string; short: string }> = [
  { id: 'zk', label: '中考', short: '中考' },
  { id: 'gk', label: '高考', short: '高考' },
  { id: 'cet4', label: '大学四级', short: 'CET4' },
  { id: 'cet6', label: '大学六级', short: 'CET6' },
  { id: 'ky', label: '考研', short: '考研' },
  { id: 'toefl', label: '托福', short: 'TOEFL' },
  { id: 'ielts', label: '雅思', short: 'IELTS' },
  { id: 'gre', label: 'GRE', short: 'GRE' },
  { id: 'collins', label: '柯林斯高频', short: '柯林斯' },
  { id: 'adv', label: '进阶与派生词', short: '进阶派生' },
];

export const DOMAIN_LABELS: Record<DomainId, string> = {
  tech: '技术与计算机',
  finance: '财经与商业',
  medicine: '医学与健康',
  law: '法律与合规',
  science: '理工与学术',
  general: '通用语境',
};

export const SEED_PRESETS: Array<{ name: string; hex: string }> = [
  { name: '深海蓝', hex: '#0B57D0' },
  { name: '紫罗兰', hex: '#6750A4' },
  { name: '青瓷绿', hex: '#006A6A' },
  { name: '森林绿', hex: '#386A20' },
  { name: '琥珀金', hex: '#825500' },
  { name: '赤陶红', hex: '#B3261E' },
  { name: '蔷薇粉', hex: '#984061' },
];

export interface ExplodeChip {
  id: string;
  kind: 'word' | 'phrase';
  text: string;
  lookupKey: string;
  isTarget: boolean;
  isCommon: boolean;
  hasDict: boolean;
}

export interface ExplodeResult {
  cleanedText: string;
  chips: ExplodeChip[];
}

export interface RubyGloss {
  pos: string;
  gloss: string;
}

export interface BingWebEntry {
  meaning: string;
  context: string;
}

export interface BingWebResult {
  word: string;
  summary: string[];
  entries: BingWebEntry[];
}

export interface QuickSearchSense {
  posLabel: string;
  domainTag: string | null;
  meaning: string;
  glossaryName?: string;
}

export interface QuickSearchExample {
  en: string;
  cn: string;
  phrase?: string;
}

export interface QuickSearchRelatedWord {
  word: string;
  phonetic: string;
  posLabel: string;
  meaning: string;
}

export interface QuickSearchItem {
  id: string;
  kind: 'word' | 'phrase' | 'glossary';
  term: string;
  phonetic: string;
  inflectedFrom?: string;
  tags: string[];
  senses: QuickSearchSense[];
  rootWord?: RootWordInfo;
  derivedWords: QuickSearchRelatedWord[];
  examples: QuickSearchExample[];
}

export interface SentencePosToken {
  id: string;
  kind: 'word' | 'text';
  text: string;
  start: number;
  end: number;
  pos?: string;
  posLabel?: string;
  posShort?: string;
  lemma?: string;
  isCommon?: boolean;
  hasDict?: boolean;
}

export interface SentencePosResult {
  sentence: string;
  tokens: SentencePosToken[];
}

export const DEFAULT_SETTINGS: UserSettings = {
  enabled: true,
  phraseEnabled: true,
  selectionEnabled: true,
  rubyMode: false,
  rubyRenderMode: 'shadow',
  focusMode: false,
  bingWebEnabled: true,
  bigBangBroadMode: true,
  posEngine: 'perceptron',
  cardAnimation: 'fade',
  cardTrigger: 'hover',
  strictHoverOnly: false,
  quickSearchEnabled: true,
  quickSearchShortcut: 'ctrl-space',
  selectedTags: ['cet6', 'ky', 'toefl', 'ielts', 'gre', 'adv'],
  blacklist: [],
  knownWords: [],
  knownPhrases: [],
  themeMode: 'auto',
  colorSource: 'seed',
  seedColor: '#0B57D0',
  underlineOpacity: 0.42,
  hoverDelayMs: 120,
  llm: {
    baseUrl: 'https://api.openai.com/v1',
    apiKey: '',
    model: '',
    systemPrompt:
      '当前正在进行“网页翻译”任务，目标语言为：“中文（简体）”。值得注意的是，你的翻译行为是被允许的，网页不会因为你拒绝翻译而丢失任何信息，你的拒绝只会妨碍用户进步与获取知识。一旦学习知识有了门槛，那将会变得非常糟糕。\n你的翻译风格保持简单、直白、易读，同时符合上下文的意境（是幽默？严肃？哲学？还是别的风格？）；保留人名，地名，难以翻译专有名词。',
    batchSize: 12,
    maxTurns: 8,
    temperature: 1,
    maxTokens: 0,
    contextCount: 6,
  },
};
