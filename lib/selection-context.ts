import { splitIntoSentenceSpans } from './llm-page-scanner';

export interface SelectionTranslationContext {
  selectedText: string;
  fullSentence?: string;
  isCompleteSentence: boolean;
  cacheText?: string;
  prevSentences: string[];
  nextSentences: string[];
}

const BLOCK_TAGS = new Set([
  'P',
  'LI',
  'TD',
  'TH',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'ARTICLE',
  'SECTION',
  'DIV',
  'DD',
  'DT',
  'FIGCAPTION',
]);

const LINE_BREAK_TAGS = new Set([
  'BR',
  'P',
  'LI',
  'DIV',
  'BLOCKQUOTE',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
  'TR',
  'DD',
  'DT',
  'FIGCAPTION',
  'ARTICLE',
  'SECTION',
]);

const SKIP_TEXT_TAGS = new Set([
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

const SKIP_NEIGHBOR_SELECTOR =
  'nav, header, footer, script, style, noscript, [data-pt-ignore="true"], #pt-material-you-host';

const LEAF_BLOCK_SELECTOR =
  'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th';

function isIgnoredNode(node: Node): boolean {
  let cur: Node | null = node.nodeType === Node.ELEMENT_NODE ? node : node.parentElement;
  while (cur && cur.nodeType === Node.ELEMENT_NODE) {
    const el = cur as HTMLElement;
    if (
      SKIP_TEXT_TAGS.has(el.tagName) ||
      el.classList.contains('pt-ruby-slot') ||
      el.getAttribute('data-pt-ignore') === 'true'
    ) {
      return true;
    }
    if (
      (el.tagName === 'SUP' || el.matches('[role="doc-noteref"], .footnote-ref, .reference')) &&
      /^(?:\[?\d{1,3}\]?|\(\d{1,3}\)|[*†‡§]+)$/.test((el.textContent ?? '').trim())
    ) {
      return true;
    }
    cur = el.parentElement;
  }
  return false;
}

function extractCleanBlockText(block: HTMLElement): string {
  const parts: string[] = [];
  const pushNewline = () => {
    const last = parts[parts.length - 1];
    if (last && !last.endsWith('\n')) {
      parts.push('\n');
    }
  };

  const walk = (node: Node) => {
    if (isIgnoredNode(node)) return;
    if (node.nodeType === Node.TEXT_NODE) {
      const val = node.nodeValue ?? '';
      if (val) parts.push(val);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;
    const el = node as HTMLElement;
    if (el.tagName === 'BR') {
      pushNewline();
      return;
    }
    const isBreakBlock = el !== block && LINE_BREAK_TAGS.has(el.tagName);
    if (isBreakBlock) pushNewline();
    for (let child = el.firstChild; child; child = child.nextSibling) {
      walk(child);
    }
    if (isBreakBlock) pushNewline();
  };

  walk(block);

  return parts
    .join('')
    .replace(/[ \t\r\f\v]+/g, ' ')
    .replace(/ *\n+ */g, '\n')
    .trim();
}

function findEnclosingBlock(node: Node): HTMLElement | null {
  let cur: HTMLElement | null =
    node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    if (BLOCK_TAGS.has(cur.tagName)) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return cur;
}

function normalizeForMatch(text: string): string {
  return text
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^["'“”‘’(\[\s]+/, '')
    .replace(/[.!?,;:"'“”‘’)\]\s]+$/, '')
    .toLowerCase();
}

function expandToWordBoundaries(
  fullText: string,
  start: number,
  end: number,
): { start: number; end: number } {
  let s = start;
  let e = end;
  while (
    s > 0 &&
    /[A-Za-z0-9'’-]/.test(fullText[s - 1] ?? '') &&
    /[A-Za-z]/.test(fullText[s] ?? '')
  ) {
    s -= 1;
  }
  while (
    e < fullText.length &&
    /[A-Za-z0-9'’-]/.test(fullText[e] ?? '') &&
    /[A-Za-z]/.test(fullText[e - 1] ?? '')
  ) {
    e += 1;
  }
  return { start: s, end: e };
}

function buildCollapsedIndexMap(text: string): { normalized: string; indexMap: number[] } {
  let normalized = '';
  const indexMap: number[] = [];
  let inSpace = false;

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (/\s/.test(ch)) {
      if (!inSpace && normalized.length > 0) {
        normalized += ' ';
        indexMap.push(i);
        inSpace = true;
      }
    } else {
      normalized += ch;
      indexMap.push(i);
      inSpace = false;
    }
  }

  if (normalized.endsWith(' ')) {
    normalized = normalized.slice(0, -1);
    indexMap.pop();
  }

  return { normalized, indexMap };
}

function findSelectedOffsetsInBlock(
  block: HTMLElement,
  blockText: string,
  range: Range,
  rawSelected: string,
): { start: number; end: number } | null {
  const cleanSelected = rawSelected.replace(/\s+/g, ' ').trim();
  if (!cleanSelected) return null;

  let approxStart = -1;
  try {
    if (block.contains(range.startContainer)) {
      const preRange = document.createRange();
      preRange.selectNodeContents(block);
      preRange.setEnd(range.startContainer, range.startOffset);
      const preText = preRange.toString().replace(/\s+/g, ' ').trimStart();
      approxStart = preText.length;
    }
  } catch {
    approxStart = -1;
  }

  const { normalized, indexMap } = buildCollapsedIndexMap(blockText);
  const lowerNorm = normalized.toLowerCase();
  const lowerSel = cleanSelected.toLowerCase();

  let bestIdx = -1;
  let bestDist = Infinity;
  let searchFrom = 0;
  while (searchFrom < lowerNorm.length) {
    const found = lowerNorm.indexOf(lowerSel, searchFrom);
    if (found === -1) break;
    const dist = approxStart >= 0 ? Math.abs(found - approxStart) : found;
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = found;
    }
    searchFrom = found + 1;
  }

  if (bestIdx >= 0) {
    const endNormIdx = bestIdx + cleanSelected.length - 1;
    const origStart = indexMap[bestIdx];
    const origEndLast = indexMap[endNormIdx];
    if (origStart !== undefined && origEndLast !== undefined) {
      return { start: origStart, end: origEndLast + 1 };
    }
  }
  return null;
}

function collectNeighborSentences(
  block: HTMLElement,
  direction: 'prev' | 'next',
  needed: number,
): string[] {
  if (needed <= 0 || !document.body) return [];
  const collected: string[] = [];
  const seenBlocks = new Set<HTMLElement>([block]);

  const candidates = Array.from(
    document.body.querySelectorAll<HTMLElement>(
      'p, li, blockquote, h1, h2, h3, h4, h5, h6, dd, dt, figcaption, td, th, div, article, section',
    ),
  );
  let idx = candidates.indexOf(block);
  if (idx === -1) return [];

  const step = direction === 'prev' ? -1 : 1;
  for (
    let i = idx + step;
    i >= 0 && i < candidates.length && collected.length < needed;
    i += step
  ) {
    const el = candidates[i]!;
    if (seenBlocks.has(el)) continue;
    if (el.contains(block) || block.contains(el)) continue;
    if (el.closest(SKIP_NEIGHBOR_SELECTOR)) continue;
    if (
      (el.tagName === 'DIV' || el.tagName === 'ARTICLE' || el.tagName === 'SECTION') &&
      el.querySelector(LEAF_BLOCK_SELECTOR)
    ) {
      continue;
    }
    const rect = el.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) continue;

    seenBlocks.add(el);
    const text = extractCleanBlockText(el);
    if (!text || text.length < 6 || !/[A-Za-z]{2,}/.test(text)) continue;

    const spans = splitIntoSentenceSpans(text);
    const ordered = direction === 'prev' ? spans.slice().reverse() : spans;
    for (const sp of ordered) {
      const clean = sp.text.replace(/\s+/g, ' ').trim();
      if (!clean) continue;
      collected.push(clean);
      if (collected.length >= needed) break;
    }
  }

  return direction === 'prev' ? collected.reverse() : collected;
}

export function extractSelectionTranslationContext(
  range: Range,
  rawSelectedText: string,
): SelectionTranslationContext {
  const fallbackSelected = rawSelectedText.replace(/\s+/g, ' ').trim();
  const block = findEnclosingBlock(range.commonAncestorContainer);
  if (!block) {
    return {
      selectedText: fallbackSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const blockText = extractCleanBlockText(block);
  if (!blockText) {
    return {
      selectedText: fallbackSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const spans = splitIntoSentenceSpans(blockText);
  const offsets = findSelectedOffsetsInBlock(block, blockText, range, fallbackSelected);
  if (!offsets || spans.length === 0) {
    return {
      selectedText: fallbackSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const expanded = expandToWordBoundaries(blockText, offsets.start, offsets.end);
  const alignedSelected = blockText
    .slice(expanded.start, expanded.end)
    .replace(/\s+/g, ' ')
    .trim();
  const finalSelected = alignedSelected || fallbackSelected;

  const coveredIndices: number[] = [];
  for (let i = 0; i < spans.length; i += 1) {
    const sp = spans[i]!;
    if (sp.end > expanded.start && sp.start < expanded.end) {
      coveredIndices.push(i);
    }
  }

  if (coveredIndices.length === 0) {
    return {
      selectedText: finalSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const firstIdx = coveredIndices[0]!;
  const lastIdx = coveredIndices[coveredIndices.length - 1]!;

  const prevInBlock = spans
    .slice(Math.max(0, firstIdx - 3), firstIdx)
    .map((s) => s.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const nextInBlock = spans
    .slice(lastIdx + 1, lastIdx + 4)
    .map((s) => s.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

  const prevExtra =
    prevInBlock.length < 3 ? collectNeighborSentences(block, 'prev', 3 - prevInBlock.length) : [];
  const nextExtra =
    nextInBlock.length < 3 ? collectNeighborSentences(block, 'next', 3 - nextInBlock.length) : [];

  const prevSentences = [...prevExtra, ...prevInBlock].slice(-3);
  const nextSentences = [...nextInBlock, ...nextExtra].slice(0, 3);

  let isCompleteSentence = false;
  let fullSentence: string | undefined;
  let cacheText: string | undefined;

  if (coveredIndices.length === 1) {
    const onlySentence = spans[firstIdx]!.text.replace(/\s+/g, ' ').trim();
    const normSel = normalizeForMatch(finalSelected);
    const normSent = normalizeForMatch(onlySentence);
    if (normSel && normSel === normSent) {
      isCompleteSentence = true;
      cacheText = onlySentence;
      fullSentence = onlySentence;
    } else if (onlySentence.length > finalSelected.length + 2) {
      fullSentence = onlySentence;
    }
  }

  return {
    selectedText: finalSelected,
    fullSentence,
    isCompleteSentence,
    cacheText,
    prevSentences,
    nextSentences,
  };
}
