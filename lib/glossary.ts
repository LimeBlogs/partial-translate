import { browser } from 'wxt/browser';
import derivationsData from '../data/derivations.json';
import type {
  CustomGlossary,
  GlossaryEntry,
  GlossaryScope,
  GlossarySense,
  SenseItem,
} from './types';

export const GLOSSARY_STORAGE_KEY = 'pt_glossaries_v1';
export const DEFAULT_LOCAL_GLOSSARY_ID = 'local-default';

const POS_MAP: Record<string, string> = derivationsData.posMap;

export function createDefaultGlossaries(): CustomGlossary[] {
  return [
    {
      id: DEFAULT_LOCAL_GLOSSARY_ID,
      name: '我的本地词表',
      kind: 'local',
      enabled: true,
      scope: 'global',
      domains: [],
      entries: [],
    },
  ];
}

export function normalizeGlossaryHost(raw: string): string {
  return raw
    .trim()
    .toLowerCase()
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '');
}

export function normalizeGlossaryTerm(raw: string): string {
  return raw.trim().replace(/\s+/g, ' ');
}

export function normalizeGlossaryPos(raw?: string): string {
  if (!raw) return '';
  const clean = raw.trim().toLowerCase();
  if (!clean) return '';
  if (clean.endsWith('.')) return clean;
  if (/^[a-z]{1,6}$/.test(clean)) return `${clean}.`;
  return clean;
}

export async function loadGlossaries(): Promise<CustomGlossary[]> {
  try {
    const stored = await browser.storage.local.get(GLOSSARY_STORAGE_KEY);
    const list = stored[GLOSSARY_STORAGE_KEY] as CustomGlossary[] | undefined;
    if (Array.isArray(list) && list.length > 0) {
      return list;
    }
  } catch {
    return createDefaultGlossaries();
  }
  const initial = createDefaultGlossaries();
  try {
    await browser.storage.local.set({ [GLOSSARY_STORAGE_KEY]: initial });
  } catch {
    return initial;
  }
  return initial;
}

export async function saveGlossaries(glossaries: CustomGlossary[]): Promise<CustomGlossary[]> {
  await browser.storage.local.set({ [GLOSSARY_STORAGE_KEY]: glossaries });
  return glossaries;
}

export function glossaryMatchesHost(glossary: CustomGlossary, hostname?: string): boolean {
  if (!glossary.enabled) return false;
  if (glossary.scope === 'global') return true;
  if (!hostname) return false;
  const target = normalizeGlossaryHost(hostname);
  if (!target) return false;
  return glossary.domains.some((domain) => {
    const clean = normalizeGlossaryHost(domain);
    if (!clean) return false;
    return target === clean || target.endsWith(`.${clean}`);
  });
}

export function getOrderedActiveGlossaries(
  glossaries: CustomGlossary[],
  hostname?: string,
): CustomGlossary[] {
  const domainScoped: CustomGlossary[] = [];
  const globalScoped: CustomGlossary[] = [];

  for (const glossary of glossaries) {
    if (!glossaryMatchesHost(glossary, hostname)) continue;
    if (glossary.scope === 'domains') {
      domainScoped.push(glossary);
    } else {
      globalScoped.push(glossary);
    }
  }

  return [...domainScoped, ...globalScoped];
}

export interface GlossaryLookupMatch {
  glossaryId: string;
  glossaryName: string;
  entry: GlossaryEntry;
  senses: SenseItem[];
  isProperNoun?: boolean;
}

export function isProperNounEntry(entry: GlossaryEntry): boolean {
  return Boolean(entry.ignore || entry.senses.length === 0);
}

