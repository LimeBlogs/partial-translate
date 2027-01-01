import type { LlmSentenceAnchor } from './llm-page-scanner';

const LLM_STYLE_ID = 'pt-llm-ruby-style';
let llmRubySheet: CSSStyleSheet | null = null;
let llmShadowSheet: CSSStyleSheet | null = null;

export function injectLlmRubyStyles(_primaryHex: string): void {
  const pageCss = `
    [data-pt-llm-block] {
      --pt-llm-ruby-opacity: 0.44;
    }
    [data-pt-llm-block]:hover {
      --pt-llm-ruby-opacity: 0.88;
    }
    pt-llm-ruby {
      display: block;
      width: 100%;
      margin: 0.24em 0 0.04em 0;
      padding: 0;
      color: inherit;
      font-size: inherit;
      text-align: inherit;
      text-indent: 0 !important;
      text-decoration: none !important;
      font-style: normal !important;
      font-weight: 400 !important;
      line-height: 1.25 !important;
      user-select: text;
      animation: pt-llm-ruby-in 220ms cubic-bezier(0.2, 0, 0, 1) both;
    }
    pt-llm-ruby[data-state='empty'],
    pt-llm-ruby[data-hidden='true'] {
      display: none !important;
    }
    @keyframes pt-llm-ruby-in {
      from {
        opacity: 0;
        transform: translateY(2px);
      }
      to {
        opacity: 1;
        transform: translateY(0);
      }
    }
  `;

  const shadowCss = `
    :host {
      display: block;
      color: inherit;
      font-size: inherit;
      font-family: 'Segoe UI', 'Microsoft YaHei UI', 'PingFang SC', 'Noto Sans SC', system-ui, sans-serif;
      font-style: normal;
      font-weight: 400;
      text-decoration: none;
      text-transform: none;
      letter-spacing: 0.01em;
      line-height: 1.3;
      text-align: inherit;
    }
    .pt-llm-line {
      display: block;
      font-size: clamp(10.5px, 0.58em, 20px);
      line-height: 1.32;
      color: inherit;
      opacity: var(--pt-llm-ruby-opacity, 0.44);
      word-break: break-word;
      transition: opacity 200ms cubic-bezier(0.2, 0, 0, 1);
    }
    .pt-llm-line:hover {
      opacity: 1;
    }
  `;

  if (typeof CSSStyleSheet === 'function' && 'adoptedStyleSheets' in document) {
    try {
      if (!llmRubySheet) {
        llmRubySheet = new CSSStyleSheet();
        document.adoptedStyleSheets = [...document.adoptedStyleSheets, llmRubySheet];
      }
      llmRubySheet.replaceSync(pageCss);
    } catch {
      let styleEl = document.getElementById(LLM_STYLE_ID) as HTMLStyleElement | null;
      if (!styleEl) {
        styleEl = document.createElement('style');
        styleEl.id = LLM_STYLE_ID;
        (document.head || document.documentElement).appendChild(styleEl);
      }
      styleEl.textContent = pageCss;
    }
    try {
      if (!llmShadowSheet) {
        llmShadowSheet = new CSSStyleSheet();
      }
      llmShadowSheet.replaceSync(shadowCss);
    } catch {
      llmShadowSheet = null;
    }
    return;
  }

  let styleEl = document.getElementById(LLM_STYLE_ID) as HTMLStyleElement | null;
  if (!styleEl) {
    styleEl = document.createElement('style');
    styleEl.id = LLM_STYLE_ID;
    (document.head || document.documentElement).appendChild(styleEl);
  }
  styleEl.textContent = pageCss;
}

export class LlmSentenceRenderer {
  private nodes = new Map<string, HTMLElement>();
  private touchedParents = new Set<HTMLElement>();
  private hidden = false;

  mountPlaceholders(anchors: LlmSentenceAnchor[]): void {
    const byParagraph = new Map<string, LlmSentenceAnchor[]>();
    for (const anchor of anchors) {
      if (this.nodes.has(anchor.id)) continue;
      const list = byParagraph.get(anchor.paragraphId) ?? [];
      list.push(anchor);
      byParagraph.set(anchor.paragraphId, list);
    }

    for (const list of byParagraph.values()) {
      list.sort((a, b) => b.start - a.start);
      for (const anchor of list) {
        const node = this.insertPlaceholder(anchor);
        if (node) {
          this.nodes.set(anchor.id, node);
          this.touchedParents.add(anchor.element);
        }
      }
    }
  }

