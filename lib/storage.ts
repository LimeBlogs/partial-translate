import { DEFAULT_SETTINGS, type UserSettings } from './types';

const STORAGE_KEY = 'pt_settings_v1';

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

export async function getSettings(): Promise<UserSettings> {
  const result = await browser.storage.local.get(STORAGE_KEY);
  const raw = result[STORAGE_KEY] as Partial<UserSettings> | undefined;
  return {
    ...DEFAULT_SETTINGS,
    ...raw,
    selectedTags: Array.isArray(raw?.selectedTags)
      ? raw.selectedTags
      : DEFAULT_SETTINGS.selectedTags,
    blacklist: Array.isArray(raw?.blacklist) ? raw.blacklist : DEFAULT_SETTINGS.blacklist,
    knownWords: Array.isArray(raw?.knownWords) ? raw.knownWords : DEFAULT_SETTINGS.knownWords,
  };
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
    callback({
      ...DEFAULT_SETTINGS,
      ...raw,
      selectedTags: Array.isArray(raw?.selectedTags)
        ? raw.selectedTags
        : DEFAULT_SETTINGS.selectedTags,
      blacklist: Array.isArray(raw?.blacklist) ? raw.blacklist : DEFAULT_SETTINGS.blacklist,
      knownWords: Array.isArray(raw?.knownWords) ? raw.knownWords : DEFAULT_SETTINGS.knownWords,
    });
  };
  browser.storage.onChanged.addListener(listener);
  return () => browser.storage.onChanged.removeListener(listener);
}

