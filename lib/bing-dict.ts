import type { BingWebEntry, BingWebResult } from './types';

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/&nbsp;/g, ' ')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex: string) =>
      String.fromCodePoint(Number.parseInt(hex, 16)),
    )
    .replace(/&#(\d+);/g, (_, dec: string) =>
      String.fromCodePoint(Number.parseInt(dec, 10)),
    );
}

function stripTags(html: string): string {
  return decodeHtmlEntities(html.replace(/<[^>]+>/g, ''))
    .replace(/\s+/g, ' ')
    .trim();
}

export function parseBingWebHtml(word: string, html: string): BingWebResult {
  const summary: string[] = [];
  const entries: BingWebEntry[] = [];

  const webPosMatch = html.match(
    /<span[^>]*class="[^"]*pos\s+web[^"]*"[^>]*>[\s\S]*?<\/span>\s*<span[^>]*class="[^"]*def[^"]*"[^>]*>([\s\S]*?)<\/li>/i,
  );
  if (webPosMatch && webPosMatch[1]) {
    const raw = stripTags(webPosMatch[1]);
    for (const part of raw.split(/[;；]/)) {
      const clean = part.trim();
      if (clean && !summary.includes(clean)) {
        summary.push(clean);
      }
    }
  }

  const webIdStart = html.indexOf('id="webid"');
  if (webIdStart >= 0) {
    const webSlice = html.slice(webIdStart, webIdStart + 24000);
    const blockRegex = /<div[^>]*class="df_hm_w1"[^>]*>([\s\S]*?)<\/div>\s*<\/td>/gi;
    let match = blockRegex.exec(webSlice);
    while (match && entries.length < 4) {
      const inner = match[1] ?? '';
      const titleMatch = inner.match(/<div[^>]*class="[^"]*p1-1[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const ctxMatch = inner.match(/<div[^>]*class="[^"]*sen_con[^"]*"[^>]*>([\s\S]*?)<\/div>/i);
      const meaning = titleMatch && titleMatch[1] ? stripTags(titleMatch[1]) : '';
      const rawCtx = ctxMatch && ctxMatch[1] ? stripTags(ctxMatch[1]) : '';
      const context = rawCtx
        .replace(/^[\s.|·]+/, '')
        .replace(/[\s.|·]+$/, '')
        .slice(0, 110);
      if (meaning && !entries.some((e) => e.meaning === meaning)) {
        entries.push({ meaning, context });
      }
      match = blockRegex.exec(webSlice);
    }
  }

  if (summary.length === 0 && entries.length === 0) {
    const defRegex =
      /<span[^>]*class="pos"[^>]*>([\s\S]*?)<\/span>\s*<span[^>]*class="[^"]*def[^"]*"[^>]*>([\s\S]*?)<\/span>/gi;
    let match = defRegex.exec(html);
    while (match && summary.length < 3) {
      const pos = match[1] ? stripTags(match[1]) : '';
      const def = match[2] ? stripTags(match[2]) : '';
      if (def) {
        summary.push(pos ? `${pos} ${def}` : def);
      }
      match = defRegex.exec(html);
    }
  }

  return {
    word,
    summary: summary.slice(0, 6),
    entries,
  };
}

export async function fetchBingWebDefinition(word: string): Promise<BingWebResult | null> {
  const cleanWord = word.trim();
  if (!cleanWord) return null;

  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 6500);
  try {
    const url = `https://cn.bing.com/dict/search?q=${encodeURIComponent(cleanWord)}&mkt=zh-CN&setlang=zh-CN`;
    const res = await fetch(url, {
      signal: controller.signal,
      headers: {
        'Accept-Language': 'zh-CN,zh;q=0.9',
      },
    });
    if (!res.ok) return null;
    const html = await res.text();
    return parseBingWebHtml(cleanWord, html);
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
