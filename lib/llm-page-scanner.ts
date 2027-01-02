import {
  DOMAIN_LABELS,
  type DomainId,
  type LlmContextWindow,
  type LlmPageContext,
  type LlmSentencePayload,
} from './types';

export const LLM_BLOCK_ATTR = 'data-pt-llm-block';

const SKIP_CONTAINER_SELECTOR = [
  'nav',
  'header',
  'footer',
  'button',
  'a[role="button"]',
  '[role="navigation"]',
  '[role="menu"]',
  '[role="menubar"]',
  '[role="menuitem"]',
  '[role="toolbar"]',
  '[role="tablist"]',
  '[role="tab"]',
  '[role="button"]',
  'code',
  'pre',
  'kbd',
  'samp',
  'var',
  'script',
  'style',
  'noscript',
  'textarea',
  'input',
  'select',
  'option',
  'svg',
  'math',
  'canvas',
  'iframe',
  'object',
  'embed',
  'audio',
  'video',
  'template',
  '[contenteditable="true"]',
  '[contenteditable=""]',
  '[role="textbox"]',
  '[role="searchbox"]',
  '[role="combobox"]',
  '.CodeMirror',
  '.cm-editor',
  '.monaco-editor',
  '.public-DraftEditorPlaceholder-root',
  '.katex',
  '.MathJax',
  'mjx-container',
  '.hljs',
  '.prism',
  '[data-pt-ignore="true"]',
  '#pt-material-you-host',
].join(', ');

const CONTENT_BLOCK_SELECTOR =
  'p, li, blockquote, h1, h2, h3, h4, h5, h6, td, th, dd, dt, figcaption, div, article, section';

const LEAF_PREFERRED_TAGS = new Set([
  'P',
  'LI',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TD',
  'TH',
  'DD',
  'DT',
  'FIGCAPTION',
]);

const SKIP_INLINE_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'SVG',
  'MATH',
  'CANVAS',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'BUTTON',
  'PT-RUBY',
  'PT-LLM-RUBY',
]);

const ABBREVIATION_END_REGEX =
  /(?:^|\s)(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|Mt|vs|etc|e\.g|i\.e|Fig|Eq|Ref|No|Vol|Ch|Sec|App|Inc|Ltd|Co|Corp|Dept|Est|Jan|Feb|Mar|Apr|Jun|Jul|Aug|Sep|Sept|Oct|Nov|Dec|U\.S|U\.K|E\.U|al|[A-Z])\.$/i;

const VERSION_OR_DECIMAL_END_REGEX = /\b\d+(?:\.\d+)*\.$/;

export interface TextNodeSegment {
  node: Text;
  start: number;
  end: number;
}

export interface SentenceSpan {
  text: string;
  start: number;
  end: number;
}

export interface LlmSentenceAnchor {
  id: string;
  paragraphId: string;
  element: HTMLElement;
  text: string;
  start: number;
  end: number;
  order: number;
  startNode: Text;
  startOffset: number;
  endNode: Text;
  endOffset: number;
  status: 'pending' | 'queued' | 'done' | 'error';
  translation?: string;
}

export interface LlmParagraphRecord {
  id: string;
  element: HTMLElement;
  text: string;
  sentenceIds: string[];
  order: number;
}

function countEnglishWords(text: string): number {
  const matches = text.match(/[A-Za-z]+(?:['’-][A-Za-z]+)*/g);
  return matches ? matches.length : 0;
}

function countCjkChars(text: string): number {
  const matches = text.match(/[\u4e00-\u9fff]/g);
  return matches ? matches.length : 0;
}

const NON_PROSE_NOISE_REGEX =
  /(?:https?|ftp):\/\/\S+|\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\S*|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b(?:doi:\s*10\.\d{4,9}\/\S+|10\.\d{4,9}\/\S+|arXiv:\d{4}\.\d{4,5}(?:v\d+)?)\b|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\\(?:begin|end)\{[^}]+\}|\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})?/gi;

