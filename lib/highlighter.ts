import type { MatchWordsResponse } from './messages';

const SKIP_TAGS = new Set([
  'SCRIPT',
  'STYLE',
  'NOSCRIPT',
  'TEXTAREA',
  'INPUT',
  'SELECT',
  'OPTION',
  'CODE',
  'PRE',
  'KBD',
  'SAMP',
  'VAR',
  'SVG',
  'MATH',
  'CANVAS',
  'IFRAME',
  'OBJECT',
  'EMBED',
  'AUDIO',
  'VIDEO',
  'TEMPLATE',
  'HEAD',
  'TITLE',
]);

const SKIP_SELECTOR =
  'code, pre, kbd, samp, textarea, input, select, [contenteditable="true"], [contenteditable=""], .katex, .MathJax, mjx-container, .hljs, .prism, [data-pt-ignore="true"], [data-pt-word], #pt-material-you-host';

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

const WORD_REGEX = /\b([A-Za-z][A-Za-z'-]{1,28})\b/g;
const STYLE_ID = 'pt-highlight-style';

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(103, 80, 164, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function injectHighlightStyles(primaryHex: string, opacity: number): void {
  let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    (document.head ?? document.documentElement).appendChild(styleEl);
  }
  const clamped = Math.max(0.15, Math.min(0.85, opacity));
  const hoverAlpha = Math.min(0.95, clamped + 0.35);
  const bgAlpha = Math.min(0.16, clamped * 0.28);

  styleEl.textContent = `
    .pt-word-mark {
      text-decoration-line: underline;
      text-decoration-style: solid;
      text-decoration-thickness: 1.5px;
      text-underline-offset: 3px;
      text-decoration-color: ${hexToRgba(primaryHex, clamped)};
      border-radius: 4px;
      cursor: help;
      transition: background-color 180ms cubic-bezier(0.2, 0, 0, 1), text-decoration-color 180ms cubic-bezier(0.2, 0, 0, 1);
    }
    .pt-word-mark:hover {
      background-color: ${hexToRgba(primaryHex, bgAlpha)};
      text-decoration-color: ${hexToRgba(primaryHex, hoverAlpha)};
    }
  `;
}

export function removeHighlightStyles(): void {
  document.getElementById(STYLE_ID)?.remove();
}

function isSkippableElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return Boolean(el.closest(SKIP_SELECTOR));
}

function collectTextNodes(root: Node): Text[] {
  const nodes: Text[] = [];
  if (root.nodeType === Node.TEXT_NODE) {
    const parent = root.parentElement;
    if (parent && !isSkippableElement(parent) && root.nodeValue && /[A-Za-z]{2,}/.test(root.nodeValue)) {
      nodes.push(root as Text);
    }
    return nodes;
  }

  if (root.nodeType !== Node.ELEMENT_NODE && root.nodeType !== Node.DOCUMENT_NODE) {
    return nodes;
  }

  if (root.nodeType === Node.ELEMENT_NODE && isSkippableElement(root as Element)) {
    return nodes;
  }

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, {
    acceptNode(node) {
      const parent = node.parentElement;
      if (!parent || isSkippableElement(parent)) {
        return NodeFilter.FILTER_REJECT;
      }
      const val = node.nodeValue;
      if (!val || val.length < 2 || !/[A-Za-z]{2,}/.test(val)) {
        return NodeFilter.FILTER_REJECT;
      }
      return NodeFilter.FILTER_ACCEPT;
    },
  });

  let current = walker.nextNode();
  while (current) {
    nodes.push(current as Text);
    current = walker.nextNode();
  }
  return nodes;
}

export class PageHighlighter {
  private wordCache = new Map<string, string | null>();
  private processedNodes = new WeakSet<Text>();
  private highlightedCount = 0;

  getCount(): number {
    return this.highlightedCount;
  }

  resetCache(): void {
    this.wordCache.clear();
  }

