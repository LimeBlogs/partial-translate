import phraseRules from '../data/phrase-rules.json';
import type { AnalyzeTextsResponse } from './messages';
import type { RubyRenderMode } from './types';

const COMMON_FUNCTION_WORDS = new Set<string>(phraseRules.commonFunctionWords);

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
  'code, pre, kbd, samp, textarea, input, select, [contenteditable="true"], [contenteditable=""], [role="textbox"], [role="searchbox"], [role="combobox"], [aria-placeholder], .public-DraftEditorPlaceholder-root, .ql-container, .CodeMirror, .cm-editor, .monaco-editor, .katex, .MathJax, mjx-container, .hljs, .prism, [data-pt-ignore="true"], [data-pt-llm-block], [data-pt-word], [data-pt-phrase], #pt-material-you-host';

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
let highlightSheet: CSSStyleSheet | null = null;
let inlineRubySheet: CSSStyleSheet | null = null;

function hexToRgba(hex: string, alpha: number): string {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return `rgba(11, 87, 208, ${alpha})`;
  const r = Number.parseInt(clean.slice(0, 2), 16);
  const g = Number.parseInt(clean.slice(2, 4), 16);
  const b = Number.parseInt(clean.slice(4, 6), 16);
  return `rgba(${r}, ${g}, ${b}, ${alpha})`;
}