function buildGlossarySenses(
  entry: GlossaryEntry,
  glossaryName: string,
  detectedPos: string,
): SenseItem[] {
  const items: SenseItem[] = entry.senses
    .filter((s) => s.meaning.trim().length > 0)
    .map((s, idx) => {
      const posLabel = normalizeGlossaryPos(s.pos);
      const pos = posLabel ? (POS_MAP[posLabel] ?? 'other') : 'other';
      let score = 200 - idx * 2;
      if (detectedPos !== 'other' && pos === detectedPos) {
        score += 40;
      } else if (pos === 'other') {
        score += 15;
      }
      return {
        pos,
        posLabel: posLabel || '词表',
        domainTag: null,
        meaning: s.meaning.trim(),
        score,
        isBest: false,
        glossaryName,
      };
    });

  if (items.length === 0) return [];
  items.sort((a, b) => b.score - a.score);
  const top = items[0];
  if (top) top.isBest = true;
  return items;
}

const glossaryEntryIndexCache = new WeakMap<CustomGlossary, Map<string, GlossaryEntry>>();

function getGlossaryEntryMap(glossary: CustomGlossary): Map<string, GlossaryEntry> {
  let map = glossaryEntryIndexCache.get(glossary);
  if (!map) {
    map = new Map<string, GlossaryEntry>();
    for (const item of glossary.entries) {
      const key = normalizeGlossaryTerm(item.term).toLowerCase();
      if (key && !map.has(key)) {
        map.set(key, item);
      }
    }
    glossaryEntryIndexCache.set(glossary, map);
  }
  return map;
}

export function glossaryHasMultiPosMatch(
  glossaries: CustomGlossary[],
  hostname: string | undefined,
  candidates: string[],
): boolean {
  const normalized = Array.from(
    new Set(candidates.map((c) => normalizeGlossaryTerm(c).toLowerCase()).filter(Boolean)),
  );
  if (normalized.length === 0) return false;

  const active = getOrderedActiveGlossaries(glossaries, hostname);
  for (const glossary of active) {
    const entryMap = getGlossaryEntryMap(glossary);
    for (const candidate of normalized) {
      const entry = entryMap.get(candidate);
      if (entry) {
        if (isProperNounEntry(entry)) return false;
        const distinctPos = new Set(
          entry.senses
            .map((s) => {
              const label = normalizeGlossaryPos(s.pos);
              return label ? (POS_MAP[label] ?? 'other') : 'other';
            })
            .filter((p) => p !== 'other'),
        );
        return distinctPos.size > 1;
      }
    }
  }
  return false;
}

export function lookupGlossaryMatch(
  glossaries: CustomGlossary[],
  hostname: string | undefined,
  candidates: string[],
  detectedPos = 'other',
): GlossaryLookupMatch | null {
  const normalized = Array.from(
    new Set(candidates.map((c) => normalizeGlossaryTerm(c).toLowerCase()).filter(Boolean)),
  );
  if (normalized.length === 0) return null;

  const active = getOrderedActiveGlossaries(glossaries, hostname);
  for (const glossary of active) {
    const entryMap = getGlossaryEntryMap(glossary);
    for (const candidate of normalized) {
      const entry = entryMap.get(candidate);
      if (entry) {
        if (isProperNounEntry(entry)) {
          return {
            glossaryId: glossary.id,
            glossaryName: glossary.name,
            entry,
            senses: [],
            isProperNoun: true,
          };
        }
        const senses = buildGlossarySenses(entry, glossary.name, detectedPos);
        if (senses.length > 0) {
          return {
            glossaryId: glossary.id,
            glossaryName: glossary.name,
            entry,
            senses,
          };
        }
      }
    }
  }
  return null;
}

export interface ActiveGlossaryTermSets {
  words: Set<string>;
  phrases: Map<string, string>;
  ignoredWords: Set<string>;
  ignoredPhrases: Set<string>;
}