  private insertPlaceholder(anchor: LlmSentenceAnchor): HTMLElement | null {
    const textNode = anchor.startNode;
    if (!textNode.isConnected) return null;
    const parent = textNode.parentNode;
    if (!parent) return null;

    const el = document.createElement('pt-llm-ruby');
    el.setAttribute('data-pt-ignore', 'true');
    el.setAttribute('data-pt-llm-sid', anchor.id);
    el.setAttribute('data-state', 'empty');
    if (this.hidden) {
      el.setAttribute('data-hidden', 'true');
    }

    const offset = Math.max(0, Math.min(anchor.startOffset, textNode.nodeValue?.length ?? 0));
    const leadingText = (textNode.nodeValue ?? '').slice(0, offset);
    try {
      if (offset === 0 || leadingText.trim().length === 0) {
        let target: Node = textNode;
        while (
          target.parentElement &&
          target.parentElement !== anchor.element &&
          target.parentElement.firstChild === target &&
          target.parentElement.tagName !== 'P' &&
          target.parentElement.tagName !== 'LI'
        ) {
          target = target.parentElement;
        }
        target.parentNode?.insertBefore(el, target);
      } else {
        const after = textNode.splitText(offset);
        parent.insertBefore(el, after);
      }
      return el;
    } catch {
      return null;
    }
  }

  renderTranslation(sentenceId: string, translation: string): void {
    const el = this.nodes.get(sentenceId);
    if (!el || !el.isConnected) return;
    const clean = translation.trim();
    if (!clean) return;

    let shadow = el.shadowRoot;
    if (!shadow) {
      try {
        shadow = el.attachShadow({ mode: 'open' });
      } catch {
        shadow = null;
      }
    }

    if (shadow) {
      if (llmShadowSheet && 'adoptedStyleSheets' in shadow) {
        shadow.adoptedStyleSheets = [llmShadowSheet];
      } else if (!shadow.querySelector('style')) {
        const st = document.createElement('style');
        st.textContent =
          ':host{display:block;color:inherit;font-size:inherit;text-align:inherit;font-family:"Segoe UI","Microsoft YaHei UI","PingFang SC",system-ui,sans-serif;font-style:normal;font-weight:400;line-height:1.3;}.pt-llm-line{display:block;font-size:clamp(10.5px,0.58em,20px);line-height:1.32;color:inherit;opacity:var(--pt-llm-ruby-opacity,0.44);word-break:break-word;transition:opacity 200ms cubic-bezier(0.2,0,0,1);}.pt-llm-line:hover{opacity:1;}';
        shadow.appendChild(st);
      }
      let span = shadow.querySelector<HTMLSpanElement>('.pt-llm-line');
      if (!span) {
        span = document.createElement('span');
        span.className = 'pt-llm-line';
        shadow.appendChild(span);
      }
      span.textContent = clean;
    } else {
      el.textContent = clean;
    }

    el.setAttribute('data-state', 'done');
    if (this.hidden) {
      el.setAttribute('data-hidden', 'true');
    } else {
      el.removeAttribute('data-hidden');
    }
  }

  setHidden(hidden: boolean): void {
    this.hidden = hidden;
    for (const el of this.nodes.values()) {
      if (!el.isConnected) continue;
      if (hidden) {
        el.setAttribute('data-hidden', 'true');
      } else {
        el.removeAttribute('data-hidden');
      }
    }
  }

  isHidden(): boolean {
    return this.hidden;
  }

  clearAll(): void {
    for (const el of this.nodes.values()) {
      if (el.isConnected) {
        el.remove();
      }
    }
    this.nodes.clear();
    for (const parent of this.touchedParents) {
      if (parent.isConnected) {
        parent.normalize();
      }
    }
    this.touchedParents.clear();
    this.hidden = false;
  }
}