export function injectHighlightStyles(primaryHex: string, opacity: number): void {
  const clamped = Math.max(0.15, Math.min(0.85, opacity));
  const hoverAlpha = Math.min(0.95, clamped + 0.35);
  const bgAlpha = Math.min(0.16, clamped * 0.28);

  const cssText = `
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
      bottom: calc(100% - 1px);
      transform: translateX(-50%);
      pointer-events: none;
      user-select: none;
      line-height: 1 !important;
      white-space: nowrap;
      z-index: 1;
      transition: opacity 200ms cubic-bezier(0.2, 0, 0, 1);
    }
    pt-ruby.pt-ruby-slot {
      display: inline-flex;
      align-items: baseline;
      gap: 0.24em;
      color: inherit;
      font-family: 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', system-ui, sans-serif;
      font-size: clamp(9.5px, 0.58em, 20px);
      font-style: normal;
      font-weight: 400;
      text-decoration: none;
      text-transform: none;
      letter-spacing: 0.01em;
      line-height: 1.1 !important;
      opacity: var(--pt-ruby-opacity, 0.44);
    }
    pt-ruby.pt-ruby-slot[data-pt-pos]::before {
      content: attr(data-pt-pos);
      font-size: 0.88em;
      font-weight: 600;
      color: var(--pt-ruby-accent, currentColor);
      opacity: 0.85;
    }
    pt-ruby.pt-ruby-slot::after {
      content: attr(data-pt-gloss);
    }
    .pt-ruby-collided > .pt-ruby-slot {
      opacity: 0;
    }
    .pt-ruby-collided:hover > .pt-ruby-slot {
      opacity: 1;
      z-index: 3;
    }
    .pt-ruby-line:has(.pt-ruby-collided:hover) .pt-has-ruby:not(:hover) > .pt-ruby-slot {
      opacity: 0.12;
    }
    .pt-ruby-line {
      line-height: 2.25 !important;
      --pt-ruby-opacity: 0.44;
      --pt-ruby-accent: ${primaryHex};
    }
    .pt-ruby-line span:not(.pt-ruby-slot),
    .pt-ruby-line a {
      line-height: 2.25 !important;
    }
    .pt-ruby-line:hover {
      --pt-ruby-opacity: 0.88;
    }
    .pt-word-mark.pt-focus-dim,
    .pt-phrase-mark.pt-focus-dim {
      text-decoration-color: transparent !important;
      --pt-ruby-opacity: 0 !important;
    }
    .pt-word-mark.pt-focus-target,
    .pt-phrase-mark.pt-focus-target {
      background-color: ${hexToRgba(primaryHex, bgAlpha)};
      text-decoration-color: ${hexToRgba(primaryHex, hoverAlpha)};
      --pt-ruby-opacity: 1 !important;
    }
  `;

  try {
    if ('adoptedStyleSheets' in document && typeof CSSStyleSheet === 'function') {
      if (!highlightSheet) {
        highlightSheet = new CSSStyleSheet();
      }
      highlightSheet.replaceSync(cssText);
      if (!document.adoptedStyleSheets.includes(highlightSheet)) {
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, highlightSheet];
      }
      document.getElementById(STYLE_ID)?.remove();
      return;
    }
  } catch {
    highlightSheet = null;
  }

  let styleEl = document.getElementById(STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = STYLE_ID;
    (document.head ?? document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = cssText;
}

const RUBY_CONTAINER_TAGS = new Set([
  'P',
  'LI',
  'BLOCKQUOTE',
  'DD',
  'FIGCAPTION',
  'TD',
  'H1',
  'H2',
  'H3',
  'H4',
  'H5',
  'H6',
]);
const RUBY_BOUNDARY_TAGS = new Set(['ARTICLE', 'SECTION', 'MAIN', 'BODY', 'HTML', 'FORM', 'TABLE']);
const RUBY_LAYOUT_CHILD_SELECTOR =
  'nav, header, aside, footer, article, section, main, [role="navigation"], [role="menu"]';

const RUBY_SKIP_CHROME_SELECTOR =
  'nav, aside, header, footer, button, [role="navigation"], [role="menu"], [role="menubar"], [role="toolbar"], [role="button"], .Layout-sidebar, .BorderGrid-cell';

function getRubyTopHeadroom(span: HTMLElement, rect: DOMRect): number {
  let minHeadroom = Number.POSITIVE_INFINITY;
  let cur: HTMLElement | null = span.parentElement;
  let depth = 0;
  while (cur && cur !== document.body && depth < 6) {
    const style = window.getComputedStyle(cur);
    if (
      style.overflowY === 'hidden' ||
      style.overflowY === 'clip' ||
      style.overflowY === 'auto' ||
      style.overflowY === 'scroll'
    ) {
      const box = cur.getBoundingClientRect();
      if (box.height > 0) {
        const headroom = rect.top - box.top;
        if (headroom < minHeadroom) {
          minHeadroom = headroom;
        }
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }
  return minHeadroom;
}

function findRubyContainer(span: HTMLElement): HTMLElement | null {
  if (span.closest(RUBY_SKIP_CHROME_SELECTOR)) return null;
  let cur: HTMLElement | null = span.parentElement;
  let fallbackDiv: HTMLElement | null = null;
  let depth = 0;
  while (cur && depth < 4) {
    if (RUBY_BOUNDARY_TAGS.has(cur.tagName) || cur.matches(RUBY_SKIP_CHROME_SELECTOR)) {
      break;
    }
    if (RUBY_CONTAINER_TAGS.has(cur.tagName)) {
      return cur;
    }
    if (!fallbackDiv && cur.tagName === 'DIV') {
      const style = window.getComputedStyle(cur);
      if (
        style.overflowY !== 'hidden' &&
        style.overflowY !== 'clip' &&
        style.position !== 'absolute' &&
        style.position !== 'fixed' &&
        !cur.querySelector(RUBY_LAYOUT_CHILD_SELECTOR)
      ) {
        fallbackDiv = cur;
      }
    }
    cur = cur.parentElement;
    depth += 1;
  }
  return fallbackDiv;
}

const pendingCollisionContainers = new Set<HTMLElement>();
let collisionRafId: number | null = null;

function resolveRubyCollisionsInContainer(container: HTMLElement): void {
  if (!container.isConnected) return;
  const hosts = Array.from(container.querySelectorAll<HTMLElement>('span.pt-has-ruby'));
  if (hosts.length <= 1) {
    for (const h of hosts) h.classList.remove('pt-ruby-collided');
    return;
  }

  interface RubyBox {
    host: HTMLElement;
    left: number;
    right: number;
    top: number;
    height: number;
    priority: number;
  }

  const boxes: RubyBox[] = [];
  for (const host of hosts) {
    const slot = host.querySelector<HTMLElement>(':scope > .pt-ruby-slot');
    if (!slot) continue;
    const slotRect = slot.getBoundingClientRect();
    if (slotRect.width === 0 || slotRect.height === 0) continue;
    const hostRect = host.getBoundingClientRect();
    const isPhrase = Boolean(host.dataset.ptPhrase);
    const wordText = (host.dataset.ptWord ?? host.textContent ?? '').trim().toLowerCase();
    let priority = Math.min(16, wordText.length) * 3;
    if (isPhrase) priority += 100;
    if (!COMMON_FUNCTION_WORDS.has(wordText)) priority += 50;
    if (hostRect.width >= slotRect.width) priority += 12;
    boxes.push({
      host,
      left: slotRect.left,
      right: slotRect.right,
      top: slotRect.top,
      height: slotRect.height,
      priority,
    });
  }

  const lines: RubyBox[][] = [];
  for (const box of boxes) {
    let placed = false;
    for (const line of lines) {
      const first = line[0];
      const tolerance = Math.max(10, box.height * 0.85);
      if (first && Math.abs(box.top - first.top) < tolerance) {
        line.push(box);
        placed = true;
        break;
      }
    }
    if (!placed) {
      lines.push([box]);
    }
  }

  for (const line of lines) {
    line.sort((a, b) => b.priority - a.priority || a.left - b.left);
    const accepted: Array<{ left: number; right: number }> = [];
    for (const item of line) {
      const paddedLeft = item.left - 4;
      const paddedRight = item.right + 4;
      let overlaps = false;
      for (const acc of accepted) {
        if (paddedLeft < acc.right && paddedRight > acc.left) {
          overlaps = true;
          break;
        }
      }
      if (overlaps) {
        item.host.classList.add('pt-ruby-collided');
      } else {
        item.host.classList.remove('pt-ruby-collided');
        accepted.push({ left: item.left, right: item.right });
      }
    }
  }
}

function scheduleRubyCollisionCheck(container: HTMLElement | null): void {
  if (!container) return;
  pendingCollisionContainers.add(container);
  if (collisionRafId !== null) return;
  collisionRafId = window.requestAnimationFrame(() => {
    collisionRafId = null;
    const batch = Array.from(pendingCollisionContainers);
    pendingCollisionContainers.clear();
    for (const el of batch) {
      resolveRubyCollisionsInContainer(el);
    }
  });
}

function computeRubyFontSize(baseFontSize: number): number {
  return Math.max(9.5, Math.min(20, baseFontSize * 0.58));
}

export function canAttachInlineRuby(span: HTMLElement): boolean {
  if (!span.isConnected) return false;
  if (span.closest(RUBY_SKIP_CHROME_SELECTOR)) return false;

  if (!span.dataset.ptPhrase) {
    const rawWord = (span.dataset.ptWord ?? span.textContent ?? '').trim().toLowerCase();
    if (rawWord.length <= 3 && COMMON_FUNCTION_WORDS.has(rawWord)) {
      return false;
    }
  }

  const rects = span.getClientRects();
  const rect = rects[0] ?? span.getBoundingClientRect();
  if (rect.width === 0 || rect.height === 0) return false;

  const parentStyle = window.getComputedStyle(span.parentElement ?? span);
  if (parentStyle.pointerEvents === 'none') return false;
  const fontSize = Number.parseFloat(parentStyle.fontSize) || 14;
  const rubySize = computeRubyFontSize(fontSize);
  const lineHeight = Number.parseFloat(parentStyle.lineHeight);
  const container = findRubyContainer(span);

  const rawHeadroom = getRubyTopHeadroom(span, rect);
  let effectiveHeadroom = rawHeadroom;
  if (container && !container.classList.contains('pt-ruby-line')) {
    const currentLh = Number.isFinite(lineHeight) ? lineHeight : fontSize * 1.4;
    effectiveHeadroom += Math.max(0, (fontSize * 2.25 - currentLh) / 2);
  }
  if (effectiveHeadroom < rubySize * 0.72) {
    return false;
  }

  if (!container) {
    if (Number.isFinite(lineHeight) && lineHeight - fontSize < rubySize * 0.85) {
      return false;
    }
  }

  return true;
}

const SHADOW_RUBY_CSS = `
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
    gap: 0.24em;
    font-size: clamp(9.5px, 0.58em, 20px);
    line-height: 1.1;
    color: inherit;
    opacity: var(--pt-ruby-opacity, 0.44);
    transition: opacity 220ms cubic-bezier(0.2, 0, 0, 1);
    animation: r-in 200ms cubic-bezier(0.05, 0.7, 0.1, 1);
  }
  .p {
    font-size: 0.88em;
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

export function attachInlineRuby(
  span: HTMLElement,
  gloss: { pos: string; gloss: string },
  renderMode: RubyRenderMode = 'shadow',
): void {
  if (!canAttachInlineRuby(span)) return;
  const container = findRubyContainer(span);
  if (container) {
    container.classList.add('pt-ruby-line');
  }
  const parentFontSize =
    Number.parseFloat(window.getComputedStyle(span.parentElement ?? span).fontSize) || 14;
  const rubySize = computeRubyFontSize(parentFontSize);
  const rects = span.getClientRects();
  const rect = rects[0] ?? span.getBoundingClientRect();
  const headroom = getRubyTopHeadroom(span, rect);
  let slot = span.querySelector<HTMLElement>(':scope > .pt-ruby-slot');
  if (!slot) {
    span.classList.add('pt-has-ruby');
    if (renderMode === 'shadow') {
      slot = document.createElement('span');
      slot.className = 'pt-ruby-slot';
      if (headroom < rubySize * 1.12) {
        slot.style.bottom = 'calc(100% - 0.25em)';
      }
      slot.setAttribute('data-pt-ignore', 'true');
      slot.setAttribute('aria-hidden', 'true');
      const shadow = slot.attachShadow({ mode: 'open' });
      let appliedAdopted = false;
      try {
        if ('adoptedStyleSheets' in shadow && typeof CSSStyleSheet === 'function') {
          if (!inlineRubySheet) {
            inlineRubySheet = new CSSStyleSheet();
            inlineRubySheet.replaceSync(SHADOW_RUBY_CSS);
          }
          shadow.adoptedStyleSheets = [inlineRubySheet];
          appliedAdopted = true;
        }
      } catch {
        appliedAdopted = false;
      }
      if (!appliedAdopted) {
        const style = document.createElement('style');
        style.textContent = SHADOW_RUBY_CSS;
        shadow.appendChild(style);
      }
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
    } else {
      slot = document.createElement('pt-ruby');
      slot.className = 'pt-ruby-slot';
      if (headroom < rubySize * 1.12) {
        slot.style.bottom = 'calc(100% - 0.25em)';
      }
      slot.setAttribute('data-pt-ignore', 'true');
      slot.setAttribute('aria-hidden', 'true');
      if (gloss.pos) {
        slot.setAttribute('data-pt-pos', gloss.pos);
      }
      slot.setAttribute('data-pt-gloss', gloss.gloss);
    }
    span.appendChild(slot);
  }
  scheduleRubyCollisionCheck(container ?? span.parentElement);
}

export function clearAllInlineRubies(): void {
  if (collisionRafId !== null) {
    window.cancelAnimationFrame(collisionRafId);
    collisionRafId = null;
  }
  pendingCollisionContainers.clear();
  const slots = document.querySelectorAll('.pt-ruby-slot');
  for (const slot of slots) {
    slot.remove();
  }
  const hosts = document.querySelectorAll('.pt-has-ruby, .pt-ruby-collided');
  for (const host of hosts) {
    host.classList.remove('pt-has-ruby', 'pt-ruby-collided');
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

  const existing = document.querySelectorAll('.pt-ruby-line');
  for (const el of existing) {
    if (!el.querySelector('.pt-has-ruby')) {
      el.classList.remove('pt-ruby-line');
    }
  }
}

let currentFocusSpan: HTMLElement | null = null;
let currentFocusDimmed: HTMLElement[] = [];

function hasSentenceBreakBetween(leftEl: HTMLElement, rightEl: HTMLElement): boolean {
  try {
    const range = document.createRange();
    range.setStartAfter(leftEl);
    range.setEndBefore(rightEl);
    const raw = range.toString();
    if (/[\r\n]/.test(raw)) return true;
    const norm = raw.replace(/\s+/g, ' ');
    for (let i = 0; i < norm.length; i += 1) {
      if (isSentenceBoundary(norm, i)) return true;
    }
    return false;
  } catch {
    return true;
  }
}

function collectSameSentenceMarks(span: HTMLElement): HTMLElement[] {
  let block: HTMLElement | null = span.parentElement;
  while (block && !BLOCK_TAGS.has(block.tagName) && block !== document.body) {
    block = block.parentElement;
  }
  const container = block ?? span.parentElement;
  if (!container) return [];

  const allMarks = Array.from(
    container.querySelectorAll<HTMLElement>('span.pt-word-mark, span.pt-phrase-mark'),
  );
  const idx = allMarks.indexOf(span);
  if (idx === -1) return [];

  const siblings: HTMLElement[] = [];

  for (let i = idx - 1; i >= 0; i -= 1) {
    const prev = allMarks[i];
    const next = allMarks[i + 1];
    if (!prev || !next) break;
    if (hasSentenceBreakBetween(prev, next)) break;
    siblings.push(prev);
  }

  for (let i = idx + 1; i < allMarks.length; i += 1) {
    const prev = allMarks[i - 1];
    const next = allMarks[i];
    if (!prev || !next) break;
    if (hasSentenceBreakBetween(prev, next)) break;
    siblings.push(next);
  }

  return siblings;
}

export function setFocusTarget(span: HTMLElement | null): void {
  if (currentFocusSpan === span) return;
  if (currentFocusSpan) {
    currentFocusSpan.classList.remove('pt-focus-target');
    currentFocusSpan = null;
  }
  for (const el of currentFocusDimmed) {
    el.classList.remove('pt-focus-dim');
  }
  currentFocusDimmed = [];

  if (span && span.isConnected) {
    currentFocusSpan = span;
    span.classList.add('pt-focus-target');
    const sameSentence = collectSameSentenceMarks(span);
    for (const el of sameSentence) {
      el.classList.add('pt-focus-dim');
    }
    currentFocusDimmed = sameSentence;
  }
}

export function removeHighlightStyles(): void {
  setFocusTarget(null);
  if (highlightSheet && 'adoptedStyleSheets' in document) {
    document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== highlightSheet);
  }
  document.getElementById(STYLE_ID)?.remove();
}

function isSkippableElement(el: Element | null): boolean {
  if (!el) return true;
  if (SKIP_TAGS.has(el.tagName)) return true;
  if ((el as HTMLElement).isContentEditable) return true;
  return Boolean(el.closest(SKIP_SELECTOR));
}

function getSurroundingTextInBlock(
  textNode: Text,
  maxChars = 48,
): { before: string; after: string } {
  let block: HTMLElement | null = textNode.parentElement;
  while (block && !BLOCK_TAGS.has(block.tagName) && block !== document.body) {
    block = block.parentElement;
  }
  const root = block ?? textNode.parentElement;
  if (!root) return { before: '', after: '' };

  const walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  walker.currentNode = textNode;
  let before = '';
  while (before.length < maxChars) {
    const prev = walker.previousNode();
    if (!prev) break;
    const val = prev.nodeValue ?? '';
    if (!val) continue;
    before = val + before;
    if (/[.!?;:\n\r。！？；]/.test(val)) break;
  }
  if (before.length > maxChars) {
    before = before.slice(before.length - maxChars);
  }

  walker.currentNode = textNode;
  let after = '';
  while (after.length < maxChars) {
    const next = walker.nextNode();
    if (!next) break;
    const val = next.nodeValue ?? '';
    if (!val) continue;
    after += val;
    if (/[.!?;:\n\r。！？；]/.test(val)) break;
  }
  if (after.length > maxChars) {
    after = after.slice(0, maxChars);
  }

  return { before, after };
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
  private protectedContainers = new WeakSet<Node>();
  private mutatingDomDepth = 0;
  private highlightedCount = 0;
  private phraseCount = 0;

  isMutatingDom(): boolean {
    return this.mutatingDomDepth > 0;
  }

  runDomMutation<T>(fn: () => T): T {
    this.mutatingDomDepth += 1;
    try {
      return fn();
    } finally {
      queueMicrotask(() => {
        this.mutatingDomDepth = Math.max(0, this.mutatingDomDepth - 1);
      });
    }
  }

  protectContainer(node: Node): void {
    this.protectedContainers.add(node);
  }

  isInsideProtectedContainer(node: Node | null): boolean {
    let cur: Node | null = node;
    while (cur && cur !== document.body && cur !== document.documentElement) {
      if (this.protectedContainers.has(cur)) return true;
      cur = cur.parentNode;
    }
    return false;
  }

  getCount(): number {
    return this.highlightedCount;
  }

  getPhraseCount(): number {
    return this.phraseCount;
  }

  async highlightRoots(
    roots: Node[],
    onMarksCreated?: (marks: HTMLElement[]) => void,
  ): Promise<number> {
    const textNodes: Text[] = [];
    for (const root of roots) {
      if (!root.isConnected || this.isInsideProtectedContainer(root)) continue;
      for (const node of collectTextNodes(root)) {
        if (!this.processedNodes.has(node) && !this.isInsideProtectedContainer(node)) {
          textNodes.push(node);
        }
      }
    }

    if (textNodes.length === 0) return this.highlightedCount;

    const batchSize = 180;
    for (let offset = 0; offset < textNodes.length; offset += batchSize) {
      const batchNodes = textNodes.slice(offset, offset + batchSize);
      const texts = batchNodes.map((n) => n.nodeValue ?? '');
      const contexts = batchNodes.map((n) => getSurroundingTextInBlock(n));

      const res = (await browser.runtime.sendMessage({
        type: 'ANALYZE_TEXTS',
        texts,
        contexts,
        hostname: window.location.hostname,
      })) as AnalyzeTextsResponse | undefined;

      const allSpans = res?.spans ?? [];
      const createdMarks: HTMLElement[] = [];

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
        const nodeMarks: HTMLElement[] = [];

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
          nodeMarks.push(span);
          lastIndex = item.end;
          changed = true;
        }

        if (changed) {
          if (lastIndex < text.length) {
            fragment.appendChild(document.createTextNode(text.slice(lastIndex)));
          }
          if (!this.isInsideProtectedContainer(node)) {
            this.runDomMutation(() => {
              node.parentNode?.replaceChild(fragment, node);
              for (const m of nodeMarks) createdMarks.push(m);
            });
          }
        }
      }

      if (onMarksCreated && createdMarks.length > 0) {
        onMarksCreated(createdMarks);
      }
    }

    return this.highlightedCount;
  }

  unmarkLemma(lemma: string): void {
    const lower = lemma.toLowerCase();
    const spans = document.querySelectorAll<HTMLSpanElement>(
      `span.pt-word-mark[data-pt-lemma="${CSS.escape(lower)}"]`,
    );
    this.runDomMutation(() => {
      for (const span of spans) {
        const parent = span.parentNode;
        if (!parent) continue;
        span.querySelector(':scope > .pt-ruby-slot')?.remove();
        parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
        parent.normalize();
        this.highlightedCount = Math.max(0, this.highlightedCount - 1);
      }
    });
  }

  unmarkPhrase(key: string): void {
    const lower = key.toLowerCase();
    const spans = document.querySelectorAll<HTMLSpanElement>(
      `span.pt-phrase-mark[data-pt-phrase="${CSS.escape(lower)}"]`,
    );
    this.runDomMutation(() => {
      for (const span of spans) {
        const parent = span.parentNode;
        if (!parent) continue;
        span.querySelector(':scope > .pt-ruby-slot')?.remove();
        parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
        parent.normalize();
        this.phraseCount = Math.max(0, this.phraseCount - 1);
      }
    });
  }

  unmarkInsideElement(root: HTMLElement): void {
    const spans = root.querySelectorAll<HTMLSpanElement>(
      'span.pt-word-mark, span.pt-phrase-mark',
    );
    this.runDomMutation(() => {
      for (const span of spans) {
        const parent = span.parentNode;
        if (!parent) continue;
        const isPhrase = span.classList.contains('pt-phrase-mark');
        span.querySelector(':scope > .pt-ruby-slot')?.remove();
        parent.replaceChild(document.createTextNode(span.textContent ?? ''), span);
        parent.normalize();
        if (isPhrase) {
          this.phraseCount = Math.max(0, this.phraseCount - 1);
        } else {
          this.highlightedCount = Math.max(0, this.highlightedCount - 1);
        }
      }
      root.classList.remove('pt-ruby-line');
      for (const sub of root.querySelectorAll<HTMLElement>('.pt-ruby-line')) {
        sub.classList.remove('pt-ruby-line');
      }
      const ancestorRubyLine = root.parentElement?.closest<HTMLElement>('.pt-ruby-line');
      if (ancestorRubyLine && !ancestorRubyLine.querySelector('.pt-has-ruby')) {
        ancestorRubyLine.classList.remove('pt-ruby-line');
      }
    });
  }

  releaseElements(roots: HTMLElement[]): void {
    for (const root of roots) {
      if (!root.isConnected) continue;
      this.protectedContainers.delete(root);
      let cur: Node | null = root.parentNode;
      while (cur && cur !== document.body && cur !== document.documentElement) {
        this.protectedContainers.delete(cur);
        cur = cur.parentNode;
      }
      const walker = document.createTreeWalker(
        root,
        NodeFilter.SHOW_TEXT | NodeFilter.SHOW_ELEMENT,
      );
      let node = walker.nextNode();
      while (node) {
        if (node.nodeType === Node.TEXT_NODE) {
          this.processedNodes.delete(node as Text);
        } else if (node.nodeType === Node.ELEMENT_NODE) {
          this.protectedContainers.delete(node);
        }
        node = walker.nextNode();
      }
    }
  }

  clearAll(): void {
    this.runDomMutation(() => {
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
    });
    this.highlightedCount = 0;
    this.phraseCount = 0;
    this.processedNodes = new WeakSet<Text>();
    this.protectedContainers = new WeakSet<Node>();
  }
}

const ABBREV_REGEX =
  /\b(?:Mr|Mrs|Ms|Dr|Prof|Sr|Jr|St|vs|etc|e\.g|i\.e|Fig|No|Inc|Ltd|Co|U\.S|U\.K|[A-Z])$/;

function isSentenceBoundary(text: string, dotIdx: number): boolean {
  const ch = text[dotIdx];
  if (!ch) return false;
  if (ch === '!' || ch === '?' || ch === '。' || ch === '！' || ch === '？' || ch === '\n') {
    return true;
  }
  if (ch !== '.') return false;
  const prev = text[dotIdx - 1] ?? '';
  const next = text[dotIdx + 1] ?? '';
  if (/\d/.test(prev) && /\d/.test(next)) return false;
  if (next && !/[\s"'”’)\]]/.test(next)) return false;
  const prefix = text.slice(Math.max(0, dotIdx - 12), dotIdx);
  if (ABBREV_REGEX.test(prefix)) return false;
  return true;
}

export interface SentenceContext {
  sentence: string;
  charOffset: number;
}

export function extractSentenceContextForElement(target: HTMLElement): SentenceContext {
  let block: HTMLElement | null = target.parentElement;
  while (block && !BLOCK_TAGS.has(block.tagName) && block !== document.body) {
    block = block.parentElement;
  }
  const container = block ?? target.parentElement ?? target;

  let beforeRaw = '';
  try {
    const range = document.createRange();
    range.selectNodeContents(container);
    range.setEndBefore(target);
    beforeRaw = range.toString();
  } catch {
    beforeRaw = '';
  }

  const targetText = (target.dataset.ptWord ?? target.textContent ?? '').replace(/\s+/g, ' ').trim();
  const fullRaw = container.textContent ?? '';
  const beforeNorm = beforeRaw.replace(/\s+/g, ' ');
  const fullNorm = fullRaw.replace(/\s+/g, ' ').trim();

  if (!fullNorm) {
    return { sentence: targetText, charOffset: 0 };
  }

  const approxOffset = Math.max(0, Math.min(fullNorm.length, beforeNorm.trimStart().length));
  let targetStart = fullNorm.toLowerCase().indexOf(targetText.toLowerCase(), Math.max(0, approxOffset - 4));
  if (targetStart < 0 || Math.abs(targetStart - approxOffset) > 40) {
    targetStart = approxOffset;
  }

  let sentStart = 0;
  for (let i = targetStart - 1; i >= 0; i -= 1) {
    if (isSentenceBoundary(fullNorm, i)) {
      sentStart = i + 1;
      break;
    }
  }
  while (sentStart < targetStart && /\s/.test(fullNorm[sentStart] ?? '')) {
    sentStart += 1;
  }

  let sentEnd = fullNorm.length;
  for (let i = targetStart + targetText.length; i < fullNorm.length; i += 1) {
    if (isSentenceBoundary(fullNorm, i)) {
      sentEnd = i + 1;
      break;
    }
  }

  let sentence = fullNorm.slice(sentStart, sentEnd).trim();
  let charOffset = Math.max(0, targetStart - sentStart);

  if (sentence.length > 480) {
    const sliceStart = Math.max(0, charOffset - 200);
    const sliceEnd = Math.min(sentence.length, charOffset + 240);
    sentence = sentence.slice(sliceStart, sliceEnd);
    charOffset = charOffset - sliceStart;
  }

  return { sentence, charOffset };
}

export function extractSentenceForElement(target: HTMLElement): string {
  return extractSentenceContextForElement(target).sentence;
}
