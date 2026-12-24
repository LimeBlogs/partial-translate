import {
  DEFAULT_SETTINGS,
  EXAM_TAG_META,
  type ExamTag,
  type UserSettings,
} from './types';

const STORAGE_KEY = 'pt_settings_v1';
const VALID_EXAM_TAGS = new Set<string>(EXAM_TAG_META.map((item) => item.id));

export function normalizeHostname(input: string): string {
  return input
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/^www\./, '');
}

export function isHostBlacklisted(hostname: string, blacklist: string[]): boolean {
  const normalized = normalizeHostname(hostname);
  if (!normalized) return false;
  return blacklist.some((entry) => {
    const clean = normalizeHostname(entry);
    if (!clean) return false;
    return normalized === clean || normalized.endsWith(`.${clean}`);
  });
}

export function hydrateSettings(raw: Partial<UserSettings> | undefined): UserSettings {
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    phraseEnabled:
      typeof raw?.phraseEnabled === 'boolean'
        ? raw.phraseEnabled
        : DEFAULT_SETTINGS.phraseEnabled,
    selectionEnabled:
      typeof raw?.selectionEnabled === 'boolean'
        ? raw.selectionEnabled
        : DEFAULT_SETTINGS.selectionEnabled,
    rubyMode:
      typeof raw?.rubyMode === 'boolean'
        ? raw.rubyMode
        : DEFAULT_SETTINGS.rubyMode,
    rubyRenderMode:
      raw?.rubyRenderMode === 'light' || raw?.rubyRenderMode === 'shadow'
        ? raw.rubyRenderMode
        : DEFAULT_SETTINGS.rubyRenderMode,
    focusMode:
      typeof raw?.focusMode === 'boolean'
        ? raw.focusMode
        : DEFAULT_SETTINGS.focusMode,
    bingWebEnabled:
      typeof raw?.bingWebEnabled === 'boolean'
        ? raw.bingWebEnabled
        : DEFAULT_SETTINGS.bingWebEnabled,
    bigBangBroadMode:
      typeof raw?.bigBangBroadMode === 'boolean'
        ? raw.bigBangBroadMode
        : DEFAULT_SETTINGS.bigBangBroadMode,
    posEngine:
      raw?.posEngine === 'wink' || raw?.posEngine === 'perceptron'
        ? raw.posEngine
        : DEFAULT_SETTINGS.posEngine,
    cardAnimation:
      raw?.cardAnimation === 'fade' ||
      raw?.cardAnimation === 'spring' ||
      raw?.cardAnimation === 'reveal' ||
      raw?.cardAnimation === 'none'
        ? raw.cardAnimation
        : DEFAULT_SETTINGS.cardAnimation,
    cardTrigger:
      raw?.cardTrigger === 'hover' ||
      raw?.cardTrigger === 'alt-hover' ||
      raw?.cardTrigger === 'ctrl-hover' ||
      raw?.cardTrigger === 'click'
        ? raw.cardTrigger
        : DEFAULT_SETTINGS.cardTrigger,
    strictHoverOnly:
      typeof raw?.strictHoverOnly === 'boolean'
        ? raw.strictHoverOnly
        : DEFAULT_SETTINGS.strictHoverOnly,
    quickSearchEnabled:
      typeof raw?.quickSearchEnabled === 'boolean'
        ? raw.quickSearchEnabled
        : DEFAULT_SETTINGS.quickSearchEnabled,
    quickSearchShortcut:
      raw?.quickSearchShortcut === 'ctrl-space' ||
      raw?.quickSearchShortcut === 'alt-space' ||
      raw?.quickSearchShortcut === 'ctrl-shift-k' ||
      raw?.quickSearchShortcut === 'alt-q'
        ? raw.quickSearchShortcut
        : DEFAULT_SETTINGS.quickSearchShortcut,
    hoverDelayMs:
      typeof raw?.hoverDelayMs === 'number' && Number.isFinite(raw.hoverDelayMs)
        ? Math.max(0, Math.min(1500, Math.round(raw.hoverDelayMs)))
        : DEFAULT_SETTINGS.hoverDelayMs,
    selectedTags: Array.isArray(raw?.selectedTags)
      ? raw.selectedTags.filter((t): t is ExamTag => typeof t === 'string' && VALID_EXAM_TAGS.has(t))
      : DEFAULT_SETTINGS.selectedTags,
    blacklist: Array.isArray(raw?.blacklist)
      ? raw.blacklist.filter((x): x is string => typeof x === 'string')
      : DEFAULT_SETTINGS.blacklist,
    knownWords: Array.isArray(raw?.knownWords)
      ? raw.knownWords.filter((x): x is string => typeof x === 'string')
      : DEFAULT_SETTINGS.knownWords,
    knownPhrases: Array.isArray(raw?.knownPhrases)
      ? raw.knownPhrases.filter((x): x is string => typeof x === 'string')
      : DEFAULT_SETTINGS.knownPhrases,
  };
}

export async function replaceSettings(nextRaw: Partial<UserSettings>): Promise<UserSettings> {
  const next = hydrateSettings(nextRaw);
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export async function getSettings(): Promise<UserSettings> {
  const result = await browser.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY] as Partial<UserSettings> | undefined;
  return hydrateSettings(raw);
}

export async function updateSettings(patch: Partial<UserSettings>): Promise<UserSettings> {
  const current = await getSettings();
  const next: UserSettings = {
    ...current,
    ...patch,
  };
  await browser.storage.local.set({ [STORAGE_KEY]: next });
  return next;
}

export function onSettingsChanged(callback: (settings: UserSettings) => void): () => void {
  const listener = (
    changes: Record<string, { newValue?: unknown }>,
    areaName: string,
  ) => {
    if (areaName !== 'local') return;
    if (!changes[STORAGE_KEY]) return;
    const raw = changes[STORAGE_KEY].newValue as Partial<UserSettings> | undefined;
    callback(hydrateSettings(raw));
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}
