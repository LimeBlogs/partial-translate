import {
  isProperNounEntry,
  loadGlossaries,
  normalizeGlossaryHost,
  normalizeGlossaryPos,
  normalizeGlossaryTerm,
  saveGlossaries,
} from './glossary';
import { getSettings, hydrateSettings, normalizeHostname, replaceSettings } from './storage';
import type {
  CustomGlossary,
  GlossaryEntry,
  GlossaryKind,
  GlossaryScope,
  GlossarySense,
  UserSettings,
} from './types';

export type BackupRestoreMode = 'merge' | 'overwrite';

export interface FullBackupPayload {
  schema: 'partial-translate-backup';
  version: 1;
  exportedAt: string;
  appVersion: string;
  settings: UserSettings;
  glossaries: CustomGlossary[];
}

function dedupeStrings(items: string[], normalize: (s: string) => string): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    const clean = normalize(item);
    if (!clean || seen.has(clean)) continue;
    seen.add(clean);
    out.push(clean);
  }
  return out;
}

function sanitizeGlossaryEntry(raw: unknown): GlossaryEntry | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  if (typeof obj.term !== 'string') return null;
  const term = normalizeGlossaryTerm(obj.term);
  if (!term) return null;

  const senses: GlossarySense[] = [];
  if (Array.isArray(obj.senses)) {
    for (const s of obj.senses) {
      if (!s || typeof s !== 'object') continue;
      const so = s as Record<string, unknown>;
      if (typeof so.meaning !== 'string' || !so.meaning.trim()) continue;
      const pos = typeof so.pos === 'string' ? normalizeGlossaryPos(so.pos) || undefined : undefined;
      senses.push({ pos, meaning: so.meaning.trim() });
    }
  }

  const ignore = obj.ignore === true || senses.length === 0;
  return ignore ? { term, senses: [], ignore: true } : { term, senses };
}

function sanitizeGlossary(raw: unknown, index: number): CustomGlossary | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;
  const kind: GlossaryKind = obj.kind === 'remote' ? 'remote' : 'local';
  const scope: GlossaryScope = obj.scope === 'domains' ? 'domains' : 'global';
  const name =
    typeof obj.name === 'string' && obj.name.trim()
      ? obj.name.trim()
      : kind === 'remote'
        ? '远程订阅词表'
        : '本地词表';
  const id =
    typeof obj.id === 'string' && obj.id.trim()
      ? obj.id.trim()
      : `${kind}-restored-${Date.now().toString(36)}-${index}`;
  const enabled = typeof obj.enabled === 'boolean' ? obj.enabled : true;
  const domains = Array.isArray(obj.domains)
    ? dedupeStrings(
        obj.domains.filter((d): d is string => typeof d === 'string'),
        normalizeGlossaryHost,
      )
    : [];
  const url = typeof obj.url === 'string' && obj.url.trim() ? obj.url.trim() : undefined;
  const lastSyncedAt =
    typeof obj.lastSyncedAt === 'number' && Number.isFinite(obj.lastSyncedAt)
      ? obj.lastSyncedAt
      : undefined;

  const entries: GlossaryEntry[] = [];
  const seenTerms = new Set<string>();
  if (Array.isArray(obj.entries)) {
    for (const item of obj.entries) {
      const clean = sanitizeGlossaryEntry(item);
      if (!clean) continue;
      const lower = clean.term.toLowerCase();
      if (seenTerms.has(lower)) continue;
      seenTerms.add(lower);
      entries.push(clean);
    }
  }

  return {
    id,
    name,
    kind,
    enabled,
    scope,
    domains,
    url,
    lastSyncedAt,
    entries,
  };
}

function mergeGlossaryEntries(
  baseEntries: GlossaryEntry[],
  incomingEntries: GlossaryEntry[],
): GlossaryEntry[] {
  const byTerm = new Map<string, GlossaryEntry>();
  for (const e of baseEntries) {
    byTerm.set(e.term.toLowerCase(), {
      term: e.term,
      ignore: e.ignore,
      senses: e.senses.map((s) => ({ ...s })),
    });
  }
  for (const inc of incomingEntries) {
    const key = inc.term.toLowerCase();
    const cur = byTerm.get(key);
    if (!cur) {
      byTerm.set(key, {
        term: inc.term,
        ignore: inc.ignore,
        senses: inc.senses.map((s) => ({ ...s })),
      });
      continue;
    }
    if (isProperNounEntry(inc)) {
      if (isProperNounEntry(cur)) continue;
      continue;
    }
    if (isProperNounEntry(cur)) {
      cur.ignore = false;
      cur.senses = inc.senses.map((s) => ({ ...s }));
      continue;
    }
    for (const s of inc.senses) {
      const dup = cur.senses.some(
        (cs) => (cs.pos ?? '') === (s.pos ?? '') && cs.meaning === s.meaning,
      );
      if (!dup) cur.senses.push({ ...s });
    }
  }
  return Array.from(byTerm.values());
}