export function collectActiveGlossaryTerms(
  glossaries: CustomGlossary[],
  hostname?: string,
): ActiveGlossaryTermSets {
  const words = new Set<string>();
  const phrases = new Map<string, string>();
  const ignoredWords = new Set<string>();
  const ignoredPhrases = new Set<string>();
  const decidedWords = new Set<string>();
  const decidedPhrases = new Set<string>();
  const active = getOrderedActiveGlossaries(glossaries, hostname);

  for (const glossary of active) {
    for (const entry of glossary.entries) {
      const clean = normalizeGlossaryTerm(entry.term);
      if (!clean) continue;
      const lower = clean.toLowerCase();
      const proper = isProperNounEntry(entry);

      if (lower.includes(' ')) {
        if (decidedPhrases.has(lower)) continue;
        decidedPhrases.add(lower);
        if (proper) {
          ignoredPhrases.add(lower);
        } else {
          phrases.set(lower, clean);
        }
      } else {
        if (decidedWords.has(lower)) continue;
        decidedWords.add(lower);
        if (proper) {
          ignoredWords.add(lower);
        } else {
          words.add(lower);
        }
      }
    }
  }

  return { words, phrases, ignoredWords, ignoredPhrases };
}

function mergeEntries(rawList: GlossaryEntry[]): GlossaryEntry[] {
  const byKey = new Map<string, GlossaryEntry>();
  for (const item of rawList) {
    const cleanTerm = normalizeGlossaryTerm(item.term);
    if (!cleanTerm) continue;
    const key = cleanTerm.toLowerCase();
    const validSenses = item.senses
      .map((s) => ({
        pos: normalizeGlossaryPos(s.pos) || undefined,
        meaning: s.meaning.trim(),
      }))
      .filter((s) => s.meaning.length > 0);
    const isProper = Boolean(item.ignore || validSenses.length === 0);

    const existing = byKey.get(key);
    if (!existing) {
      byKey.set(key, isProper ? { term: cleanTerm, senses: [], ignore: true } : { term: cleanTerm, senses: validSenses });
    } else if (!isProper) {
      if (existing.ignore) {
        existing.ignore = false;
      }
      for (const sense of validSenses) {
        const dup = existing.senses.some(
          (e) => (e.pos ?? '') === (sense.pos ?? '') && e.meaning === sense.meaning,
        );
        if (!dup) {
          existing.senses.push(sense);
        }
      }
    }
  }
  return Array.from(byKey.values());
}

function parseJsonItem(item: unknown): GlossaryEntry | null {
  if (!item || typeof item !== 'object') return null;
  const obj = item as Record<string, unknown>;
  const rawTerm = obj.term ?? obj.word ?? obj.phrase ?? obj.key ?? obj.en;
  if (typeof rawTerm !== 'string' || !rawTerm.trim()) return null;

  if (obj.ignore === true) {
    return { term: rawTerm.trim(), senses: [], ignore: true };
  }

  const senses: GlossarySense[] = [];
  if (Array.isArray(obj.senses)) {
    for (const s of obj.senses) {
      if (typeof s === 'string' && s.trim()) {
        senses.push({ meaning: s.trim() });
      } else if (s && typeof s === 'object') {
        const so = s as Record<string, unknown>;
        const meaning = so.meaning ?? so.translation ?? so.zh ?? so.cn ?? so.def;
        const pos = typeof so.pos === 'string' ? so.pos : undefined;
        if (typeof meaning === 'string' && meaning.trim()) {
          senses.push({ pos, meaning: meaning.trim() });
        }
      }
    }
    if (senses.length === 0) {
      return { term: rawTerm.trim(), senses: [], ignore: true };
    }
  } else {
    const meaning = obj.meaning ?? obj.translation ?? obj.zh ?? obj.cn ?? obj.def;
    const pos = typeof obj.pos === 'string' ? obj.pos : undefined;
    if (typeof meaning === 'string' && meaning.trim()) {
      senses.push({ pos, meaning: meaning.trim() });
    } else if (meaning === '' || meaning === null) {
      return { term: rawTerm.trim(), senses: [], ignore: true };
    }
  }

  if (senses.length === 0) return null;
  return { term: rawTerm.trim(), senses };
}

