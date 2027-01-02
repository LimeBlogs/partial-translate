import type { PDFPageProxy } from 'pdfjs-dist';
import { isEligibleLlmText, splitIntoSentenceSpans } from '../../lib/llm-page-scanner';
import type { SelectionTranslationContext } from '../../lib/selection-context';

export interface PdfPageParagraph {
  id: string;
  pageNumber: number;
  text: string;
  topRatio: number;
  bottomRatio: number;
  leftRatio: number;
  rightRatio: number;
  isHeading: boolean;
  isCaption?: boolean;
  isFootnote?: boolean;
  wrapsToMargin?: boolean;
  mergedIntoPrev?: boolean;
}

interface LineItem {
  el: HTMLSpanElement;
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  start: number;
  end: number;
}

interface OrderedPageText {
  fullText: string;
  lines: LineItem[];
}

interface RowBox {
  left: number;
  right: number;
  top: number;
  bottom: number;
}

function detectTwoColumnLayout(
  leftSegs: RowBox[],
  rightSegs: RowBox[],
  spanSegs: RowBox[],
  pageW: number,
  pageH: number,
  unitSize: number,
): boolean {
  const minColWidth = pageW * 0.22;
  const leftProse = leftSegs.filter((s) => s.right - s.left >= minColWidth);
  const rightProse = rightSegs.filter((s) => s.right - s.left >= minColWidth);
  if (leftProse.length < 5 || rightProse.length < 5) return false;

  const spanProse = spanSegs.filter((s) => s.right - s.left >= pageW * 0.52);
  if (spanProse.length >= Math.min(leftProse.length, rightProse.length) * 0.5) return false;

  const leftTop = Math.min(...leftProse.map((s) => s.top));
  const leftBottom = Math.max(...leftProse.map((s) => s.bottom));
  const rightTop = Math.min(...rightProse.map((s) => s.top));
  const rightBottom = Math.max(...rightProse.map((s) => s.bottom));
  const overlapTop = Math.max(leftTop, rightTop);
  const overlapBottom = Math.min(leftBottom, rightBottom);
  const overlap = overlapBottom - overlapTop;
  if (overlap < Math.max(unitSize * 5, pageH * 0.08)) return false;

  const interleavedSpans = spanProse.filter(
    (s) => s.bottom > overlapTop + unitSize && s.top < overlapBottom - unitSize,
  );
  if (interleavedSpans.length >= 2) return false;

  const leftRights = leftProse.map((s) => s.right).sort((a, b) => a - b);
  const rightLefts = rightProse.map((s) => s.left).sort((a, b) => a - b);
  const leftEdge = leftRights[Math.min(leftRights.length - 1, Math.floor(leftRights.length * 0.85))]!;
  const rightEdge = rightLefts[Math.floor(rightLefts.length * 0.15)]!;
  return rightEdge - leftEdge >= Math.max(8, unitSize * 0.9);
}

function clusterItemsIntoRows<T extends RowBox>(
  items: T[],
  getSize: (item: T) => number,
): T[][] {
  if (items.length === 0) return [];
  const sorted = items.slice().sort((a, b) => a.top - b.top);
  const rows: Array<{ anchorTop: number; rowSize: number; items: T[] }> = [];

  for (const item of sorted) {
    const size = Math.max(6, getSize(item));
    const last = rows[rows.length - 1];
    if (!last) {
      rows.push({ anchorTop: item.top, rowSize: size, items: [item] });
      continue;
    }
    const tol = Math.max(3.5, Math.max(last.rowSize, size) * 0.48);
    if (Math.abs(item.top - last.anchorTop) <= tol) {
      last.items.push(item);
      if (size > last.rowSize) last.rowSize = size;
    } else {
      rows.push({ anchorTop: item.top, rowSize: size, items: [item] });
    }
  }

  return rows.map((row) => row.items.sort((a, b) => a.left - b.left));
}

