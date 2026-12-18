import type { AnalyzeTextsResponse } from './messages';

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
  'code, pre, kbd, samp, textarea, input, select, [contenteditable="true"], [contenteditable=""], .katex, .MathJax, mjx-container, .hljs, .prism, [data-pt-ignore="true"], [data-pt-word], [data-pt-phrase], #pt-material-you-host';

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
    .pt-word-mark,
    .pt-phrase-mark {
      text-decoration-line: underline;
      text-decoration-thickness: 1.5px;
      text-underline-offset: 3px;
      text-decoration-color: ${hexToRgba(primaryHex, clamped)};
      border-radius: 4px;
      cursor: help;
      transition: background-color 180ms cubic-bezier(0.2, 0, 0, 1), text-decoration-color 180ms cubic-bezier(0.2, 0, 0, 1);
    }
    .pt-word-mark {
      text-decoration-style: solid;
    }
    .pt-phrase-mark {
      text-decoration-style: dashed;
    }
    .pt-word-mark:hover,
    .pt-phrase-mark:hover {
      background-color: ${hexToRgba(primaryHex, bgAlpha)};
      text-decoration-color: ${hexToRgba(primaryHex, hoverAlpha)};
      --pt-ruby-opacity: 1;
    }
    .pt-has-ruby {
      position: relative;
    }
    .pt-ruby-slot {
      position: absolute;
      left: 50%;
      bottom: calc(100% + 1px);
      transform: translateX(-50%);
      pointer-events: none;
      user-select: none;
      line-height: 1;
      white-space: nowrap;
      z-index: 1;
    }
    .pt-ruby-line {
      line-height: 2.05 !important;
      --pt-ruby-opacity: 0.44;
      --pt-ruby-accent: ${primaryHex};
    }
    .pt-ruby-line:hover {
      --pt-ruby-opacity: 0.88;
    }
  `;
}

const RUBY_CONTAINER_TAGS = new Set(['P', 'LI', 'BLOCKQUOTE', 'DD', 'FIGCAPTION']);

const INLINE_RUBY_CSS = `
  :host {
    display: inline-block;
    pointer-events: none;
    user-select: none;
    color: inherit;
    font-family: 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', system-ui, sans-serif;
    font-style: normal;
    font-weight: 400;
    text-decoration: none;
    text-transform: none;
    letter-spacing: 0.01em;
    white-space: nowrap;
  }
  .r {
    display: inline-flex;
    align-items: baseline;
    gap: 2.5px;
    font-size: 10px;
    line-height: 1.1;
    color: inherit;
    opacity: var(--pt-ruby-opacity, 0.44);
    transition: opacity 220ms cubic-bezier(0.2, 0, 0, 1);
    animation: r-in 200ms cubic-bezier(0.05, 0.7, 0.1, 1);
  }
  .p {
    font-size: 9px;
    font-weight: 600;
    color: var(--pt-ruby-accent, currentColor);
    opacity: 0.85;
  }
  @keyframes r-in {
    from {
      opacity: 0;
      transform: translateY(2px);
    }
    to {
      opacity: var(--pt-ruby-opacity, 0.44);
      transform: translateY(0);
    }
  }
