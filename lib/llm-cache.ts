import { browser } from 'wxt/browser';

export const LLM_CACHE_STORAGE_KEY = 'pt_llm_cache_v1';
export const LLM_CACHE_MAX_ENTRIES = 10000;

type CacheRecord = Record<string, [string, number]>;

let memoryCache: CacheRecord | null = null;
let loadPromise: Promise<CacheRecord> | null = null;
let flushTimer: ReturnType<typeof setTimeout> | null = null;

function hashDualFnv1a(input: string): string {
  let h1 = 0x811c9dc5;
  let h2 = 0x01000193;
  for (let i = 0; i < input.length; i += 1) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c ^ (i & 0xff);
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return `${(h1 >>> 0).toString(16).padStart(8, '0')}${(h2 >>> 0).toString(16).padStart(8, '0')}`;
}

export function buildLlmCacheKey(hostname: string, model: string, sentence: string): string {
  const host = hostname.trim().toLowerCase();
  const mdl = model.trim().toLowerCase();
  const norm = sentence.replace(/\s+/g, ' ').trim();
  return hashDualFnv1a(`${host}\0${mdl}\0${norm}`);
}

async function ensureCacheLoaded(): Promise<CacheRecord> {
  if (memoryCache) return memoryCache;
  if (!loadPromise) {
    loadPromise = browser.storage.local
      .get(LLM_CACHE_STORAGE_KEY)
      .then((res) => {
        const raw = res[LLM_CACHE_STORAGE_KEY];
        if (raw && typeof raw === 'object' && !Array.isArray(raw)) {
          memoryCache = raw as CacheRecord;
        } else {
          memoryCache = {};
        }
        return memoryCache;
      })
      .catch(() => {
        memoryCache = {};
        return memoryCache;
      });
  }
  return loadPromise;
}

function scheduleFlush(): void {
  if (flushTimer !== null) return;
  flushTimer = setTimeout(() => {
    flushTimer = null;
    if (!memoryCache) return;
    void browser.storage.local.set({ [LLM_CACHE_STORAGE_KEY]: memoryCache }).catch(() => {});
  }, 400);
}

function pruneIfNeeded(cache: CacheRecord): void {
  const keys = Object.keys(cache);
  if (keys.length <= LLM_CACHE_MAX_ENTRIES) return;
  const entries = keys.map((k) => [k, cache[k]?.[1] ?? 0] as const);
  entries.sort((a, b) => a[1] - b[1]);
  const removeCount = keys.length - LLM_CACHE_MAX_ENTRIES;
  for (let i = 0; i < removeCount; i += 1) {
    const key = entries[i]?.[0];
    if (key) delete cache[key];
  }
}

export async function lookupLlmCacheBatch(
  hostname: string,
  model: string,
  items: Array<{ id: string; text: string }>,
): Promise<Record<string, string>> {
  if (!hostname.trim() || !model.trim() || items.length === 0) return {};
  const cache = await ensureCacheLoaded();
  const hits: Record<string, string> = {};
  const nowSec = Math.floor(Date.now() / 1000);
  let touched = false;

  for (const item of items) {
    const key = buildLlmCacheKey(hostname, model, item.text);
    const entry = cache[key];
    if (entry && typeof entry[0] === 'string' && entry[0]) {
      hits[item.id] = entry[0];
      if (nowSec - entry[1] > 60) {
        entry[1] = nowSec;
        touched = true;
      }
    }
  }

  if (touched) {
    scheduleFlush();
  }
  return hits;
}

export async function saveLlmCacheBatch(
  hostname: string,
  model: string,
  items: Array<{ text: string; translation: string }>,
): Promise<number> {
  if (!hostname.trim() || !model.trim() || items.length === 0) {
    const cache = await ensureCacheLoaded();
    return Object.keys(cache).length;
  }
  const cache = await ensureCacheLoaded();
  const nowSec = Math.floor(Date.now() / 1000);
  let changed = false;

  for (const item of items) {
    const cleanText = item.text.replace(/\s+/g, ' ').trim();
    const cleanTrans = item.translation.trim();
    if (!cleanText || !cleanTrans) continue;
    const key = buildLlmCacheKey(hostname, model, cleanText);
    cache[key] = [cleanTrans, nowSec];
    changed = true;
  }

  if (changed) {
    pruneIfNeeded(cache);
    scheduleFlush();
  }
  return Object.keys(cache).length;
}

export async function getLlmCacheStats(): Promise<{ count: number; max: number }> {
  const cache = await ensureCacheLoaded();
  return { count: Object.keys(cache).length, max: LLM_CACHE_MAX_ENTRIES };
}

export async function clearLlmCache(): Promise<void> {
  if (flushTimer !== null) {
    clearTimeout(flushTimer);
    flushTimer = null;
  }
  memoryCache = {};
  loadPromise = Promise.resolve(memoryCache);
  await browser.storage.local.remove(LLM_CACHE_STORAGE_KEY);
}