function buildRowSegments<T extends RowBox>(
  items: T[],
  getSize: (item: T) => number,
  gapThreshold: number,
): Array<RowBox & { items: T[] }> {
  const rows = clusterItemsIntoRows(items, getSize);
  const segments: Array<RowBox & { items: T[] }> = [];

  for (const row of rows) {
    let cur: (RowBox & { items: T[] }) | null = null;
    for (const item of row) {
      if (!cur) {
        cur = {
          left: item.left,
          right: item.right,
          top: item.top,
          bottom: item.bottom,
          items: [item],
        };
        continue;
      }
      if (item.left - cur.right > gapThreshold) {
        segments.push(cur);
        cur = {
          left: item.left,
          right: item.right,
          top: item.top,
          bottom: item.bottom,
          items: [item],
        };
      } else {
        cur.items.push(item);
        if (item.left < cur.left) cur.left = item.left;
        if (item.right > cur.right) cur.right = item.right;
        if (item.top < cur.top) cur.top = item.top;
        if (item.bottom > cur.bottom) cur.bottom = item.bottom;
      }
    }
    if (cur) segments.push(cur);
  }

  return segments;
}

function collectOrderedPageText(textLayer: HTMLElement): OrderedPageText {
  const layerRect = textLayer.getBoundingClientRect();
  if (layerRect.width <= 0 || layerRect.height <= 0) {
    return { fullText: '', lines: [] };
  }

  const rawSpans = Array.from(textLayer.querySelectorAll<HTMLSpanElement>('span'));
  const rawItems: Array<Omit<LineItem, 'start' | 'end'>> = [];

  for (const span of rawSpans) {
    if (
      span.classList.contains('markedContent') ||
      span.classList.contains('pdf-ws-noop') ||
      span.classList.contains('pt-word-mark') ||
      span.classList.contains('pt-phrase-mark') ||
      span.getAttribute('role') === 'img'
    ) {
      continue;
    }
    const parentSpan = span.parentElement?.closest('span');
    if (parentSpan && textLayer.contains(parentSpan) && !parentSpan.classList.contains('markedContent')) {
      continue;
    }
    const text = (span.textContent ?? '').replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const rect = span.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) continue;
    rawItems.push({
      el: span,
      text,
      left: rect.left - layerRect.left,
      right: rect.right - layerRect.left,
      top: rect.top - layerRect.top,
      bottom: rect.bottom - layerRect.top,
    });
  }

  if (rawItems.length === 0) {
    return { fullText: '', lines: [] };
  }

  const heights = rawItems.map((it) => Math.max(6, it.bottom - it.top)).sort((a, b) => a - b);
  const medianH = heights[Math.floor(heights.length / 2)] ?? 12;
  const gapThreshold = Math.max(11, medianH * 1.25);
  const segments = buildRowSegments(rawItems, (it) => it.bottom - it.top, gapThreshold);

  const midX = layerRect.width * 0.5;
  const tol = 8;
  const leftSegs: Array<RowBox & { items: Array<Omit<LineItem, 'start' | 'end'>> }> = [];
  const rightSegs: Array<RowBox & { items: Array<Omit<LineItem, 'start' | 'end'>> }> = [];
  const spanSegs: Array<RowBox & { items: Array<Omit<LineItem, 'start' | 'end'>> }> = [];

  for (const seg of segments) {
    if (seg.right <= midX + tol) {
      leftSegs.push(seg);
    } else if (seg.left >= midX - tol) {
      rightSegs.push(seg);
    } else {
      spanSegs.push(seg);
    }
  }

  const flattenSegs = (list: Array<RowBox & { items: Array<Omit<LineItem, 'start' | 'end'>> }>) =>
    clusterItemsIntoRows(
      list.flatMap((s) => s.items),
      (it) => it.bottom - it.top,
    ).flat();

  let ordered: Array<Omit<LineItem, 'start' | 'end'>>;
  const isTwoColumn = detectTwoColumnLayout(
    leftSegs,
    rightSegs,
    spanSegs,
    layerRect.width,
    layerRect.height,
    medianH,
  );

  if (isTwoColumn) {
    const colTop = Math.min(
      ...leftSegs.map((s) => s.top),
      ...rightSegs.map((s) => s.top),
    );
    const colBottom = Math.max(
      ...leftSegs.map((s) => s.bottom),
      ...rightSegs.map((s) => s.bottom),
    );
    const topBanner = flattenSegs(spanSegs.filter((s) => s.bottom <= colTop + 6));
    const bottomBanner = flattenSegs(spanSegs.filter((s) => s.top >= colBottom - 6));
    const middleSpan = flattenSegs(
      spanSegs.filter((s) => s.bottom > colTop + 6 && s.top < colBottom - 6),
    );
    ordered = [...topBanner, ...flattenSegs(leftSegs), ...middleSpan, ...flattenSegs(rightSegs), ...bottomBanner];
  } else {
    ordered = clusterItemsIntoRows(rawItems, (it) => it.bottom - it.top).flat();
  }

  let fullText = '';
  const lines: LineItem[] = [];

  for (let i = 0; i < ordered.length; i += 1) {
    const item = ordered[i]!;
    const piece = item.text;
    if (fullText.length > 0) {
      const prev = ordered[i - 1]!;
      const sameLine = Math.abs(item.top - prev.top) <= 5;
      if (sameLine) {
        const lineH = Math.max(8, prev.bottom - prev.top);
        const gap = item.left - prev.right;
        const needsSpace =
          gap > Math.max(1.5, lineH * 0.14) &&
          !/[\s(\[“‘/-]$/.test(fullText) &&
          !/^[.,;:!?)\]}”’]/.test(piece);
        if (needsSpace) {
          fullText += ' ';
        }
      } else {
        const endsWithHyphen = /[A-Za-z]-$/.test(fullText) && /^[a-z]/.test(piece);
        if (endsWithHyphen) {
          fullText = fullText.slice(0, -1);
        } else {
          fullText += ' ';
        }
      }
    }
    const start = fullText.length;
    fullText += piece;
    lines.push({ ...item, start, end: fullText.length });
  }

  return { fullText, lines };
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