function parseCsvLine(line: string, delimiter: string): string[] {
  const fields: string[] = [];
  let cur = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (inQuotes) {
      if (ch === '"') {
        if (line[i + 1] === '"') {
          cur += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        cur += ch;
      }
    } else if (ch === '"') {
      inQuotes = true;
    } else if (ch === delimiter) {
      fields.push(cur.trim());
      cur = '';
    } else {
      cur += ch;
    }
  }
  fields.push(cur.trim());
  return fields;
}

const CSV_HEADER_WORDS = new Set(['term', 'word', 'phrase', 'en', 'english', '词条', '单词']);

export function parseGlossaryText(rawText: string): GlossaryEntry[] {
  const trimmed = rawText.replace(/^\uFEFF/, '').trim();
  if (!trimmed) return [];

  if (trimmed.startsWith('{') || trimmed.startsWith('[')) {
    try {
      const parsed = JSON.parse(trimmed) as unknown;
      const collected: GlossaryEntry[] = [];

      if (Array.isArray(parsed)) {
        for (const item of parsed) {
          const entry = parseJsonItem(item);
          if (entry) collected.push(entry);
        }
        return mergeEntries(collected);
      }

      if (parsed && typeof parsed === 'object') {
        const obj = parsed as Record<string, unknown>;
        const listField = obj.entries ?? obj.words ?? obj.items;
        if (Array.isArray(listField)) {
          for (const item of listField) {
            const entry = parseJsonItem(item);
            if (entry) collected.push(entry);
          }
          return mergeEntries(collected);
        }

        for (const [key, val] of Object.entries(obj)) {
          if (!key.trim()) continue;
          if (val === '' || val === null) {
            collected.push({ term: key.trim(), senses: [], ignore: true });
          } else if (typeof val === 'string' && val.trim()) {
            collected.push({ term: key.trim(), senses: [{ meaning: val.trim() }] });
          } else if (Array.isArray(val)) {
            if (val.length === 0) {
              collected.push({ term: key.trim(), senses: [], ignore: true });
              continue;
            }
            const senses: GlossarySense[] = [];
            for (const s of val) {
              if (typeof s === 'string' && s.trim()) {
                senses.push({ meaning: s.trim() });
              } else if (s && typeof s === 'object') {
                const so = s as Record<string, unknown>;
                const meaning = so.meaning ?? so.translation ?? so.zh ?? so.cn;
                const pos = typeof so.pos === 'string' ? so.pos : undefined;
                if (typeof meaning === 'string' && meaning.trim()) {
                  senses.push({ pos, meaning: meaning.trim() });
                }
              }
            }
            if (senses.length > 0) {
              collected.push({ term: key.trim(), senses });
            }
          } else if (val && typeof val === 'object') {
            const vo = val as Record<string, unknown>;
            if (vo.ignore === true) {
              collected.push({ term: key.trim(), senses: [], ignore: true });
              continue;
            }
            const meaning = vo.meaning ?? vo.translation ?? vo.zh ?? vo.cn;
            const pos = typeof vo.pos === 'string' ? vo.pos : undefined;
            if (typeof meaning === 'string' && meaning.trim()) {
              collected.push({ term: key.trim(), senses: [{ pos, meaning: meaning.trim() }] });
            } else if (meaning === '' || meaning === null) {
              collected.push({ term: key.trim(), senses: [], ignore: true });
            }
          }
        }
        return mergeEntries(collected);
      }
    } catch {
      return [];
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith('#'));

  const collected: GlossaryEntry[] = [];
  for (let i = 0; i < lines.length; i += 1) {
    const line = lines[i];
    if (!line) continue;
    const delimiter = line.includes('\t') ? '\t' : ',';
    const cols = parseCsvLine(line, delimiter);
    if (cols.length < 2) continue;
    const first = cols[0] ?? '';
    if (i === 0 && CSV_HEADER_WORDS.has(first.toLowerCase())) continue;

    if (cols.length >= 3 && cols[2]) {
      const maybePos = cols[1] ?? '';
      const restMeaning = cols.slice(2).join(', ');
      if (/^[a-z]{1,6}\.?$/i.test(maybePos)) {
        collected.push({
          term: first,
          senses: [{ pos: maybePos, meaning: restMeaning }],
        });
        continue;
      }
    }

    const meaning = cols.slice(1).join(', ').trim();
    if (first) {
      if (meaning) {
        collected.push({
          term: first,
          senses: [{ meaning }],
        });
      } else {
        collected.push({
          term: first,
          senses: [],
          ignore: true,
        });
      }
    }
  }

  return mergeEntries(collected);
}

export interface ParsedGlossaryPayload {
  entries: GlossaryEntry[];
  name?: string;
  scope?: GlossaryScope;
  domains?: string[];
}

export interface RemoteGlossaryMeta {
  name?: string;
  scope?: GlossaryScope;
  domains?: string[];
}

export function parseGlossaryMetaFromPrefix(rawText: string): RemoteGlossaryMeta {
  const cleaned = rawText.replace(/^\uFEFF/, '').trim();
  if (!cleaned) return {};

  try {
    const parsed = JSON.parse(cleaned) as Record<string, unknown>;
    if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
      const name =
        typeof parsed.name === 'string' && parsed.name.trim() ? parsed.name.trim() : undefined;
      const domains = Array.isArray(parsed.domains)
        ? parsed.domains
            .filter((d): d is string => typeof d === 'string')
            .map(normalizeGlossaryHost)
            .filter(Boolean)
        : undefined;
      let scope: GlossaryScope | undefined;
      if (parsed.scope === 'domains' || (parsed.scope !== 'global' && domains && domains.length > 0)) {
        scope = 'domains';
      } else if (parsed.scope === 'global') {
        scope = 'global';
      }
      return { name, scope, domains };
    }
  } catch {
  }

  const entriesIdx = cleaned.search(/"entries"\s*:/);
  const head = entriesIdx >= 0 ? cleaned.slice(0, entriesIdx) : cleaned;

  let name: string | undefined;
  const nameMatch = /"name"\s*:\s*("(?:\\.|[^"\\])*")/.exec(head);
  if (nameMatch?.[1]) {
    try {
      const val = JSON.parse(nameMatch[1]) as unknown;
      if (typeof val === 'string' && val.trim()) {
        name = val.trim();
      }
    } catch {
    }
  }

  let domains: string[] | undefined;
  const domainsMatch = /"domains"\s*:\s*(\[[\s\S]*?\])/.exec(head);
  if (domainsMatch?.[1]) {
    try {
      const val = JSON.parse(domainsMatch[1]) as unknown;
      if (Array.isArray(val)) {
        const list = val
          .filter((d): d is string => typeof d === 'string')
          .map(normalizeGlossaryHost)
          .filter(Boolean);
        if (list.length > 0) {
          domains = list;
        }
      }
    } catch {
    }
  }

  let rawScope: string | undefined;
  const scopeMatch = /"scope"\s*:\s*("(?:\\.|[^"\\])*")/.exec(head);
  if (scopeMatch?.[1]) {
    try {
      const val = JSON.parse(scopeMatch[1]) as unknown;
      if (typeof val === 'string') rawScope = val;
    } catch {
    }
  }

  let scope: GlossaryScope | undefined;
  if (rawScope === 'domains' || (rawScope !== 'global' && domains && domains.length > 0)) {
    scope = 'domains';
  } else if (rawScope === 'global') {
    scope = 'global';
  }

  return { name, scope, domains };
}