export function isEligibleLlmText(
  raw: string,
  options?: { nearProse?: boolean },
): boolean {
  const text = raw.replace(/\s+/g, ' ').trim();
  if (text.length < 4) return false;
  if (/^https?:\/\/\S+$/i.test(text)) return false;

  const stripped = text
    .replace(NON_PROSE_NOISE_REGEX, ' ')
    .replace(/[@#][A-Za-z0-9_.-]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  if (stripped.length < 4) return false;

  const englishWords = countEnglishWords(stripped);
  const cjkChars = countCjkChars(text);
  if (cjkChars >= 4 && cjkChars > englishWords * 1.5) return false;

  const hasTerminal = /[.!?]["'”’)\]]*$/.test(stripped);
  const letters = (stripped.match(/[A-Za-z]/g) ?? []).length;
  const nonSpace = stripped.replace(/\s+/g, '').length;
  if (nonSpace > 0 && letters / nonSpace < 0.35) return false;

  if (hasTerminal) {
    if (englishWords >= 2 && letters >= 5) return true;
    if (options?.nearProse && englishWords >= 1 && letters >= 3) return true;
    return false;
  }

  if (stripped.length < 12 || englishWords < 4 || letters < 10) return false;
  return true;
}

function rawSegmentSentences(text: string): Array<{ start: number; end: number }> {
  const IntlAny = Intl as unknown as {
    Segmenter?: new (
      locale: string,
      options: { granularity: 'sentence' },
    ) => {
      segment: (input: string) => Iterable<{ segment: string; index: number }>;
    };
  };

  if (typeof IntlAny.Segmenter === 'function') {
    const segmenter = new IntlAny.Segmenter('en', { granularity: 'sentence' });
    const raw: Array<{ start: number; end: number }> = [];
    for (const part of segmenter.segment(text)) {
      const start = part.index;
      const end = start + part.segment.length;
      if (end > start) {
        raw.push({ start, end });
      }
    }
    return raw;
  }

  const fallback: Array<{ start: number; end: number }> = [];
  let cursor = 0;
  const regex = /[.!?]+(?:["'”’)\]]+)?(?:\s+|$)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(text)) !== null) {
    const end = match.index + match[0].length;
    if (end > cursor) {
      fallback.push({ start: cursor, end });
      cursor = end;
    }
  }
  if (cursor < text.length) {
    fallback.push({ start: cursor, end: text.length });
  }
  return fallback;
}

function hasUnclosedParens(str: string): boolean {
  let depth = 0;
  for (const ch of str) {
    if (ch === '(' || ch === '[') depth += 1;
    else if ((ch === ')' || ch === ']') && depth > 0) depth -= 1;
  }
  return depth > 0;
}

function hasUnclosedDoubleQuote(str: string): boolean {
  let openCurly = 0;
  let straight = 0;
  for (const ch of str) {
    if (ch === '“') openCurly += 1;
    else if (ch === '”' && openCurly > 0) openCurly -= 1;
    else if (ch === '"') straight += 1;
  }
  return openCurly > 0 || straight % 2 === 1;
}

function splitSingleLineIntoSpans(text: string, baseOffset: number): SentenceSpan[] {
  if (!text.trim()) return [];
  const rawParts = rawSegmentSentences(text);
  if (rawParts.length === 0) return [];

  const merged: Array<{ start: number; end: number }> = [];
  for (const part of rawParts) {
    if (merged.length === 0) {
      merged.push({ ...part });
      continue;
    }
    const prev = merged[merged.length - 1]!;
    const prevSlice = text.slice(prev.start, prev.end);
    const prevTrimmed = prevSlice.trimEnd();
    const curTrimmed = text.slice(part.start, part.end).trim();

    const shouldMergeAbbrev =
      ABBREVIATION_END_REGEX.test(prevTrimmed) ||
      VERSION_OR_DECIMAL_END_REGEX.test(prevTrimmed);
    const shouldMergeUnclosed =
      hasUnclosedParens(prevSlice) ||
      (hasUnclosedDoubleQuote(prevSlice) && !/[.!?]["”]$/.test(prevTrimmed));
    const shouldMergeQuoteAttribution =
      /[.!?]["”]$/.test(prevTrimmed) && /^[a-z]/.test(curTrimmed);
    const curIsTinyFragment =
      countEnglishWords(curTrimmed) < 2 &&
      curTrimmed.length < 18 &&
      !/[.!?]["'”’)\]]*$/.test(prevTrimmed);
    const curIsCitationOnly = /^\[?\d+\]?[.,;:]?$/.test(curTrimmed);

    if (
      shouldMergeAbbrev ||
      shouldMergeUnclosed ||
      shouldMergeQuoteAttribution ||
      curIsTinyFragment ||
      curIsCitationOnly
    ) {
      prev.end = part.end;
    } else {
      merged.push({ ...part });
    }
  }

  const spans: SentenceSpan[] = [];
  for (const seg of merged) {
    let s = seg.start;
    let e = seg.end;
    while (s < e && /\s/.test(text[s] ?? '')) s += 1;
    while (e > s && /\s/.test(text[e - 1] ?? '')) e -= 1;
    if (e <= s) continue;
    const clean = text.slice(s, e);
    if (countEnglishWords(clean) === 0) {
      if (spans.length > 0) {
        const last = spans[spans.length - 1]!;
        last.end = baseOffset + e;
        last.text = text.slice(last.start - baseOffset, e);
      }
      continue;
    }
    spans.push({ text: clean, start: baseOffset + s, end: baseOffset + e });
  }

  return spans;
}

export function splitIntoSentenceSpans(text: string): SentenceSpan[] {
  if (!text.trim()) return [];
  const spans: SentenceSpan[] = [];
  let cursor = 0;
  while (cursor < text.length) {
    const nl = text.indexOf('\n', cursor);
    const end = nl === -1 ? text.length : nl;
    if (end > cursor) {
      const lineSpans = splitSingleLineIntoSpans(text.slice(cursor, end), cursor);
      for (const sp of lineSpans) spans.push(sp);
    }
    cursor = nl === -1 ? text.length : nl + 1;
  }
  return spans;
}

function isElementRenderedVisible(el: HTMLElement): boolean {
  if (!el.isConnected || el.hidden) return false;
  if (el.getAttribute('aria-hidden') === 'true') return false;
  const rects = el.getClientRects();
  if (rects.length === 0) return false;
  const style = window.getComputedStyle(el);
  if (
    style.display === 'none' ||
    style.visibility === 'hidden' ||
    style.visibility === 'collapse' ||
    style.opacity === '0' ||
    style.fontSize === '0px'
  ) {
    return false;
  }
  if (style.clipPath === 'inset(50%)' || style.clip === 'rect(0px, 0px, 0px, 0px)') {
    return false;
  }
  if (style.overflow === 'hidden' || style.overflow === 'clip') {
    const box = el.getBoundingClientRect();
    if (box.width <= 1 && box.height <= 1) return false;
  }
  return true;
}

function isElementVisible(el: HTMLElement): boolean {
  if (!el.isConnected) return false;
  if (el.offsetWidth === 0 && el.offsetHeight === 0 && el.getClientRects().length === 0) {
    return false;
  }
  return isElementRenderedVisible(el);
}

function isNodeVisibleWithinBlock(
  el: HTMLElement,
  block: HTMLElement,
  cache: Map<HTMLElement, boolean>,
): boolean {
  let cur: HTMLElement | null = el;
  const chain: HTMLElement[] = [];
  while (cur && cur !== block) {
    const cached = cache.get(cur);
    if (cached !== undefined) {
      for (const item of chain) cache.set(item, cached);
      return cached;
    }
    if (!isElementRenderedVisible(cur)) {
      for (const item of chain) cache.set(item, false);
      cache.set(cur, false);
      return false;
    }
    chain.push(cur);
    cur = cur.parentElement;
  }
  for (const item of chain) cache.set(item, true);
  return true;
}

function isInsideSkippedContainer(el: HTMLElement): boolean {
  if (el.closest(SKIP_CONTAINER_SELECTOR)) return true;
  if (el.closest(`[${LLM_BLOCK_ATTR}]`)) return true;
  if (el.querySelector(`[${LLM_BLOCK_ATTR}]`)) return true;
  return false;
}

function getPrevTextBefore(node: Element, block: HTMLElement): string {
  let cur: Node | null = node;
  while (cur && cur !== block) {
    let prev = cur.previousSibling;
    while (prev) {
      const txt = prev.textContent ?? '';
      if (txt.length > 0) return txt;
      prev = prev.previousSibling;
    }
    cur = cur.parentElement;
  }
  return '';
}

function isFootnoteMarkerElement(el: HTMLElement, block: HTMLElement): boolean {
  const semantic = el.closest('sup, [role="doc-noteref"], .footnote-ref, .footnote, .reference');
  if (semantic && semantic !== block && block.contains(semantic)) {
    const text = (semantic.textContent ?? '').trim();
    if (text && text.length <= 10) {
      if (semantic.matches('[role="doc-noteref"], .footnote-ref, .reference')) return true;
      if (/^(?:\[?\d{1,3}\]?|\(\d{1,3}\)|[*†‡§]+)$/.test(text)) {
        if (semantic.querySelector('a, button') || semantic.closest('a, button')) return true;
        const prevRaw = getPrevTextBefore(semantic, block);
        const prevTrim = prevRaw.trimEnd();
        if (!prevTrim || /[.!?,;:"'”’)\]]$/.test(prevTrim) || /\s$/.test(prevRaw)) {
          return true;
        }
      }
    }
  }

  const inline = el.closest('a, span, small');
  if (!inline || inline === block || !block.contains(inline)) return false;
  const text = (inline.textContent ?? '').trim();
  if (!text || text.length > 8) return false;
  if (!/^(?:\[?\d{1,3}\]?|\(\d{1,3}\)|[*†‡§]+)$/.test(text)) return false;
  const prevRaw = getPrevTextBefore(inline, block);
  const prevTrim = prevRaw.trimEnd();
  if (prevTrim && /[.!?]["'”’)\]]*$/.test(prevTrim)) {
    return true;
  }
  return false;
}

function collectTextSegments(block: HTMLElement): {
  fullText: string;
  segments: TextNodeSegment[];
} {
  const segments: TextNodeSegment[] = [];
  const visCache = new Map<HTMLElement, boolean>();
  let fullText = '';
  const walker = document.createTreeWalker(
    block,
    NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
    {
      acceptNode(node) {
        if (node.nodeType === Node.ELEMENT_NODE) {
          const el = node as HTMLElement;
          if (el.tagName === 'BR') {
            if (!isNodeVisibleWithinBlock(el, block, visCache)) {
              return NodeFilter.FILTER_REJECT;
            }
            return NodeFilter.FILTER_ACCEPT;
          }
          if (SKIP_INLINE_TAGS.has(el.tagName)) return NodeFilter.FILTER_REJECT;
          if (el.matches('.pt-ruby-slot, [data-pt-ignore="true"], pt-llm-ruby, button, [role="button"]')) {
            return NodeFilter.FILTER_REJECT;
          }
          return NodeFilter.FILTER_SKIP;
        }
        const parent = node.parentElement;
        if (!parent) return NodeFilter.FILTER_REJECT;
        if (SKIP_INLINE_TAGS.has(parent.tagName)) return NodeFilter.FILTER_REJECT;
        if (parent.closest('.pt-ruby-slot, [data-pt-ignore="true"], pt-llm-ruby, button, [role="button"]')) {
          return NodeFilter.FILTER_REJECT;
        }
        if (isFootnoteMarkerElement(parent, block)) {
          return NodeFilter.FILTER_REJECT;
        }
        const claimed = parent.closest(`[${LLM_BLOCK_ATTR}]`);
        if (claimed && claimed !== block) {
          return NodeFilter.FILTER_REJECT;
        }
        if (!isNodeVisibleWithinBlock(parent, block, visCache)) {
          return NodeFilter.FILTER_REJECT;
        }
        return NodeFilter.FILTER_ACCEPT;
      },
    },
  );

  let current = walker.nextNode();
  while (current) {
    if (current.nodeType === Node.ELEMENT_NODE) {
      if (fullText.length > 0 && !fullText.endsWith('\n')) {
        fullText += '\n';
      }
      current = walker.nextNode();
      continue;
    }
    const textNode = current as Text;
    const val = textNode.nodeValue ?? '';
    if (val.length > 0) {
      const start = fullText.length;
      fullText += val;
      segments.push({ node: textNode, start, end: fullText.length });
    }
    current = walker.nextNode();
  }

  return { fullText, segments };
}

function resolveDomPoint(
  segments: TextNodeSegment[],
  offset: number,
  isEnd: boolean,
): { node: Text; offset: number } | null {
  if (segments.length === 0) return null;
  for (const seg of segments) {
    if (isEnd) {
      if (offset >= seg.start && offset <= seg.end) {
        return { node: seg.node, offset: offset - seg.start };
      }
    } else if (offset >= seg.start && offset < seg.end) {
      return { node: seg.node, offset: offset - seg.start };
    }
  }
  const last = segments[segments.length - 1]!;
  return { node: last.node, offset: last.end - last.start };
}

function hasDirectMeaningfulText(el: HTMLElement): boolean {
  let directLen = 0;
  for (const child of Array.from(el.childNodes)) {
    if (child.nodeType === Node.TEXT_NODE) {
      directLen += (child.nodeValue ?? '').trim().length;
    } else if (child.nodeType === Node.ELEMENT_NODE) {
      const childEl = child as HTMLElement;
      const tag = childEl.tagName;
      if (
        tag === 'A' ||
        tag === 'SPAN' ||
        tag === 'STRONG' ||
        tag === 'B' ||
        tag === 'EM' ||
        tag === 'I' ||
        tag === 'MARK' ||
        tag === 'SMALL' ||
        tag === 'SUB' ||
        tag === 'SUP' ||
        tag === 'ABBR' ||
        tag === 'TIME'
      ) {
        directLen += (childEl.textContent ?? '').trim().length;
      }
    }
    if (directLen >= 4) return true;
  }
  return false;
}

const CHILD_BLOCK_SELECTOR =
  'div, p, li, ul, ol, h1, h2, h3, h4, h5, h6, table, form, header, footer, nav, article, section, aside, blockquote, button, [role="button"]';

function isStructuralContainer(el: HTMLElement): boolean {
  const style = window.getComputedStyle(el);
  const disp = style.display;
  if (
    (disp === 'flex' || disp === 'inline-flex' || disp === 'grid' || disp === 'inline-grid') &&
    el.children.length > 1
  ) {
    return true;
  }
  if (!LEAF_PREFERRED_TAGS.has(el.tagName)) {
    if (el.querySelector(CHILD_BLOCK_SELECTOR)) {
      return true;
    }
  }
  return false;
}

function collectEligibleBlockElements(root: HTMLElement): HTMLElement[] {
  const rawNodes = Array.from(root.querySelectorAll<HTMLElement>(CONTENT_BLOCK_SELECTOR));
  if (root.matches?.(CONTENT_BLOCK_SELECTOR)) {
    rawNodes.unshift(root);
  }

  const eligible = new Set<HTMLElement>();
  const shortCandidates: Array<{ el: HTMLElement; text: string }> = [];

  for (const el of rawNodes) {
    if (isInsideSkippedContainer(el)) continue;
    if (!isElementVisible(el)) continue;
    if (isStructuralContainer(el)) continue;
    if (!LEAF_PREFERRED_TAGS.has(el.tagName) && !hasDirectMeaningfulText(el)) {
      continue;
    }
    const { fullText } = collectTextSegments(el);
    if (isEligibleLlmText(fullText)) {
      eligible.add(el);
    } else if (isEligibleLlmText(fullText, { nearProse: true })) {
      shortCandidates.push({ el, text: fullText });
    }
  }

  if (shortCandidates.length > 0 && eligible.size > 0) {
    for (const item of shortCandidates) {
      const prevEl = item.el.previousElementSibling as HTMLElement | null;
      const nextEl = item.el.nextElementSibling as HTMLElement | null;
      const parentPrev = item.el.parentElement?.previousElementSibling as HTMLElement | null;
      const parentNext = item.el.parentElement?.nextElementSibling as HTMLElement | null;
      const near = [prevEl, nextEl, parentPrev, parentNext].some(
        (sib) =>
          sib &&
          (eligible.has(sib) ||
            Array.from(eligible).some((e) => sib.contains(e))),
      );
      if (near) {
        eligible.add(item.el);
      }
    }
  }

  const filtered: HTMLElement[] = [];
  for (const el of eligible) {
    let containsEligibleDescendant = false;
    for (const other of eligible) {
      if (other !== el && el.contains(other)) {
        containsEligibleDescendant = true;
        break;
      }
    }
    if (!containsEligibleDescendant) {
      filtered.push(el);
    }
  }

  return filtered;
}

export class LlmPageScanner {
  private paragraphSeq = 0;
  private sentenceSeq = 0;
  private paragraphs = new Map<string, LlmParagraphRecord>();
  private paragraphOrder: string[] = [];
  private sentences = new Map<string, LlmSentenceAnchor>();
  private sentenceOrder: string[] = [];
  private domain: DomainId = 'general';

  setDomain(domain: DomainId): void {
    this.domain = domain;
  }

  scanDocument(
    root: HTMLElement,
    onClaimBlock?: (el: HTMLElement) => void,
  ): LlmSentenceAnchor[] {
    const blocks = collectEligibleBlockElements(root);
    const added: LlmSentenceAnchor[] = [];

    for (const block of blocks) {
      if (block.hasAttribute(LLM_BLOCK_ATTR)) continue;
      if (onClaimBlock) {
        onClaimBlock(block);
      }

      const { fullText, segments } = collectTextSegments(block);
      if (!isEligibleLlmText(fullText, { nearProse: true }) || segments.length === 0) continue;

      const sentenceSpans = splitIntoSentenceSpans(fullText);
      if (sentenceSpans.length === 0) continue;

      const pOrder = this.paragraphSeq++;
      const paragraphId = `p${pOrder + 1}`;
      const sentenceIds: string[] = [];

      for (const span of sentenceSpans) {
        const cleanText = span.text.replace(/\s+/g, ' ').trim();
        if (!cleanText) continue;
        const startPt = resolveDomPoint(segments, span.start, false);
        const endPt = resolveDomPoint(segments, span.end, true);
        if (!startPt || !endPt) continue;

        const sOrder = this.sentenceSeq++;
        const sentenceId = `s${sOrder + 1}`;
        const anchor: LlmSentenceAnchor = {
          id: sentenceId,
          paragraphId,
          element: block,
          text: cleanText,
          start: span.start,
          end: span.end,
          order: sOrder,
          startNode: startPt.node,
          startOffset: startPt.offset,
          endNode: endPt.node,
          endOffset: endPt.offset,
          status: 'pending',
        };
        this.sentences.set(sentenceId, anchor);
        this.sentenceOrder.push(sentenceId);
        sentenceIds.push(sentenceId);
        added.push(anchor);
      }

      if (sentenceIds.length > 0) {
        block.setAttribute(LLM_BLOCK_ATTR, paragraphId);
        this.paragraphs.set(paragraphId, {
          id: paragraphId,
          element: block,
          text: fullText.replace(/\s+/g, ' ').trim(),
          sentenceIds,
          order: pOrder,
        });
        this.paragraphOrder.push(paragraphId);
      }
    }

    return added;
  }

  getPageContext(): LlmPageContext {
    return {
      title: (document.title || '').trim().slice(0, 180),
      hostname: window.location.hostname,
      domain: this.domain,
      domainLabel: DOMAIN_LABELS[this.domain],
      totalSentences: this.sentenceOrder.length,
      totalParagraphs: this.paragraphOrder.length,
    };
  }

  getPendingSentences(): LlmSentencePayload[] {
    const out: LlmSentencePayload[] = [];
    for (const id of this.sentenceOrder) {
      const anchor = this.sentences.get(id);
      if (!anchor || anchor.status !== 'pending' || !anchor.element.isConnected) continue;
      out.push({
        id: anchor.id,
        paragraphId: anchor.paragraphId,
        text: anchor.text,
        order: anchor.order,
      });
    }
    return out;
  }

  getNextPendingBatch(batchSize: number): LlmSentencePayload[] {
    const vh = window.innerHeight || 800;
    const candidates: Array<{ anchor: LlmSentenceAnchor; bucket: number; dist: number }> = [];

    for (const id of this.sentenceOrder) {
      const anchor = this.sentences.get(id);
      if (!anchor || anchor.status !== 'pending' || !anchor.element.isConnected) continue;
      const rect = anchor.element.getBoundingClientRect();
      let bucket = 2;
      let dist = Math.abs(rect.top);
      if (rect.bottom > 0 && rect.top < vh) {
        bucket = 0;
        dist = Math.max(0, rect.top);
      } else if (rect.top >= vh) {
        bucket = 1;
        dist = rect.top - vh;
      } else {
        bucket = 2;
        dist = -rect.bottom;
      }
      candidates.push({ anchor, bucket, dist });
    }

    candidates.sort((a, b) => {
      if (a.bucket !== b.bucket) return a.bucket - b.bucket;
      if (Math.abs(a.dist - b.dist) > 2) return a.dist - b.dist;
      return a.anchor.order - b.anchor.order;
    });

    const picked = candidates.slice(0, Math.max(1, batchSize));
    const payloads: LlmSentencePayload[] = [];
    for (const item of picked) {
      item.anchor.status = 'queued';
      payloads.push({
        id: item.anchor.id,
        paragraphId: item.anchor.paragraphId,
        text: item.anchor.text,
        order: item.anchor.order,
      });
    }
    return payloads;
  }

  getContextForParagraph(paragraphId: string): LlmContextWindow | null {
    const para = this.paragraphs.get(paragraphId);
    if (!para) return null;

    const sentences: LlmSentencePayload[] = [];
    for (const sid of para.sentenceIds) {
      const anchor = this.sentences.get(sid);
      if (!anchor) continue;
      sentences.push({
        id: anchor.id,
        paragraphId: anchor.paragraphId,
        text: anchor.text,
        order: anchor.order,
      });
    }

    const idx = this.paragraphOrder.indexOf(paragraphId);
    const prevId = idx > 0 ? this.paragraphOrder[idx - 1] : undefined;
    const nextId =
      idx >= 0 && idx < this.paragraphOrder.length - 1 ? this.paragraphOrder[idx + 1] : undefined;
    const prevPara = prevId ? this.paragraphs.get(prevId) : undefined;
    const nextPara = nextId ? this.paragraphs.get(nextId) : undefined;

    return {
      paragraphId,
      sentences,
      prevParagraph: prevPara ? { id: prevPara.id, text: prevPara.text } : undefined,
      nextParagraph: nextPara ? { id: nextPara.id, text: nextPara.text } : undefined,
    };
  }

  getContextAroundSentence(sentenceId: string): LlmContextWindow | null {
    const anchor = this.sentences.get(sentenceId);
    if (!anchor) return null;
    return this.getContextForParagraph(anchor.paragraphId);
  }

  getSentence(id: string): LlmSentenceAnchor | undefined {
    return this.sentences.get(id);
  }

  markSentenceDone(id: string, translation: string): void {
    const anchor = this.sentences.get(id);
    if (!anchor) return;
    anchor.status = 'done';
    anchor.translation = translation;
  }

  markSentenceError(id: string): void {
    const anchor = this.sentences.get(id);
    if (!anchor) return;
    anchor.status = 'error';
  }

  requeueUnfinished(): void {
    for (const anchor of this.sentences.values()) {
      if (anchor.status === 'queued') {
        anchor.status = 'pending';
      }
    }
  }

  requeueFailed(): number {
    let count = 0;
    for (const anchor of this.sentences.values()) {
      if (anchor.status === 'error' && anchor.element.isConnected) {
        anchor.status = 'pending';
        count += 1;
      }
    }
    return count;
  }

  getProgress(): { total: number; done: number; pending: number; error: number } {
    let total = 0;
    let done = 0;
    let pending = 0;
    let error = 0;
    for (const anchor of this.sentences.values()) {
      if (!anchor.element.isConnected) continue;
      total += 1;
      if (anchor.status === 'done') done += 1;
      else if (anchor.status === 'error') error += 1;
      else pending += 1;
    }
    return { total, done, pending, error };
  }

  resetAll(): HTMLElement[] {
    const released: HTMLElement[] = [];
    for (const para of this.paragraphs.values()) {
      if (para.element.isConnected) {
        para.element.removeAttribute(LLM_BLOCK_ATTR);
        released.push(para.element);
      }
    }
    this.paragraphs.clear();
    this.paragraphOrder = [];
    this.sentences.clear();
    this.sentenceOrder = [];
    this.paragraphSeq = 0;
    this.sentenceSeq = 0;
    return released;
  }
}