export function extractPdfSentenceForElement(target: HTMLElement): {
  sentence: string;
  charOffset: number;
} {
  const targetText = (target.dataset.ptWord ?? target.textContent ?? '').replace(/\s+/g, ' ').trim();
  const textLayer = target.closest<HTMLElement>('.textLayer');
  if (!textLayer) {
    return { sentence: targetText, charOffset: 0 };
  }

  const { fullText, lines } = collectOrderedPageText(textLayer);
  if (!fullText || lines.length === 0) {
    return { sentence: targetText, charOffset: 0 };
  }

  const lineSpan = lines.find((line) => line.el === target || line.el.contains(target));
  if (!lineSpan) {
    return { sentence: targetText, charOffset: 0 };
  }

  let localOffset = 0;
  try {
    const r = document.createRange();
    r.selectNodeContents(lineSpan.el);
    r.setEndBefore(target);
    localOffset = r.toString().replace(/\s+/g, ' ').trimStart().length;
  } catch {
    localOffset = 0;
  }

  const approxGlobal = Math.min(fullText.length, lineSpan.start + localOffset);
  const spans = splitIntoSentenceSpans(fullText);
  for (const sp of spans) {
    if (approxGlobal >= sp.start && approxGlobal <= sp.end) {
      const sentence = sp.text.replace(/\s+/g, ' ').trim();
      const rel = Math.max(0, approxGlobal - sp.start);
      const exactIdx = sentence.toLowerCase().indexOf(targetText.toLowerCase(), Math.max(0, rel - 4));
      return {
        sentence: sentence.slice(0, 480),
        charOffset: exactIdx >= 0 && Math.abs(exactIdx - rel) <= 30 ? exactIdx : rel,
      };
    }
  }

  const sliceStart = Math.max(0, approxGlobal - 180);
  const sliceEnd = Math.min(fullText.length, approxGlobal + 220);
  return {
    sentence: fullText.slice(sliceStart, sliceEnd).trim(),
    charOffset: Math.max(0, approxGlobal - sliceStart),
  };
}