`;

const RUBY_SKIP_CHROME_SELECTOR =
  'nav, aside, header, footer, button, [role="navigation"], [role="menu"], [role="menubar"], [role="toolbar"], [role="button"], .Layout-sidebar, .BorderGrid-cell';

export function canAttachInlineRuby(span: HTMLElement): boolean {
  if (!span.isConnected) return false;
  if (span.closest(RUBY_SKIP_CHROME_SELECTOR)) return false;

  const rects = span.getClientRects();
  const rect = rects[0] ?? span.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;

  let cur: HTMLElement | null = span.parentElement;
  let depth = 0;
  while (cur && cur !== document.body && depth < 8) {
    const style = window.getComputedStyle(cur);
    if (style.overflowY === 'hidden' || style.overflowY === 'clip') {
      const box = cur.getBoundingClientRect();
      if (rect.top - box.top < 13) {
        return false;
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }

  const inRubyLine = Boolean(span.closest('.pt-ruby-line'));
  const parentStyle = window.getComputedStyle(span.parentElement ?? span);
  const fontSize = Number.parseFloat(parentStyle.fontSize) || 14;
  const lineHeight = Number.parseFloat(parentStyle.lineHeight);

  if (!inRubyLine) {
    if (!Number.isFinite(lineHeight) || lineHeight - fontSize < 12) {
      return false;
    }
  }

  const probeX = rect.left + rect.width / 2;
  const probeY = rect.top - 7;
  if (probeY < 0 || probeX < 0 || probeX > window.innerWidth) {
    return false;
  }

  const aboveEl = document.elementFromPoint(probeX, probeY);
  if (aboveEl && aboveEl !== span && !aboveEl.contains(span) && !span.contains(aboveEl)) {
    const aboveText = (aboveEl.textContent ?? '').trim();
    if (aboveText.length > 0) {
      return false;
    }
  }

  return true;
}

export function attachInlineRuby(
  span: HTMLElement,
  gloss: { pos: string; gloss: string },
): void {
  if (!canAttachInlineRuby(span)) return;
  let slot = span.querySelector<HTMLSpanElement>(':scope > span.pt-ruby-slot');
  if (!slot) {
    span.classList.add('pt-has-ruby');
    slot = document.createElement('span');
    slot.className = 'pt-ruby-slot';
    slot.setAttribute('data-pt-ignore', 'true');
    slot.setAttribute('aria-hidden', 'true');
    const shadow = slot.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = INLINE_RUBY_CSS;
    shadow.appendChild(style);
    const wrap = document.createElement('span');
    wrap.className = 'r';
    if (gloss.pos) {
      const posEl = document.createElement('span');
      posEl.className = 'p';
      posEl.textContent = gloss.pos;
      wrap.appendChild(posEl);
    }
    const textEl = document.createElement('span');
    textEl.textContent = gloss.gloss;
    wrap.appendChild(textEl);
    shadow.appendChild(wrap);
    span.appendChild(slot);
  }
}

export function clearAllInlineRubies(): void {
  const slots = document.querySelectorAll('span.pt-ruby-slot');
  for (const slot of slots) {
    slot.remove();
  }
  const hosts = document.querySelectorAll('.pt-has-ruby');
  for (const host of hosts) {
    host.classList.remove('pt-has-ruby');
  }
}

export function syncRubyLineSpacing(enabled: boolean): void {
  if (!enabled) {
    clearAllInlineRubies();
    const existing = document.querySelectorAll('.pt-ruby-line');
    for (const el of existing) {
      el.classList.remove('pt-ruby-line');
    }
    return;
  }

  const marks = document.querySelectorAll<HTMLElement>('span.pt-word-mark, span.pt-phrase-mark');
  for (const mark of marks) {
    let cur: HTMLElement | null = mark.parentElement;
    while (cur && cur !== document.body) {
      if (RUBY_CONTAINER_TAGS.has(cur.tagName)) {
        cur.classList.add('pt-ruby-line');
        break;
      }
      cur = cur.parentElement;
    }
  }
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
  private processedNodes = new WeakSet<Text>();
  private highlightedCount = 0;
  private phraseCount = 0;

  getCount(): number {
    return this.highlightedCount;
  }

  getPhraseCount(): number {
    return this.phraseCount;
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

    const batchSize = 180;
    for (let offset = 0; offset < textNodes.length; offset += batchSize) {
      const batchNodes = textNodes.slice(offset, offset + batchSize);
      const texts = batchNodes.map((n) => n.nodeValue ?? '');

      const res = (await browser.runtime.sendMessage({
        type: 'ANALYZE_TEXTS',
        texts,
      })) as AnalyzeTextsResponse | undefined;

      const allSpans = res?.spans ?? [];

      for (let i = 0; i < batchNodes.length; i += 1) {
        const node = batchNodes[i];
        const spans = allSpans[i];
        if (!node || !node.isConnected || this.processedNodes.has(node)) continue;
        this.processedNodes.add(node);

        if (!spans || spans.length === 0) continue;
        const text = node.nodeValue ?? '';
        const fragment = document.createDocumentFragment();
        let lastIndex = 0;
        let changed = false;

        for (const item of spans) {
          if (item.start < lastIndex || item.end > text.length || item.start >= item.end) {
            continue;
          }
          if (item.start > lastIndex) {
            fragment.appendChild(document.createTextNode(text.slice(lastIndex, item.start)));
          }
          const sliceText = text.slice(item.start, item.end);
          const span = document.createElement('span');
          if (item.kind === 'phrase') {
            span.className = 'pt-phrase-mark';
            span.dataset.ptPhrase = item.id;
            this.phraseCount += 1;
          } else {
            span.className = 'pt-word-mark';
            span.dataset.ptWord = sliceText;
            span.dataset.ptLemma = item.id;
            this.highlightedCount += 1;
          }
          span.textContent = sliceText;
          fragment.appendChild(span);
          lastIndex = item.end;
          changed = true;
        }

        if (changed) {
          if (lastIndex < text.length) {
            fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
          }
          node.parentNode?.replaceChild(fragment, node);
        }
      }
    }

    return this.highlightedCount;
  }

  unmarkLemma(lemma: string): void {
    const lower = lemma.toLowerCase();
    const spans = document.querySelectorAll<HTMLSpanElement>(
      `span.pt-word-mark[data-pt-lemma="${CSS.escape(lower)}"]`,
    );
    for (const span of spans) {
      const parent = span.parentNode;
      if (!parent) continue;
      span.querySelector(':scope > span.pt-ruby-slot')?.remove();
      parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
      parent.normalize();
      this.highlightedCount = Math.max(0, this.highlightedCount - 1);
    }
  }

  unmarkPhrase(key: string): void {
    const lower = key.toLowerCase();
    const spans = document.querySelectorAll<HTMLSpanElement>(
      `span.pt-phrase-mark[data-pt-phrase="${CSS.escape(lower)}"]`,
    );
    for (const span of spans) {
      const parent = span.parentNode;
      if (!parent) continue;
      span.querySelector(':scope > span.pt-ruby-slot')?.remove();
      parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
      parent.normalize();
      this.phraseCount = Math.max(0, this.phraseCount - 1);
    }
  }

  clearAll(): void {
    clearAllInlineRubies();
    const spans = document.querySelectorAll<HTMLSpanElement>(
      'span.pt-word-mark, span.pt-phrase-mark',
    );
    for (const span of spans) {
      const parent = span.parentNode;
      if (!parent) continue;
      parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
      parent.normalize();
    }
    this.highlightedCount = 0;
    this.phraseCount = 0;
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

  const targetText = target.dataset.ptWord ?? target.textContent ?? '';
  const sentences = fullText.split(/(?<=[.!?。！？])\s+/);
  const lowerTarget = targetText.toLowerCase();

  for (const s of sentences) {
    if (s.toLowerCase().includes(lowerTarget)) {
      return s.slice(0, 400);
    }
  }

  const idx = fullText.toLowerCase().indexOf(lowerTarget);
  if (idx >= 0) {
    const start = Math.max(0, idx - 140);
    const end = Math.min(fullText.length, idx + 180);
    return fullText.slice(start, end);
  }

  return fullText.slice(0, 320);
}