  async highlightRoots(roots: Node[]): Promise<number> {
    const textNodes: Text[] = [];
    for (const root of roots) {
      if (!root.isConnected) continue;
      for (const node of collectTextNodes(root)) {
        if (!this.processedNodes.has(node)) {
          textNodes.push(node);
        }
      }
    }

    if (textNodes.length === 0) return this.highlightedCount;

    const unknownWords = new Set<string>();
    for (const node of textNodes) {
      const text = node.nodeValue ?? '';
      WORD_REGEX.lastIndex = 0;
      let match = WORD_REGEX.exec(text);
      while (match) {
        const matchedWord = match[1];
        if (matchedWord) {
          const lower = matchedWord.toLowerCase();
          if (!this.wordCache.has(lower)) {
            unknownWords.add(lower);
          }
        }
        match = WORD_REGEX.exec(text);
      }
    }

    if (unknownWords.size > 0) {
      const list = Array.from(unknownWords);
      const batchSize = 1500;
      for (let i = 0; i < list.length; i += batchSize) {
        const slice = list.slice(i, i + batchSize);
        const res = (await browser.runtime.sendMessage({
          type: 'MATCH_WORDS',
          words: slice,
        })) as MatchWordsResponse | undefined;

        const matches = res?.matches ?? {};
        for (const w of slice) {
          this.wordCache.set(w, matches[w] ?? null);
        }
      }
    }

    for (const node of textNodes) {
      if (!node.isConnected || this.processedNodes.has(node)) continue;
      this.processedNodes.add(node);
      const text = node.nodeValue ?? '';
      WORD_REGEX.lastIndex = 0;

      const fragment = document.createDocumentFragment();
      let lastIndex = 0;
      let changed = false;

      let match = WORD_REGEX.exec(text);
      while (match) {
        const word = match[1];
        if (word) {
          const lower = word.toLowerCase();
          const lemma = this.wordCache.get(lower);

          if (lemma) {
            if (match.index > lastIndex) {
              fragment.appendChild(document.createTextNode(text.slice(lastIndex, match.index)));
            }
            const span = document.createElement('span');
            span.className = 'pt-word-mark';
            span.dataset.ptWord = word;
            span.dataset.ptLemma = lemma;
            span.textContent = word;
            fragment.appendChild(span);
            lastIndex = match.index + word.length;
            changed = true;
            this.highlightedCount += 1;
          }
        }
        match = WORD_REGEX.exec(text);
      }

      if (changed) {
        if (lastIndex < text.length) {
          fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
        }
        node.parentNode?.replaceChild(fragment, node);
      }
    }

    return this.highlightedCount;
  }

  unmarkLemma(lemma: string): void {
    const lower = lemma.toLowerCase();
    for (const [k, v] of this.wordCache.entries()) {
      if (v === lower || k === lower) {
        this.wordCache.set(k, null);
      }
    }

    const spans = document.querySelectorAll<HTMLSpanElement>(
      `span.pt-word-mark[data-pt-lemma="${CSS.escape(lower)}"]`,
    );
    for (const span of spans) {
      const parent = span.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
      parent.normalize();
      this.highlightedCount = Math.max(0, this.highlightedCount - 1);
    }
  }

  clearAll(): void {
    const spans = document.querySelectorAll<HTMLSpanElement>('span.pt-word-mark');
    for (const span of spans) {
      const parent = span.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
      parent.normalize();
    }
    this.highlightedCount = 0;
    this.processedNodes = new WeakSet<Text>();
  }
}

export function extractSentenceForElement(target: HTMLElement): string {
  let block: HTMLElement | null = target.parentElement;
  while (block && !BLOCK_TAGS.has(block.tagName) && block !== document.body) {
    block = block.parentElement;
  }
  const container = block ?? target.parentElement ?? target;
  const fullText = (container.textContent ?? '').replace(/\s+/g, ' ').trim();
  if (fullText.length <= 260) return fullText;

  const word = target.dataset.ptWord ?? target.textContent ?? '';
  const sentences = fullText.split(/(?<=[.!?。！？])\s+/);
  const lowerWord = word.toLowerCase();

  for (const s of sentences) {
    if (s.toLowerCase().includes(lowerWord)) {
      return s.slice(0, 400);
    }
  }

  const idx = fullText.toLowerCase().indexOf(lowerWord);
  if (idx >= 0) {
    const start = Math.max(0, idx - 140);
    const end = Math.min(fullText.length, idx + 180);
    return fullText.slice(start, end);
  }

  return fullText.slice(0, 320);
}
