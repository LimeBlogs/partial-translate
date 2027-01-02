import { splitIntoSentenceSpans } from '../../lib/llm-page-scanner';
import type { SelectionTranslationContext } from '../../lib/selection-context';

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