export function parseGlossaryPayload(rawText: string): ParsedGlossaryPayload {
  const entries = parseGlossaryText(rawText);
  const meta = parseGlossaryMetaFromPrefix(rawText);
  return { entries, ...meta };
}

export function serializeGlossaryToJson(glossary: CustomGlossary): string {
  return JSON.stringify({
    name: glossary.name,
    scope: glossary.scope,
    domains: glossary.domains,
    entries: glossary.entries,
  });
}

function escapeCsvField(value: string): string {
  if (/[",\r\n]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function serializeGlossaryToCsv(glossary: CustomGlossary): string {
  const rows = ['term,pos,meaning'];
  for (const entry of glossary.entries) {
    if (isProperNounEntry(entry)) {
      rows.push([escapeCsvField(entry.term), '', ''].join(','));
      continue;
    }
    for (const sense of entry.senses) {
      rows.push(
        [
          escapeCsvField(entry.term),
          escapeCsvField(sense.pos ?? ''),
          escapeCsvField(sense.meaning),
        ].join(','),
      );
    }
  }
  return rows.join('\n');
}

export function upsertLocalGlossaryEntry(
  glossaries: CustomGlossary[],
  params: {
    term: string;
    pos?: string;
    meaning: string;
    scope: GlossaryScope;
    hostname?: string;
  },
): CustomGlossary[] {
  const cleanTerm = normalizeGlossaryTerm(params.term);
  const cleanMeaning = params.meaning.trim();
  const cleanPos = normalizeGlossaryPos(params.pos) || undefined;
  const cleanHost = params.hostname ? normalizeGlossaryHost(params.hostname) : '';
  if (!cleanTerm) return glossaries;

  const next = glossaries.map((g) => ({
    ...g,
    domains: [...g.domains],
    entries: g.entries.map((e) => ({ ...e, senses: e.senses.map((s) => ({ ...s })) })),
  }));

  let target: CustomGlossary | undefined;
  if (params.scope === 'domains' && cleanHost) {
    target = next.find(
      (g) =>
        g.kind === 'local' &&
        g.scope === 'domains' &&
        g.domains.some((d) => normalizeGlossaryHost(d) === cleanHost),
    );
    if (!target) {
      target = {
        id: `local-${Date.now().toString(36)}`,
        name: `${cleanHost} 专属词表`,
        kind: 'local',
        enabled: true,
        scope: 'domains',
        domains: [cleanHost],
        entries: [],
      };
      const firstLocalIdx = next.findIndex((g) => g.kind === 'local');
      if (firstLocalIdx >= 0) {
        next.splice(firstLocalIdx, 0, target);
      } else {
        next.push(target);
      }
    }
  } else {
    target = next.find((g) => g.kind === 'local' && g.scope === 'global');
    if (!target) {
      target = {
        id: DEFAULT_LOCAL_GLOSSARY_ID,
        name: '我的本地词表',
        kind: 'local',
        enabled: true,
        scope: 'global',
        domains: [],
        entries: [],
      };
      next.push(target);
    }
  }

  target.enabled = true;
  const lower = cleanTerm.toLowerCase();
  const existing = target.entries.find(
    (e) => normalizeGlossaryTerm(e.term).toLowerCase() === lower,
  );

  if (!cleanMeaning) {
    if (!existing) {
      target.entries.unshift({
        term: cleanTerm,
        senses: [],
        ignore: true,
      });
    } else {
      existing.senses = [];
      existing.ignore = true;
    }
    return next;
  }

  if (!existing) {
    target.entries.unshift({
      term: cleanTerm,
      senses: [{ pos: cleanPos, meaning: cleanMeaning }],
    });
  } else {
    existing.ignore = false;
    const samePosIdx = existing.senses.findIndex((s) => (s.pos ?? '') === (cleanPos ?? ''));
    if (samePosIdx >= 0) {
      existing.senses.splice(samePosIdx, 1);
    }
    existing.senses.unshift({ pos: cleanPos, meaning: cleanMeaning });
  }

  return next;
}

