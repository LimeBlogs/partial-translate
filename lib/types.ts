export type ExamTag =
  | 'zk'
  | 'gk'
  | 'cet4'
  | 'cet6'
  | 'ky'
  | 'toefl'
  | 'ielts'
  | 'gre'
  | 'collins';

export type DomainId =
  | 'tech'
  | 'finance'
  | 'medicine'
  | 'law'
  | 'science'
  | 'general';

export type ThemeMode = 'auto' | 'light' | 'dark';

export type ColorSource = 'seed' | 'page';

export interface UserSettings {
  enabled: boolean;
  selectedTags: ExamTag[];
  blacklist: string[];
  knownWords: string[];
  themeMode: ThemeMode;
  colorSource: ColorSource;
  seedColor: string;
  underlineOpacity: number;
}

export type DictTuple = [string, string, string, number];

export interface DictData {
  entries: Record<string, DictTuple>;
  inflections: Record<string, string>;
  counts: Record<ExamTag, number>;
}

export interface SenseItem {
  pos: string;
  posLabel: string;
  domainTag: string | null;
  meaning: string;
  score: number;
  isBest: boolean;
}

export interface LookupResult {
  word: string;
  lemma: string;
  phonetic: string;
  detectedPos: string;
  detectedPosLabel: string;
  domain: DomainId;
  domainLabel: string;
  tags: string[];
  senses: SenseItem[];
}

export interface PageStatus {
  hostname: string;
  domain: DomainId;
  domainLabel: string;
  highlightedCount: number;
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
  { name: '紫罗兰', hex: '#6750A4' },
  { name: '深海蓝', hex: '#0B57D0' },
  { name: '青瓷绿', hex: '#006A6A' },
  { name: '森林绿', hex: '#386A20' },
  { name: '琥珀金', hex: '#825500' },
  { name: '赤陶红', hex: '#B3261E' },
  { name: '蔷薇粉', hex: '#984061' },
];

export const DEFAULT_SETTINGS: UserSettings = {
  enabled: true,
  selectedTags: ['cet6', 'ky', 'toefl', 'ielts', 'gre'],
  blacklist: [],
  knownWords: [],
  themeMode: 'auto',
  colorSource: 'seed',
  seedColor: '#6750A4',
  underlineOpacity: 0.42,
};