function mergeGlossaryLists(
  current: CustomGlossary[],
  incoming: CustomGlossary[],
): CustomGlossary[] {
  const result = current.map((g) => ({
    ...g,
    domains: [...g.domains],
    entries: g.entries.map((e) => ({ ...e, senses: e.senses.map((s) => ({ ...s })) })),
  }));

  for (const inc of incoming) {
    const matchIdx = result.findIndex(
      (g) =>
        g.id === inc.id ||
        (g.kind === inc.kind &&
          g.name.toLowerCase() === inc.name.toLowerCase() &&
          (inc.kind === 'local' || g.url === inc.url)),
    );
    if (matchIdx === -1) {
      if (inc.kind === 'remote') {
        result.unshift(inc);
      } else {
        result.push(inc);
      }
      continue;
    }
    const target = result[matchIdx];
    if (!target) continue;
    target.domains = dedupeStrings([...target.domains, ...inc.domains], normalizeGlossaryHost);
    if (inc.kind === 'remote') {
      if (inc.url) target.url = inc.url;
      if (inc.entries.length > 0 && target.entries.length === 0) {
        target.entries = inc.entries;
        target.lastSyncedAt = inc.lastSyncedAt;
      }
    } else {
      target.entries = mergeGlossaryEntries(target.entries, inc.entries);
    }
  }

  return result;
}

export async function exportFullBackup(appVersion: string): Promise<string> {
  const [settings, glossaries] = await Promise.all([getSettings(), loadGlossaries()]);
  const payload: FullBackupPayload = {
    schema: 'partial-translate-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    appVersion,
    settings,
    glossaries,
  };
  return JSON.stringify(payload, null, 2);
}

export async function importFullBackup(
  rawText: string,
  mode: BackupRestoreMode,
): Promise<{
  settings: UserSettings;
  glossaries: CustomGlossary[];
  summary: string;
}> {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  let parsed: unknown;
  try {
    parsed = JSON.parse(trimmed);
  } catch {
    throw new Error('备份文件不是有效的 JSON 格式');
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('备份文件结构无效');
  }

  const obj = parsed as Record<string, unknown>;
  const hasSettings = obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings);
  const hasGlossaries = Array.isArray(obj.glossaries);

  if (!hasSettings && !hasGlossaries) {
    throw new Error('未识别到备份内容，请选择由「局部翻译」导出的完整备份文件');
  }

  const incomingSettings = hydrateSettings(
    hasSettings ? (obj.settings as Partial<UserSettings>) : undefined,
  );
  const incomingGlossaries: CustomGlossary[] = [];
  if (hasGlossaries) {
    const rawList = obj.glossaries as unknown[];
    for (let i = 0; i < rawList.length; i += 1) {
      const clean = sanitizeGlossary(rawList[i], i);
      if (clean) incomingGlossaries.push(clean);
    }
  }

  let finalSettings: UserSettings;
  let finalGlossaries: CustomGlossary[];

  if (mode === 'overwrite') {
    finalSettings = hasSettings
      ? {
          ...incomingSettings,
          blacklist: dedupeStrings(incomingSettings.blacklist, normalizeHostname),
          knownWords: dedupeStrings(incomingSettings.knownWords, (s) => s.trim().toLowerCase()),
          knownPhrases: dedupeStrings(incomingSettings.knownPhrases, (s) => s.trim().toLowerCase()),
        }
      : await getSettings();
    finalGlossaries = hasGlossaries ? incomingGlossaries : await loadGlossaries();
  } else {
    const [curSettings, curGlossaries] = await Promise.all([getSettings(), loadGlossaries()]);
    finalSettings = hasSettings
      ? {
          ...incomingSettings,
          blacklist: dedupeStrings(
            [...curSettings.blacklist, ...incomingSettings.blacklist],
            normalizeHostname,
          ),
          knownWords: dedupeStrings(
            [...curSettings.knownWords, ...incomingSettings.knownWords],
            (s) => s.trim().toLowerCase(),
          ),
          knownPhrases: dedupeStrings(
            [...curSettings.knownPhrases, ...incomingSettings.knownPhrases],
            (s) => s.trim().toLowerCase(),
          ),
        }
      : curSettings;
    finalGlossaries = hasGlossaries
      ? mergeGlossaryLists(curGlossaries, incomingGlossaries)
      : curGlossaries;
  }

  const savedSettings = await replaceSettings(finalSettings);
  const savedGlossaries = await saveGlossaries(finalGlossaries);
  const knownTotal = savedSettings.knownWords.length + savedSettings.knownPhrases.length;

  return {
    settings: savedSettings,
    glossaries: savedGlossaries,
    summary: `已恢复 ${knownTotal} 个已认识词条、${savedSettings.blacklist.length} 个黑名单域名、${savedGlossaries.length} 份自定义词表`,
  };
}
