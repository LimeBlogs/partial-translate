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

  const midX = layerRect.width * 0.5;
  const tol = 14;
  const leftOnly: Array<Omit<LineItem, 'start' | 'end'>> = [];
  const rightOnly: Array<Omit<LineItem, 'start' | 'end'>> = [];
  const spanning: Array<Omit<LineItem, 'start' | 'end'>> = [];

  for (const item of rawItems) {
    if (item.right <= midX + tol) {
      leftOnly.push(item);
    } else if (item.left >= midX - tol) {
      rightOnly.push(item);
    } else {
      spanning.push(item);
    }
  }

  const sortByVisualOrder = (list: Array<Omit<LineItem, 'start' | 'end'>>) =>
    list.slice().sort((a, b) => {
      if (Math.abs(a.top - b.top) > 5) return a.top - b.top;
      return a.left - b.left;
    });

  let ordered: Array<Omit<LineItem, 'start' | 'end'>>;
  const isTwoColumn =
    leftOnly.length >= 4 &&
    rightOnly.length >= 4 &&
    spanning.length < rawItems.length * 0.55;

  if (isTwoColumn) {
    const sortedLeft = sortByVisualOrder(leftOnly);
    const sortedRight = sortByVisualOrder(rightOnly);
    const colTop = Math.min(sortedLeft[0]!.top, sortedRight[0]!.top);
    const colBottom = Math.max(
      sortedLeft[sortedLeft.length - 1]!.bottom,
      sortedRight[sortedRight.length - 1]!.bottom,
    );
    const topBanner = sortByVisualOrder(spanning.filter((s) => s.bottom <= colTop + 6));
    const bottomBanner = sortByVisualOrder(spanning.filter((s) => s.top >= colBottom - 6));
    const middleSpan = sortByVisualOrder(
      spanning.filter((s) => s.bottom > colTop + 6 && s.top < colBottom - 6),
    );
    ordered = [...topBanner, ...sortedLeft, ...middleSpan, ...sortedRight, ...bottomBanner];
  } else {
    ordered = sortByVisualOrder(rawItems);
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
}

interface VisualLine {
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  fontSize: number;
}

function mergeItemsToLines(items: RawPdfItem[]): VisualLine[] {
  if (items.length === 0) return [];
  const sorted = items.slice().sort((a, b) => {
    const tol = Math.max(3, Math.min(a.fontSize, b.fontSize) * 0.42);
    if (Math.abs(a.top - b.top) > tol) return a.top - b.top;
    return a.left - b.left;
  });

  const groups: RawPdfItem[][] = [];
  for (const item of sorted) {
    const lastGroup = groups[groups.length - 1];
    if (!lastGroup) {
      groups.push([item]);
      continue;
    }
    const ref = lastGroup[0]!;
    const tol = Math.max(3.5, Math.min(ref.fontSize, item.fontSize) * 0.48);
    if (Math.abs(item.top - ref.top) <= tol) {
      lastGroup.push(item);
    } else {
      groups.push([item]);
    }
  }

  const lines: VisualLine[] = [];
  for (const group of groups) {
    group.sort((a, b) => a.left - b.left);
    let text = '';
    let left = Infinity;
    let right = -Infinity;
    let top = Infinity;
    let bottom = -Infinity;
    let maxFont = 0;

    for (let i = 0; i < group.length; i += 1) {
      const it = group[i]!;
      if (i > 0) {
        const prev = group[i - 1]!;
        const gap = it.left - prev.right;
        if (gap > Math.max(1.5, it.fontSize * 0.16) && !text.endsWith(' ') && !it.str.startsWith(' ')) {
          text += ' ';
        }
      }
      text += it.str;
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
    });
  }

  return lines;
}