export function extractPdfSelectionContext(
  range: Range,
  rawSelected: string,
): SelectionTranslationContext {
  const cleanSelected = rawSelected
    .replace(/([A-Za-z])-\s*\r?\n\s*([a-z])/g, '$1$2')
    .replace(/\s+/g, ' ')
    .trim();

  const startEl =
    range.startContainer.nodeType === Node.ELEMENT_NODE
      ? (range.startContainer as HTMLElement)
      : range.startContainer.parentElement;
  const textLayer = startEl?.closest<HTMLElement>('.textLayer');
  if (!textLayer) {
    return {
      selectedText: cleanSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const { fullText, lines } = collectOrderedPageText(textLayer);
  if (!fullText || lines.length === 0) {
    return {
      selectedText: cleanSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const startLine = lines.find(
    (line) => line.el === startEl || (startEl ? line.el.contains(startEl) : false),
  );
  const approxStart = startLine ? startLine.start : 0;

  const lowerFull = fullText.toLowerCase();
  const lowerSel = cleanSelected.toLowerCase();
  let bestIdx = -1;
  let bestDist = Infinity;
  let cursor = 0;
  while (cursor < lowerFull.length) {
    const found = lowerFull.indexOf(lowerSel, cursor);
    if (found === -1) break;
    const dist = Math.abs(found - approxStart);
    if (dist < bestDist) {
      bestDist = dist;
      bestIdx = found;
    }
    cursor = found + 1;
  }

  if (bestIdx === -1) {
    return {
      selectedText: cleanSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const expanded = expandToWordBoundaries(fullText, bestIdx, bestIdx + cleanSelected.length);
  const finalSelected = fullText.slice(expanded.start, expanded.end).replace(/\s+/g, ' ').trim();
  const spans = splitIntoSentenceSpans(fullText);

  const coveredIndices: number[] = [];
  for (let i = 0; i < spans.length; i += 1) {
    const sp = spans[i]!;
    if (sp.end > expanded.start && sp.start < expanded.end) {
      coveredIndices.push(i);
    }
  }

  if (coveredIndices.length === 0) {
    return {
      selectedText: finalSelected || cleanSelected,
      isCompleteSentence: false,
      prevSentences: [],
      nextSentences: [],
    };
  }

  const firstIdx = coveredIndices[0]!;
  const lastIdx = coveredIndices[coveredIndices.length - 1]!;
  const prevSentences = spans
    .slice(Math.max(0, firstIdx - 3), firstIdx)
    .map((s) => s.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);
  const nextSentences = spans
    .slice(lastIdx + 1, lastIdx + 4)
    .map((s) => s.text.replace(/\s+/g, ' ').trim())
    .filter(Boolean);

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
    selectedText: finalSelected || cleanSelected,
    fullSentence,
    isCompleteSentence,
    cacheText,
    prevSentences,
    nextSentences,
  };
}

interface RawPdfItem {
  str: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  fontSize: number;
  isBold: boolean;
}

interface VisualLine {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  fontSize: number;
  isBold: boolean;
  cellCount: number;
}

const BOLD_FONT_REGEX =
  /(?:bold|black|heavy|demi|semibold|medi|cmbx|sfbx|lmbx|ptmb|phvb|nimbus.*medi|times.*bold)/i;

const SECTION_HEADING_REGEX =
  /^(?:\d{1,2}(?:\.\d{1,2})*\.?|[A-Z](?:\.\d{1,2})+|[IVXLCDM]{1,5}\.)\s+[A-Za-z][A-Za-z0-9\s\-:,/&'’()?]{1,120}$/;

const COMMON_HEADING_REGEX =
  /^(?:abstract|introduction|background|related\s+work|preliminaries|overview|methodology|methods?|approach|model|architecture|experiments?|experimental\s+setup|evaluation|results?|findings?|analysis|discussion|limitations?|future\s+work|broader\s+impact|ethical\s+considerations?|ethics\s+statement|conclusions?|summary|acknowledgm?ents?|references|bibliography|appendix(?:\s+[A-Z0-9]+)?)$/i;

function mergeItemsToLines(items: RawPdfItem[]): VisualLine[] {
  if (items.length === 0) return [];
  const groups = clusterItemsIntoRows(items, (it) => it.fontSize);

  const lines: VisualLine[] = [];
  for (const group of groups) {
    let text = '';
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let maxFont = 0;
    let boldChars = 0;
    let totalChars = 0;
    let cellCount = 1;

    for (let i = 0; i < group.length; i += 1) {
      const it = group[i]!;
      if (i > 0) {
        const prev = group[i - 1]!;
        const gap = it.left - prev.right;
        if (gap > Math.max(10, Math.max(prev.fontSize, it.fontSize) * 1.1)) {
          cellCount += 1;
        }
        if (gap > Math.max(1.5, it.fontSize * 0.16) && !text.endsWith(' ') && !it.str.startsWith(' ')) {
          text += ' ';
        }
      }
      text += it.str;
      const charLen = it.str.trim().length;
      totalChars += charLen;
      if (it.isBold) boldChars += charLen;
      if (it.left < left) left = it.left;
      if (it.right > right) right = it.right;
      if (it.top < top) top = it.top;
      if (it.bottom > bottom) bottom = it.bottom;
      if (it.fontSize > maxFont) maxFont = it.fontSize;
    }

    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    lines.push({
      text: clean,
      left,
      right,
      top,
      bottom,
      fontSize: maxFont || 10,
      isBold: totalChars > 0 && boldChars / totalChars >= 0.75,
      cellCount,
    });
  }

  return lines;
}

export function endsWithTerminalPunctuation(text: string): boolean {
  const clean = text.trim();
  if (!clean) return false;
  if (/[.!?。！？]["'”’)\]]*$/.test(clean)) return true;
  if (/[.!?。！？]["'”’)\]]*(?:\s*\[\d+(?:\s*[-–—,]\s*\d+)*\])+$/.test(clean)) return true;
  if (/[^\d][.!?。！？]["'”’)\]]*\s*\d{1,2}$/.test(clean)) return true;
  return false;
}

function isLikelyHeadingLine(
  line: VisualLine,
  medianFont: number,
  colLeft: number,
  effectiveColWidth: number,
  minMarginReach: number,
): boolean {
  const clean = line.text.trim();
  if (!clean || clean.length > 100) return false;
  if (line.fontSize < medianFont * 0.96) return false;
  const wordCount = (clean.match(/[A-Za-z0-9]+/g) ?? []).length;
  if (wordCount === 0 || wordCount > 12) return false;
  const rightReach = (line.right - colLeft) / effectiveColWidth;
  if (rightReach >= minMarginReach && line.fontSize < medianFont * 1.12) return false;
  return SECTION_HEADING_REGEX.test(clean) || COMMON_HEADING_REGEX.test(clean);
}

function groupLinesIntoParagraphs(
  lines: VisualLine[],
  colWidth: number,
  minExpectedColWidth: number,
  minMarginReach: number,
  medianFont: number,
): Array<{
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  fontSize: number;
  isBold: boolean;
  lineCount: number;
  wrapsToMargin: boolean;
  isCentered: boolean;
}> {
  const proseLines = lines.filter((l) => l.cellCount < 3);
  if (proseLines.length === 0) return [];
  const colLeft = Math.min(...proseLines.map((l) => l.left));
  const colRight = Math.max(...proseLines.map((l) => l.right));
  const effectiveColWidth = Math.max(colRight - colLeft, minExpectedColWidth, 1);

  const positiveGaps: number[] = [];
  for (let i = 1; i < proseLines.length; i += 1) {
    const prev = proseLines[i - 1]!;
    const cur = proseLines[i]!;
    if (Math.abs(cur.fontSize - prev.fontSize) > 1.2) continue;
    const g = cur.top - prev.bottom;
    if (g >= 0 && g < Math.max(cur.fontSize, prev.fontSize) * 1.1) {
      positiveGaps.push(g);
    }
  }
  positiveGaps.sort((a, b) => a - b);
  const normalLineGap =
    positiveGaps.length >= 3
      ? positiveGaps[Math.floor(positiveGaps.length * 0.35)]!
      : null;

  const paras: Array<{
    text: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
    fontSize: number;
    isBold: boolean;
    lineCount: number;
    lastLine: VisualLine;
  }> = [];

  for (const line of proseLines) {
    const cur = paras[paras.length - 1];
    if (!cur) {
      paras.push({
        text: line.text,
        left: line.left,
        right: line.right,
        top: line.top,
        bottom: line.bottom,
        fontSize: line.fontSize,
        isBold: line.isBold,
        lineCount: 1,
        lastLine: line,
      });
      continue;
    }

    const prev = cur.lastLine;
    const avgHeight = Math.max(8, (prev.bottom - prev.top + (line.bottom - line.top)) / 2);
    const gap = line.top - prev.bottom;
    const fontJump = Math.abs(line.fontSize - prev.fontSize) > Math.max(1.2, prev.fontSize * 0.12);
    const dynamicParaGap =
      normalLineGap !== null && gap > Math.max(normalLineGap * 1.65 + 1.5, avgHeight * 0.42);
    const bigGap = dynamicParaGap || gap > avgHeight * 0.82 || gap < -avgHeight * 0.5;
    const prevEndedSentence = endsWithTerminalPunctuation(prev.text);
    const indentedStart =
      line.left - colLeft > avgHeight * 0.85 &&
      (prevEndedSentence || /[:："'”’)\]]$/.test(prev.text.trim()));
    const prevShortEnd =
      colWidth > 80 &&
      prev.right - prev.left < effectiveColWidth * 0.88 &&
      prevEndedSentence;
    const bulletStart = /^(?:[•·▪◦–—-]|\(?\d{1,2}[.)]|\d{1,2}(?:\.\d{1,2})+\.?)\s+/.test(line.text);
    const prevShortCaption =
      cur.lineCount === 1 &&
      CAPTION_START_REGEX.test(prev.text) &&
      (prev.right - colLeft) / effectiveColWidth < minMarginReach;
    const prevHeadingLine =
      cur.lineCount === 1 &&
      (isLikelyHeadingLine(prev, medianFont, colLeft, effectiveColWidth, minMarginReach) ||
        (prev.isBold &&
          !line.isBold &&
          prev.fontSize >= medianFont * 0.96 &&
          (prev.right - colLeft) / effectiveColWidth < minMarginReach));

    if (
      fontJump ||
      bigGap ||
      indentedStart ||
      prevShortEnd ||
      bulletStart ||
      prevShortCaption ||
      prevHeadingLine
    ) {
      paras.push({
        text: line.text,
        left: line.left,
        right: line.right,
        top: line.top,
        bottom: line.bottom,
        fontSize: line.fontSize,
        isBold: line.isBold,
        lineCount: 1,
        lastLine: line,
      });
      continue;
    }

    if (/[A-Za-z]-$/.test(cur.text) && /^[a-z]/.test(line.text)) {
      cur.text = cur.text.slice(0, -1) + line.text;
    } else {
      cur.text = `${cur.text} ${line.text}`;
    }
    cur.left = Math.min(cur.left, line.left);
    cur.right = Math.max(cur.right, line.right);
    cur.top = Math.min(cur.top, line.top);
    cur.bottom = Math.max(cur.bottom, line.bottom);
    cur.isBold = cur.isBold && line.isBold;
    cur.lineCount += 1;
    cur.lastLine = line;
  }

  return paras.map(({ lastLine, ...rest }) => {
    const rightReach = (lastLine.right - colLeft) / effectiveColWidth;
    const lastWidthRatio = (lastLine.right - lastLine.left) / effectiveColWidth;
    const wrapsToMargin = rightReach >= minMarginReach && lastWidthRatio >= 0.48;
    const isCentered =
      rest.left - colLeft > effectiveColWidth * 0.08 &&
      colRight - rest.right > effectiveColWidth * 0.08;
    return { ...rest, wrapsToMargin, isCentered };
  });
}

const CAPTION_START_REGEX =
  /^(?:Figure|Fig\.?|Table|Tab\.?|Algorithm|Listing|Chart|Scheme|Plate|Box)\s+[A-Z0-9]+(?:\.[A-Z0-9]+)?(?:\s*[:—–-]|\.\s+\S)/i;

const PDF_STRIP_NOISE_REGEX =
  /(?:https?|ftp):\/\/\S+|\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\S*|\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|net|edu|gov|io|ai|dev|app|co|cn|uk|de|jp|fr|me|info)\S*|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b(?:doi:\s*10\.\d{4,9}\/\S+|10\.\d{4,9}\/\S+|arXiv:\d{4}\.\d{4,5}(?:v\d+)?)\b|\[[a-z]{2,4}\.[A-Z]{2,4}\]|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\\(?:begin|end)\{[^}]+\}|\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})?/gi;

const MATH_SYMBOL_REGEX = /[=≠≈≤≥±×÷∑∏∫∂∇∞∈∉⊂⊃∪∩∀∃→←⇒⇔∧∨¬√∝∼≡⊕⊗^_|{}<>]|[\u0370-\u03ff]/g;

function isNonProsePdfParagraph(
  text: string,
  options?: { isCentered?: boolean; lineCount?: number },
): boolean {
  if (/^\s*(?:arXiv:\d{4}\.\d{4,5}|(?:Table|Figure|Fig\.|Eq\.|Algorithm)\s+\d+[A-Za-z]?\.?)\s*$/i.test(text)) {
    return true;
  }

  const withoutNoise = text
    .replace(PDF_STRIP_NOISE_REGEX, ' ')
    .replace(/(?:^|\s)\[?\d{1,3}\]?(?=\s|$)/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

  const realWords = withoutNoise.match(/[A-Za-z]{3,}(?:['’-][A-Za-z]+)*/g) ?? [];
  if (realWords.length < 2) {
    return true;
  }

  const eqHits = (text.match(/=/g) ?? []).length;
  if (eqHits >= 2 && realWords.length <= 8) {
    return true;
  }
  if (eqHits >= 1 && realWords.length <= 5 && (options?.lineCount ?? 1) <= 2) {
    return true;
  }

  if (options?.isCentered && (options.lineCount ?? 1) <= 2) {
    if (/[=≠≈≤≥±×÷∑∏∫∂∇∞∈∉→←⇒⇔]/.test(text)) {
      return true;
    }
    if (/\s[+−-]\s/.test(text) && /\b[a-zA-Z]\b/.test(text)) {
      return true;
    }
  }

  const allTokens = withoutNoise.split(/\s+/).filter(Boolean);
  const mathHits = (text.match(MATH_SYMBOL_REGEX) ?? []).length;
  const latexCmdHits = (text.match(/\\[A-Za-z]+/g) ?? []).length;

  if (latexCmdHits >= 2 && realWords.length < 6) {
    return true;
  }

  if (mathHits >= 2) {
    const singleCharOrNum = allTokens.filter((tk) =>
      /^(?:[A-Za-z0-9()[\]{}.,;:+\-*/=^_|<>]+)$/.test(tk) && tk.length <= 2,
    ).length;
    if (realWords.length < 3) return true;
    if (mathHits >= 4 && realWords.length < 6) return true;
    if (allTokens.length > 0 && singleCharOrNum / allTokens.length > 0.55 && realWords.length < 8) {
      return true;
    }
  }

  return false;
}

export async function extractPdfPageParagraphs(
  page: PDFPageProxy,
  pageNumber: number,
): Promise<PdfPageParagraph[]> {
  const viewport = page.getViewport({ scale: 1 });
  const pageW = Math.max(1, viewport.width);
  const pageH = Math.max(1, viewport.height);
  const textContent = await page.getTextContent();

  const styles = (textContent.styles ?? {}) as Record<string, { fontFamily?: string }>;
  const vt = viewport.transform;
  const rawItems: RawPdfItem[] = [];
  for (const raw of textContent.items) {
    if (!('str' in raw) || typeof raw.str !== 'string') continue;
    if (!raw.str.trim()) continue;
    const tx = raw.transform;
    if (!Array.isArray(tx) || tx.length < 6) continue;
    const m0 = (vt[0] ?? 1) * (tx[0] ?? 0) + (vt[2] ?? 0) * (tx[1] ?? 0);
    const m1 = (vt[1] ?? 0) * (tx[0] ?? 0) + (vt[3] ?? 1) * (tx[1] ?? 0);
    if (Math.abs(m1) > Math.abs(m0) * 0.45) continue;
    const fontSize = Math.max(6, Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || raw.height || 10);
    const [vx, vy] = viewport.convertToViewportPoint(tx[4] ?? 0, tx[5] ?? 0);
    const w = Math.max(1, (raw.width || 0) * viewport.scale);
    const top = Math.max(0, vy - fontSize * 0.85);
    const bottom = Math.min(pageH, vy + fontSize * 0.2);
    const left = Math.max(0, vx);
    const right = Math.min(pageW, vx + w);
    if (bottom <= top || right <= left) continue;
    const fontName = 'fontName' in raw && typeof raw.fontName === 'string' ? raw.fontName : '';
    const fontFamily = fontName ? (styles[fontName]?.fontFamily ?? '') : '';
    const isBold = BOLD_FONT_REGEX.test(`${fontName} ${fontFamily}`);
    rawItems.push({ str: raw.str, left, right, top, bottom, fontSize, isBold });
  }

  if (rawItems.length === 0) return [];

  const fontSizes = rawItems.map((i) => i.fontSize).sort((a, b) => a - b);
  const medianFont = fontSizes[Math.floor(fontSizes.length / 2)] ?? 10;
  const gapThreshold = Math.max(11, medianFont * 1.25);
  const segments = buildRowSegments(rawItems, (it) => it.fontSize, gapThreshold);

  const midX = pageW * 0.5;
  const tol = 8;
  const leftSegs: Array<RowBox & { items: RawPdfItem[] }> = [];
  const rightSegs: Array<RowBox & { items: RawPdfItem[] }> = [];
  const spanSegs: Array<RowBox & { items: RawPdfItem[] }> = [];

  for (const seg of segments) {
    if (seg.right <= midX + tol) {
      leftSegs.push(seg);
    } else if (seg.left >= midX - tol) {
      rightSegs.push(seg);
    } else {
      spanSegs.push(seg);
    }
  }

  const isTwoColumn = detectTwoColumnLayout(leftSegs, rightSegs, spanSegs, pageW, pageH, medianFont);

  let rawParas: Array<{
    text: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
    fontSize: number;
    isBold: boolean;
    lineCount: number;
    wrapsToMargin: boolean;
    isCentered: boolean;
  }>;

  if (isTwoColumn) {
    const leftLines = mergeItemsToLines(leftSegs.flatMap((s) => s.items));
    const rightLines = mergeItemsToLines(rightSegs.flatMap((s) => s.items));
    const spanLines = mergeItemsToLines(spanSegs.flatMap((s) => s.items));
    const colTop = Math.min(leftLines[0]!.top, rightLines[0]!.top);
    const colBottom = Math.max(
      leftLines[leftLines.length - 1]!.bottom,
      rightLines[rightLines.length - 1]!.bottom,
    );
    const topBanner = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.bottom <= colTop + 6),
      pageW * 0.85,
      pageW * 0.58,
      0.7,
      medianFont,
    );
    const middleSpan = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.bottom > colTop + 6 && l.top < colBottom - 6),
      pageW * 0.85,
      pageW * 0.58,
      0.7,
      medianFont,
    );
    const bottomBanner = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.top >= colBottom - 6),
      pageW * 0.85,
      pageW * 0.58,
      0.7,
      medianFont,
    );
    const leftParas = groupLinesIntoParagraphs(leftLines, pageW * 0.45, pageW * 0.36, 0.62, medianFont);
    const rightParas = groupLinesIntoParagraphs(rightLines, pageW * 0.45, pageW * 0.36, 0.62, medianFont);
    rawParas = [...topBanner, ...leftParas, ...middleSpan, ...rightParas, ...bottomBanner];
  } else {
    const allLines = mergeItemsToLines(rawItems);
    rawParas = groupLinesIntoParagraphs(allLines, pageW * 0.85, pageW * 0.58, 0.7, medianFont);
  }

  const out: PdfPageParagraph[] = [];
  let seq = 0;
  for (const p of rawParas) {
    const clean = p.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    const topRatio = Math.max(0, Math.min(1, p.top / pageH));
    const isCaption = CAPTION_START_REGEX.test(clean);
    const isFootnote = !isCaption && topRatio >= 0.68 && p.fontSize <= medianFont * 0.92;
    const looksLikeNoiseHeading =
      /^\s*(?:arXiv:\d{4}\.\d{4,5}|(?:Table|Figure|Fig\.|Eq\.|Algorithm)\s+\d+[A-Za-z]?\.?)\s*$/i.test(
        clean,
      ) ||
      /(?:https?|ftp):\/\/\S+|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b/i.test(clean) ||
      /[=+≠≈≤≥∑∏∫]/.test(clean) ||
      (clean.match(MATH_SYMBOL_REGEX) ?? []).length >= 2;
    const hasHeadingWord = /[A-Za-z]{3,}/.test(clean);
    const endsLikeSentence = /[.,;]["'”’)\]]*$/.test(clean);
    const wordCount = (clean.match(/[A-Za-z0-9]+/g) ?? []).length;
    const isLargeHeading = p.fontSize >= medianFont * 1.12 && clean.length <= 160;
    const isStructuredHeading =
      !isFootnote &&
      p.fontSize >= medianFont * 0.96 &&
      !p.wrapsToMargin &&
      p.lineCount <= 2 &&
      !endsLikeSentence &&
      wordCount <= 12 &&
      (SECTION_HEADING_REGEX.test(clean) ||
        COMMON_HEADING_REGEX.test(clean) ||
        (p.isBold && clean.length <= 90 && wordCount <= 10));
    const isHeading =
      !isCaption &&
      !isFootnote &&
      !looksLikeNoiseHeading &&
      hasHeadingWord &&
      (isLargeHeading || isStructuredHeading);

    if (!isHeading) {
      if (isNonProsePdfParagraph(clean, { isCentered: p.isCentered, lineCount: p.lineCount })) {
        continue;
      }
      if (!isEligibleLlmText(clean, { nearProse: true })) {
        continue;
      }
    }
    seq += 1;
    out.push({
      id: `p${pageNumber}-${seq}`,
      pageNumber,
      text: clean,
      topRatio,
      bottomRatio: Math.max(0, Math.min(1, p.bottom / pageH)),
      leftRatio: Math.max(0, Math.min(1, p.left / pageW)),
      rightRatio: Math.max(0, Math.min(1, p.right / pageW)),
      isHeading,
      isCaption,
      isFootnote,
      wrapsToMargin: p.wrapsToMargin,
    });
  }

  return out;
}