function groupLinesIntoParagraphs(lines: VisualLine[], colWidth: number): Array<{
  text: string;
  left: number;
  right: number;
  top: number;
  bottom: number;
  fontSize: number;
}> {
  if (lines.length === 0) return [];
  const colLeft = Math.min(...lines.map((l) => l.left));
  const paras: Array<{
    text: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
    fontSize: number;
    lastLine: VisualLine;
  }> = [];

  for (const line of lines) {
    const cur = paras[paras.length - 1];
    if (!cur) {
      paras.push({
        text: line.text,
        left: line.left,
        right: line.right,
        top: line.top,
        bottom: line.bottom,
        fontSize: line.fontSize,
        lastLine: line,
      });
      continue;
    }

    const prev = cur.lastLine;
    const avgHeight = Math.max(8, (prev.bottom - prev.top + (line.bottom - line.top)) / 2);
    const gap = line.top - prev.bottom;
    const fontJump = Math.abs(line.fontSize - prev.fontSize) > Math.max(2, prev.fontSize * 0.18);
    const bigGap = gap > avgHeight * 0.82 || gap < -avgHeight * 0.5;
    const indentedStart =
      line.left - colLeft > avgHeight * 0.85 &&
      /[.!?:"'”’)\]]$/.test(prev.text);
    const prevShortEnd =
      colWidth > 80 &&
      prev.right - prev.left < colWidth * 0.72 &&
      /[.!?]["'”’)\]]*$/.test(prev.text);
    const bulletStart = /^(?:[•·▪◦–—-]|\(?\d{1,2}[.)])\s+/.test(line.text);

    if (fontJump || bigGap || indentedStart || prevShortEnd || bulletStart) {
      paras.push({
        text: line.text,
        left: line.left,
        right: line.right,
        top: line.top,
        bottom: line.bottom,
        fontSize: line.fontSize,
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
    cur.lastLine = line;
  }

  return paras.map(({ lastLine: _ignore, ...rest }) => rest);
}

const PDF_STRIP_NOISE_REGEX =
  /(?:https?|ftp):\/\/\S+|\bwww\.[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)+\S*|\b[A-Za-z0-9-]+(?:\.[A-Za-z0-9-]+)*\.(?:com|org|net|edu|gov|io|ai|dev|app|co|cn|uk|de|jp|fr|me|info)\S*|\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}\b|\b(?:doi:\s*10\.\d{4,9}\/\S+|10\.\d{4,9}\/\S+|arXiv:\d{4}\.\d{4,5}(?:v\d+)?)\b|\[[a-z]{2,4}\.[A-Z]{2,4}\]|\$\$[\s\S]+?\$\$|\\\[[\s\S]+?\\\]|\\\([\s\S]+?\\\)|\\(?:begin|end)\{[^}]+\}|\\[A-Za-z]+\*?(?:\[[^\]]*\])?(?:\{[^{}]*\})?/gi;

const MATH_SYMBOL_REGEX = /[=≠≈≤≥±×÷∑∏∫∂∇∞∈∉⊂⊃∪∩∀∃→←⇒⇔∧∨¬√∝∼≡⊕⊗^_|{}<>]|[\u0370-\u03ff]/g;

function isNonProsePdfParagraph(text: string): boolean {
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

  const rawItems: RawPdfItem[] = [];
  for (const raw of textContent.items) {
    if (!('str' in raw) || typeof raw.str !== 'string') continue;
    if (!raw.str.trim()) continue;
    const tx = raw.transform;
    if (!Array.isArray(tx) || tx.length < 6) continue;
    const fontSize = Math.max(6, Math.hypot(tx[2] ?? 0, tx[3] ?? 0) || raw.height || 10);
    const [vx, vy] = viewport.convertToViewportPoint(tx[4] ?? 0, tx[5] ?? 0);
    const w = Math.max(1, (raw.width || 0) * viewport.scale);
    const top = Math.max(0, vy - fontSize * 0.85);
    const bottom = Math.min(pageH, vy + fontSize * 0.2);
    const left = Math.max(0, vx);
    const right = Math.min(pageW, vx + w);
    if (bottom <= top || right <= left) continue;
    rawItems.push({ str: raw.str, left, right, top, bottom, fontSize });
  }

  if (rawItems.length === 0) return [];

  const midX = pageW * 0.5;
  const tol = 12;
  const leftItems: RawPdfItem[] = [];
  const rightItems: RawPdfItem[] = [];
  const spanItems: RawPdfItem[] = [];

  for (const it of rawItems) {
    if (it.right <= midX + tol) {
      leftItems.push(it);
    } else if (it.left >= midX - tol) {
      rightItems.push(it);
    } else {
      spanItems.push(it);
    }
  }

  const leftLines = mergeItemsToLines(leftItems);
  const rightLines = mergeItemsToLines(rightItems);
  const isTwoColumn =
    leftLines.length >= 4 &&
    rightLines.length >= 4 &&
    spanItems.length < rawItems.length * 0.45;

  const fontSizes = rawItems.map((i) => i.fontSize).sort((a, b) => a - b);
  const medianFont = fontSizes[Math.floor(fontSizes.length / 2)] ?? 10;

  let rawParas: Array<{
    text: string;
    left: number;
    right: number;
    top: number;
    bottom: number;
    fontSize: number;
  }>;

  if (isTwoColumn) {
    const colTop = Math.min(leftLines[0]!.top, rightLines[0]!.top);
    const colBottom = Math.max(
      leftLines[leftLines.length - 1]!.bottom,
      rightLines[rightLines.length - 1]!.bottom,
    );
    const spanLines = mergeItemsToLines(spanItems);
    const topBanner = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.bottom <= colTop + 6),
      pageW * 0.85,
    );
    const middleSpan = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.bottom > colTop + 6 && l.top < colBottom - 6),
      pageW * 0.85,
    );
    const bottomBanner = groupLinesIntoParagraphs(
      spanLines.filter((l) => l.top >= colBottom - 6),
      pageW * 0.85,
    );
    const leftParas = groupLinesIntoParagraphs(leftLines, pageW * 0.45);
    const rightParas = groupLinesIntoParagraphs(rightLines, pageW * 0.45);
    rawParas = [...topBanner, ...leftParas, ...middleSpan, ...rightParas, ...bottomBanner];
  } else {
    const allLines = mergeItemsToLines(rawItems);
    rawParas = groupLinesIntoParagraphs(allLines, pageW * 0.85);
  }

  const out: PdfPageParagraph[] = [];
  let seq = 0;
  for (const p of rawParas) {
    const clean = p.text.replace(/\s+/g, ' ').trim();
    if (!clean) continue;
    if (isNonProsePdfParagraph(clean)) continue;
    const isHeading = p.fontSize >= medianFont * 1.18 && clean.length <= 160;
    if (!isHeading && !isEligibleLlmText(clean, { nearProse: true })) {
      continue;
    }
    if (isHeading && !/[A-Za-z]{2,}/.test(clean)) {
      continue;
    }
    seq += 1;
    out.push({
      id: `p${pageNumber}-${seq}`,
      pageNumber,
      text: clean,
      topRatio: Math.max(0, Math.min(1, p.top / pageH)),
      bottomRatio: Math.max(0, Math.min(1, p.bottom / pageH)),
      leftRatio: Math.max(0, Math.min(1, p.left / pageW)),
      rightRatio: Math.max(0, Math.min(1, p.right / pageW)),
      isHeading,
    });
  }

  return out;
}
