import { createRoot, type Root } from 'react-dom/client';
import { BIG_BANG_CSS, BigBangCard, type BigBangState } from '../components/BigBangCard';
import { HOVER_CARD_CSS, HoverCard, type AnchorRect } from '../components/HoverCard';
import { QUICK_SEARCH_CSS, QuickSearchModal } from '../components/QuickSearchModal';
import { detectPageDomain } from '../lib/domain';
import { collectActiveGlossaryTerms, loadGlossaries } from '../lib/glossary';
import {
  attachInlineRuby,
  canAttachInlineRuby,
  extractSentenceContextForElement,
  injectHighlightStyles,
  PageHighlighter,
  removeHighlightStyles,
  setFocusTarget,
  syncRubyLineSpacing,
} from '../lib/highlighter';
import {
  generateM3Tokens,
  resolveIsDark,
  tokensToCssVars,
} from '../lib/material-you';
import type {
  AnalyzeSentencePosResponse,
  ExplodeSelectionResponse,
  LookupBingWebResponse,
  LookupContextResponse,
  LookupPhraseResponse,
  LookupRubyBatchResponse,
  PageStatusResponse,
  RubyBatchItem,
  SearchDictionaryResponse,
  TabRequest,
} from '../lib/messages';
import { extractPageAccentColor } from '../lib/page-color';
import { getSettings, isHostBlacklisted, onSettingsChanged } from '../lib/storage';
import {
  DOMAIN_LABELS,
  type DomainId,
  type ExplodeChip,
  type LookupResult,
  type QuickSearchItem,
  type QuickSearchShortcut,
  type RubyGloss,
  type SentencePosResult,
  type SentencePosToken,
  type UserSettings,
} from '../lib/types';

function extractSentenceForSelection(range: Range, selectedText: string): string {
  const cleanSelected = selectedText.replace(/\s+/g, ' ').trim();
  if (cleanSelected.length >= 160 && /[.!?]/.test(cleanSelected)) {
    return cleanSelected.slice(0, 600);
  }
  const containerNode =
    range.commonAncestorContainer.nodeType === Node.ELEMENT_NODE
      ? (range.commonAncestorContainer as HTMLElement)
      : range.commonAncestorContainer.parentElement;
  if (!containerNode) return cleanSelected.slice(0, 600);

  let block: HTMLElement | null = containerNode;
  const blockTags = new Set([
    'P', 'LI', 'TD', 'TH', 'BLOCKQUOTE', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6',
    'ARTICLE', 'SECTION', 'DIV', 'DD', 'DT', 'FIGCAPTION',
  ]);
  while (block && !blockTags.has(block.tagName) && block !== document.body) {
    block = block.parentElement;
  }
  const fullText = ((block ?? containerNode).textContent ?? '').replace(/\s+/g, ' ').trim();
  if (!fullText) return cleanSelected.slice(0, 600);
  if (fullText.length <= 420) return fullText;

  const sentences = fullText.split(/(?<=[.!?。！？])\s+/);
  const lowerSel = cleanSelected.toLowerCase();
  for (const s of sentences) {
    if (s.toLowerCase().includes(lowerSel)) {
      return s.slice(0, 500);
    }
  }

  const idx = fullText.toLowerCase().indexOf(lowerSel);
  if (idx >= 0) {
    const start = Math.max(0, idx - 160);
    const end = Math.min(fullText.length, idx + cleanSelected.length + 160);
    return fullText.slice(start, end);
  }

  return cleanSelected.slice(0, 500);
}

export default defineContentScript({
  matches: ['http://*/*', 'https://*/*'],
  runAt: 'document_idle',
  main() {
    if (window.top !== window.self) return;

    const highlighter = new PageHighlighter();
    let settings: UserSettings | null = null;
    let currentDomain: DomainId = 'general';
    let detectedPageColor: string | null = null;
    let observer: MutationObserver | null = null;
    let pendingNodes = new Set<Node>();
    let mutationTimer: number | null = null;

    let shadowHost: HTMLDivElement | null = null;
    let shadowRootRef: ShadowRoot | null = null;
    let overlayBaseSheet: CSSStyleSheet | null = null;
    let overlayThemeSheet: CSSStyleSheet | null = null;
    let reactRoot: Root | null = null;
    let currentThemeVars: Record<string, string> = {};

    let cardVisible = false;
    let cardLoading = false;
    let cardAnchor: AnchorRect | null = null;
    let cardResult: LookupResult | null = null;
    let activeSpan: HTMLElement | null = null;
    let hoveredSpan: HTMLElement | null = null;
    let showTimer: number | null = null;
    let hideTimer: number | null = null;
    let lookupSeq = 0;
    let cardOpenSeq = 0;
    let hoverResultCache = new WeakMap<HTMLElement, LookupResult>();

    let selectionText = '';
    let selectionContextSentence = '';
    let bigBangSentence = '';
    let bigBangSeq = 0;
    let bingSeq = 0;
    let isPointerDown = false;
    let quickSearchOpen = false;
    let quickSearchRestoreFocus: HTMLElement | null = null;
    let bigBang: BigBangState = {
      mode: 'idle',
      anchor: null,
      chips: [],
      activeChipId: null,
      subWord: null,
      detailLoading: false,
      detail: null,
      bingStatus: 'idle',
      bingData: null,
    };

    let rubyObserver: IntersectionObserver | null = null;
    let rubyObservedSpans = new WeakSet<HTMLElement>();
    let rubyGlossMap = new WeakMap<HTMLElement, RubyGloss>();
    let rubyPendingSpans = new WeakSet<HTMLElement>();
    const rubyQueue = new Set<HTMLElement>();
    const rubySpanIds = new WeakMap<HTMLElement, string>();
    let rubyIdCounter = 0;
    let rubyBatchTimer: number | null = null;
    let sentenceHoverCache = new Map<string, LookupResult>();
    let activeSentenceHover: {
      token: SentencePosToken;
      sentence: string;
      rect: AnchorRect;
    } | null = null;

    function getActiveSeedColor(s: UserSettings): string {
      if (s.colorSource === 'page' && detectedPageColor) {
        return detectedPageColor;
      }
      return s.seedColor;
    }

    function ensureOverlay(): void {
      if (!shadowHost) {
        shadowHost = document.createElement('pt-overlay-root') as HTMLDivElement;
        shadowHost.id = 'pt-material-you-host';
        shadowHost.setAttribute('data-pt-ignore', 'true');
        shadowHost.style.setProperty('position', 'fixed', 'important');
        shadowHost.style.setProperty('inset', '0', 'important');
        shadowHost.style.setProperty('width', '100vw', 'important');
        shadowHost.style.setProperty('height', '100vh', 'important');
        shadowHost.style.setProperty('pointer-events', 'none', 'important');
        shadowHost.style.setProperty('z-index', '2147483647', 'important');
        shadowHost.style.setProperty('overflow', 'visible', 'important');
        shadowHost.style.setProperty('display', 'block', 'important');
        shadowHost.style.setProperty('margin', '0', 'important');
        shadowHost.style.setProperty('padding', '0', 'important');
        shadowHost.style.setProperty('border', '0', 'important');
        shadowHost.style.setProperty('transform', 'none', 'important');
        shadowHost.style.setProperty('visibility', 'visible', 'important');
        shadowHost.style.setProperty('opacity', '1', 'important');
        shadowRootRef = shadowHost.attachShadow({ mode: 'open' });

        let appliedAdopted = false;
        try {
          if ('adoptedStyleSheets' in shadowRootRef && typeof CSSStyleSheet === 'function') {
            overlayBaseSheet = new CSSStyleSheet();
            overlayBaseSheet.replaceSync(`${HOVER_CARD_CSS}\n${BIG_BANG_CSS}\n${QUICK_SEARCH_CSS}`);
            overlayThemeSheet = new CSSStyleSheet();
            shadowRootRef.adoptedStyleSheets = [overlayBaseSheet, overlayThemeSheet];
            appliedAdopted = true;
          }
        } catch {
          appliedAdopted = false;
        }

        if (!appliedAdopted) {
          const style = document.createElement('style');
          style.textContent = `${HOVER_CARD_CSS}\n${BIG_BANG_CSS}\n${QUICK_SEARCH_CSS}`;
          shadowRootRef.appendChild(style);
        }

        const mount = document.createElement('div');
        shadowRootRef.appendChild(mount);
        (document.documentElement ?? document.body).appendChild(shadowHost);
        reactRoot = createRoot(mount);
      } else if (!shadowHost.isConnected) {
        (document.documentElement ?? document.body).appendChild(shadowHost);
      }

      if (shadowHost && settings) {
        const seed = getActiveSeedColor(settings);
        const tokens = generateM3Tokens(seed, resolveIsDark(settings.themeMode));
        currentThemeVars = tokensToCssVars(tokens);
        if (overlayThemeSheet) {
          const decls = Object.entries(currentThemeVars)
            .map(([k, v]) => `${k}: ${v};`)
            .join('\n');
          overlayThemeSheet.replaceSync(`:host { ${decls} }`);
        }
        injectHighlightStyles(tokens.primary, settings.underlineOpacity);
        renderOverlay();
      }
    }

    function getRubySpanId(span: HTMLElement): string {
      let id = rubySpanIds.get(span);
      if (!id) {
        rubyIdCounter += 1;
        id = `r-${rubyIdCounter}`;
        rubySpanIds.set(span, id);
      }
      return id;
    }

    function flushRubyQueue(): void {
      if (rubyQueue.size === 0 || !settings?.rubyMode || !settings.enabled) {
        rubyQueue.clear();
        return;
      }
      const batchSpans = Array.from(rubyQueue).filter((s) => s.isConnected);
      rubyQueue.clear();
      if (batchSpans.length === 0) return;

      const items: RubyBatchItem[] = [];
      const idToSpan = new Map<string, HTMLElement>();

      for (const span of batchSpans) {
        const cached = rubyGlossMap.get(span);
        if (cached) {
          attachInlineRuby(span, cached, settings.rubyRenderMode);
          continue;
        }
        if (rubyPendingSpans.has(span)) continue;
        rubyPendingSpans.add(span);
        const id = getRubySpanId(span);
        idToSpan.set(id, span);
        const phraseKey = span.dataset.ptPhrase;
        const kind = phraseKey ? 'phrase' : 'word';
        const key = phraseKey ?? span.dataset.ptLemma ?? (span.textContent ?? '').toLowerCase();
        const ctx = extractSentenceContextForElement(span);
        items.push({
          id,
          kind,
          text: span.dataset.ptWord ?? span.textContent ?? '',
          key,
          sentence: ctx.sentence,
          charOffset: ctx.charOffset,
        });
      }

      if (items.length === 0) return;

      void browser.runtime
        .sendMessage({
          type: 'LOOKUP_RUBY_BATCH',
          domain: currentDomain,
          hostname: window.location.hostname,
          items,
        })
        .then((raw) => {
          const res = raw as LookupRubyBatchResponse | undefined;
          const results = res?.results ?? {};
          for (const [id, span] of idToSpan.entries()) {
            rubyPendingSpans.delete(span);
            const found = results[id];
            if (found) {
              rubyGlossMap.set(span, found);
              if (settings?.rubyMode && settings.enabled) {
                attachInlineRuby(span, found, settings.rubyRenderMode);
              }
            }
          }
        })
        .catch(() => {
          for (const span of idToSpan.values()) {
            rubyPendingSpans.delete(span);
          }
        });
    }

    function queueSpanForRuby(span: HTMLElement): void {
      if (!canAttachInlineRuby(span)) return;
      const cached = rubyGlossMap.get(span);
      if (cached) {
        attachInlineRuby(span, cached, settings?.rubyRenderMode ?? 'shadow');
        return;
      }
      if (rubyPendingSpans.has(span)) return;
      rubyQueue.add(span);
      if (rubyBatchTimer !== null) {
        window.clearTimeout(rubyBatchTimer);
      }
      rubyBatchTimer = window.setTimeout(() => {
        rubyBatchTimer = null;
        flushRubyQueue();
      }, 50);
    }

    function ensureRubyObserver(): void {
      if (rubyObserver) return;
      rubyObserver = new IntersectionObserver(
        (entries) => {
          for (const entry of entries) {
            const span = entry.target as HTMLElement;
            if (!span.isConnected) {
              rubyObserver?.unobserve(span);
              rubyQueue.delete(span);
              continue;
            }
            if (entry.isIntersecting) {
              rubyObserver?.unobserve(span);
              queueSpanForRuby(span);
            }
          }
        },
        { rootMargin: '160px 0px' },
      );
    }

    function observeMarksForRuby(marks: Iterable<HTMLElement>): void {
      if (!settings?.rubyMode || !settings.enabled) return;
      ensureRubyObserver();
      for (const mark of marks) {
        if (!mark.isConnected || rubyObservedSpans.has(mark)) continue;
        rubyObservedSpans.add(mark);
        rubyObserver?.observe(mark);
      }
    }

    function observeAllMarksForRuby(): void {
      if (!settings?.rubyMode || !settings.enabled) return;
      const marks = document.querySelectorAll<HTMLElement>(
        'span.pt-word-mark, span.pt-phrase-mark',
      );
      observeMarksForRuby(marks);
    }

    function releaseRemovedMarks(node: Node): void {
      if (node.nodeType !== Node.ELEMENT_NODE) return;
      const el = node as HTMLElement;
      if (el.classList.contains('pt-word-mark') || el.classList.contains('pt-phrase-mark')) {
        rubyObserver?.unobserve(el);
        rubyQueue.delete(el);
        if (activeSpan === el) hideHoverCardNow();
        if (hoveredSpan === el) hoveredSpan = null;
        return;
      }
      if (!rubyObserver && rubyQueue.size === 0) return;
      const marks = el.querySelectorAll<HTMLElement>('span.pt-word-mark, span.pt-phrase-mark');
      for (const mark of marks) {
        rubyObserver?.unobserve(mark);
        rubyQueue.delete(mark);
        if (activeSpan === mark) hideHoverCardNow();
        if (hoveredSpan === mark) hoveredSpan = null;
      }
    }

    function stopRubyMode(): void {
      if (rubyObserver) {
        rubyObserver.disconnect();
        rubyObserver = null;
      }
      if (rubyBatchTimer !== null) {
        window.clearTimeout(rubyBatchTimer);
        rubyBatchTimer = null;
      }
      rubyObservedSpans = new WeakSet<HTMLElement>();
      rubyPendingSpans = new WeakSet<HTMLElement>();
      rubyQueue.clear();
      syncRubyLineSpacing(false);
    }

    function closeBigBang(): void {
      if (bigBang.mode === 'idle') return;
      bingSeq += 1;
      bigBang = {
        mode: 'idle',
        anchor: null,
        chips: [],
        activeChipId: null,
        subWord: null,
        detailLoading: false,
        detail: null,
        bingStatus: 'idle',
        bingData: null,
      };
      renderOverlay();
    }

    async function loadBingWeb(word: string): Promise<void> {
      if (!settings?.bingWebEnabled || bigBang.mode !== 'exploded') return;
      const seq = ++bingSeq;
      bigBang = {
        ...bigBang,
        bingStatus: 'loading',
        bingData: null,
      };
      renderOverlay();

      try {
        const res = (await browser.runtime.sendMessage({
          type: 'LOOKUP_BING_WEB',
          word,
        })) as LookupBingWebResponse | undefined;
        if (seq !== bingSeq || bigBang.mode !== 'exploded') return;
        if (!res || !res.ok) {
          bigBang = { ...bigBang, bingStatus: 'error', bingData: null };
        } else {
          bigBang = { ...bigBang, bingStatus: 'done', bingData: res.data };
        }
      } catch {
        if (seq !== bingSeq || bigBang.mode !== 'exploded') return;
        bigBang = { ...bigBang, bingStatus: 'error', bingData: null };
      }
      renderOverlay();
    }

    async function loadChipDetail(chip: ExplodeChip): Promise<void> {
      const seq = ++bigBangSeq;
      bingSeq += 1;
      bigBang = {
        ...bigBang,
        activeChipId: chip.id,
        subWord: null,
        detailLoading: true,
        bingStatus: 'idle',
        bingData: null,
      };
      renderOverlay();

      let res: LookupResult | null = null;
      if (chip.kind === 'phrase') {
        res = (await browser.runtime.sendMessage({
          type: 'LOOKUP_PHRASE',
          key: chip.lookupKey,
          matchedText: chip.text,
          sentence: bigBangSentence,
          domain: currentDomain,
          hostname: window.location.hostname,
        })) as LookupPhraseResponse;
      } else {
        res = (await browser.runtime.sendMessage({
          type: 'LOOKUP_CONTEXT',
          word: chip.text,
          lemma: chip.lookupKey,
          sentence: bigBangSentence,
          domain: currentDomain,
          hostname: window.location.hostname,
        })) as LookupContextResponse;
      }

      if (seq !== bigBangSeq || bigBang.mode !== 'exploded') return;
      bigBang = {
        ...bigBang,
        detailLoading: false,
        detail: res,
      };
      renderOverlay();
    }

    async function loadSubWordDetail(word: string): Promise<void> {
      const seq = ++bigBangSeq;
      bingSeq += 1;
      bigBang = {
        ...bigBang,
        subWord: word,
        detailLoading: true,
        bingStatus: 'idle',
        bingData: null,
      };
      renderOverlay();

      const res = (await browser.runtime.sendMessage({
        type: 'LOOKUP_CONTEXT',
        word,
        lemma: word.toLowerCase(),
        sentence: bigBangSentence,
        domain: currentDomain,
        hostname: window.location.hostname,
      })) as LookupContextResponse;

      if (seq !== bigBangSeq || bigBang.mode !== 'exploded') return;
      bigBang = {
        ...bigBang,
        detailLoading: false,
        detail: res,
      };
      renderOverlay();
    }

    async function handleTriggerExplode(): Promise<void> {
      if (!selectionText || bigBang.mode !== 'trigger') return;
      window.getSelection()?.removeAllRanges();
      cardVisible = false;
      bigBang = {
        ...bigBang,
        mode: 'exploded',
        detailLoading: true,
      };
      renderOverlay();

      const res = (await browser.runtime.sendMessage({
        type: 'EXPLODE_SELECTION',
        text: selectionText,
        hostname: window.location.hostname,
      })) as ExplodeSelectionResponse;

      if (bigBang.mode !== 'exploded') return;

      bigBangSentence = selectionContextSentence || res.cleanedText;
      const chips = res.chips;
      const initialChip =
        chips.find((c) => c.kind === 'phrase') ??
        chips.find((c) => c.isTarget) ??
        chips.find((c) => c.hasDict && !c.isCommon) ??
        chips.find((c) => c.hasDict) ??
        chips[0] ??
        null;

      bigBang = {
        mode: 'exploded',
        anchor: bigBang.anchor,
        chips,
        activeChipId: initialChip?.id ?? null,
        subWord: null,
        detailLoading: Boolean(initialChip),
        detail: null,
        bingStatus: 'idle',
        bingData: null,
      };
      renderOverlay();

      if (initialChip) {
        void loadChipDetail(initialChip);
      }
    }

    async function runQuickSearch(query: string): Promise<QuickSearchItem[]> {
      const res = (await browser.runtime.sendMessage({
        type: 'SEARCH_DICTIONARY',
        query,
        hostname: window.location.hostname,
      })) as SearchDictionaryResponse | undefined;
      return res?.items ?? [];
    }

    async function runAnalyzeSentencePos(sentence: string): Promise<SentencePosResult> {
      const res = (await browser.runtime.sendMessage({
        type: 'ANALYZE_SENTENCE_POS',
        sentence,
        hostname: window.location.hostname,
      })) as AnalyzeSentencePosResponse | undefined;
      return res ?? { sentence, tokens: [] };
    }

    async function openCardForSentenceWord(
      token: SentencePosToken,
      sentence: string,
      rect: AnchorRect,
      replayMotion = true,
    ): Promise<void> {
      if (!quickSearchOpen) return;
      ensureOverlay();
      if (replayMotion) {
        cardOpenSeq += 1;
      }
      activeSpan = null;
      activeSentenceHover = { token, sentence, rect };
      const cacheKey = `${sentence}\0${token.start}\0${token.text}`;
      const cached = sentenceHoverCache.get(cacheKey);
      if (cached) {
        cardAnchor = rect;
        cardResult = cached;
        cardLoading = false;
        cardVisible = true;
        renderOverlay();
        return;
      }

      const seq = ++lookupSeq;
      let skeletonTimer: number | null = window.setTimeout(() => {
        skeletonTimer = null;
        if (seq !== lookupSeq || !quickSearchOpen) return;
        cardAnchor = rect;
        cardResult = null;
        cardLoading = true;
        cardVisible = true;
        renderOverlay();
      }, 60);

      try {
        const result = (await browser.runtime.sendMessage({
          type: 'LOOKUP_CONTEXT',
          word: token.text,
          lemma: token.lemma ?? token.text.toLowerCase(),
          sentence,
          charOffset: token.start,
          domain: currentDomain,
          hostname: window.location.hostname,
        })) as LookupContextResponse;

        if (skeletonTimer !== null) {
          window.clearTimeout(skeletonTimer);
          skeletonTimer = null;
        }
        if (seq !== lookupSeq || !quickSearchOpen) return;
        if (!result) {
          cardVisible = false;
          cardLoading = false;
          renderOverlay();
          return;
        }
        if (sentenceHoverCache.size >= 80) {
          const oldest = sentenceHoverCache.keys().next().value;
          if (oldest !== undefined) sentenceHoverCache.delete(oldest);
        }
        sentenceHoverCache.set(cacheKey, result);
        cardAnchor = rect;
        cardResult = result;
        cardLoading = false;
        cardVisible = true;
        renderOverlay();
      } catch {
        if (skeletonTimer !== null) {
          window.clearTimeout(skeletonTimer);
          skeletonTimer = null;
        }
        if (seq === lookupSeq) {
          cardVisible = false;
          cardLoading = false;
          renderOverlay();
        }
      }
    }

    function handleHoverSentenceWord(
      token: SentencePosToken,
      sentence: string,
      rect: AnchorRect,
    ): void {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      const delay = Math.min(settings?.hoverDelayMs ?? 120, 140);
      if (delay <= 0) {
        void openCardForSentenceWord(token, sentence, rect);
      } else {
        showTimer = window.setTimeout(() => {
          showTimer = null;
          void openCardForSentenceWord(token, sentence, rect);
        }, delay);
      }
    }

    function handleLeaveSentenceWord(): void {
      if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (cardVisible || activeSentenceHover) {
        scheduleHide();
      }
    }

    function openQuickSearch(): void {
      if (quickSearchOpen) return;
      ensureOverlay();
      hideHoverCardNow();
      closeBigBang();
      const active = document.activeElement;
      quickSearchRestoreFocus =
        active instanceof HTMLElement && active !== document.body ? active : null;
      quickSearchOpen = true;
      renderOverlay();
    }

    function closeQuickSearch(): void {
      if (!quickSearchOpen) return;
      quickSearchOpen = false;
      activeSentenceHover = null;
      hideHoverCardNow();
      renderOverlay();
      const restore = quickSearchRestoreFocus;
      quickSearchRestoreFocus = null;
      if (restore && restore.isConnected) {
        restore.focus({ preventScroll: true });
      }
    }

    function toggleQuickSearch(): void {
      if (quickSearchOpen) {
        closeQuickSearch();
      } else {
        openQuickSearch();
      }
    }

    function matchesQuickSearchShortcut(
      event: KeyboardEvent,
      shortcut: QuickSearchShortcut,
    ): boolean {
      const isSpace = event.code === 'Space' || event.key === ' ';
      switch (shortcut) {
        case 'ctrl-space':
          return (
            event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && isSpace
          );
        case 'alt-space':
          return (
            event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && isSpace
          );
        case 'ctrl-shift-k':
          return event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'KeyK';
        case 'alt-q':
          return event.altKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyQ';
      }
    }

    function renderOverlay(): void {
      if (!reactRoot) return;
      const hostRect = shadowHost?.getBoundingClientRect();
      const hostOffset = hostRect
        ? { x: hostRect.left, y: hostRect.top }
        : { x: 0, y: 0 };
      reactRoot.render(
        <>
          <QuickSearchModal
            open={quickSearchOpen}
            themeVars={currentThemeVars}
            onSearch={runQuickSearch}
            onAnalyzeSentencePos={runAnalyzeSentencePos}
            onHoverSentenceWord={handleHoverSentenceWord}
            onLeaveSentenceWord={handleLeaveSentenceWord}
            onClose={closeQuickSearch}
          />
          <HoverCard
            visible={cardVisible && bigBang.mode !== 'exploded'}
            loading={cardLoading}
            cardKey={cardOpenSeq}
            anchor={cardAnchor}
            hostOffset={hostOffset}
            result={cardResult}
            themeVars={currentThemeVars}
            animationStyle={settings?.cardAnimation ?? 'fade'}
            strictHoverOnly={Boolean(
              !quickSearchOpen && settings?.strictHoverOnly && settings.cardTrigger !== 'click',
            )}
            onMouseEnter={() => {
              if (hideTimer !== null) {
                window.clearTimeout(hideTimer);
                hideTimer = null;
              }
            }}
            onMouseLeave={() => {
              if (quickSearchOpen || settings?.cardTrigger !== 'click') {
                scheduleHide();
              }
            }}
            onMarkKnown={(id, kind) => {
              cardVisible = false;
              setFocusTarget(null);
              renderOverlay();
              if (kind === 'phrase') {
                highlighter.unmarkPhrase(id);
                void browser.runtime.sendMessage({ type: 'MARK_PHRASE_KNOWN', key: id });
              } else {
                highlighter.unmarkLemma(id);
                void browser.runtime.sendMessage({ type: 'MARK_KNOWN', lemma: id });
              }
            }}
            onSaveCustomMeaning={async (payload) => {
              await browser.runtime.sendMessage({
                type: 'UPSERT_GLOSSARY_ENTRY',
                term: payload.term,
                pos: payload.pos,
                meaning: payload.meaning,
                scope: payload.scope,
                hostname: window.location.hostname,
              });
              sentenceHoverCache.clear();
              if (!payload.meaning.trim()) {
                hideHoverCardNow();
                return;
              }
              if (activeSentenceHover && quickSearchOpen) {
                await openCardForSentenceWord(
                  activeSentenceHover.token,
                  activeSentenceHover.sentence,
                  activeSentenceHover.rect,
                  false,
                );
                return;
              }
              if (activeSpan && activeSpan.isConnected) {
                hoverResultCache.delete(activeSpan);
                rubyGlossMap.delete(activeSpan);
                const existingSlot = activeSpan.querySelector(':scope > .pt-ruby-slot');
                if (existingSlot) existingSlot.remove();
                activeSpan.classList.remove('pt-has-ruby');
                if (settings?.rubyMode && settings.enabled) {
                  queueSpanForRuby(activeSpan);
                }
                await openCardForSpan(activeSpan, false);
              }
            }}
          />
          <BigBangCard
            state={bigBang}
            hostOffset={hostOffset}
            bingWebEnabled={Boolean(settings?.bingWebEnabled)}
            themeVars={currentThemeVars}
            onTriggerClick={() => {
              void handleTriggerExplode();
            }}
            onSelectChip={(chip) => {
              void loadChipDetail(chip);
            }}
            onInspectSubWord={(word) => {
              void loadSubWordDetail(word);
            }}
            onBackToPhrase={() => {
              const currentChip = bigBang.chips.find((c) => c.id === bigBang.activeChipId);
              if (currentChip) {
                void loadChipDetail(currentChip);
              }
            }}
            onRequestBingWeb={(word) => {
              void loadBingWeb(word);
            }}
            onMarkKnown={(id, kind) => {
              if (kind === 'phrase') {
                highlighter.unmarkPhrase(id);
                void browser.runtime.sendMessage({ type: 'MARK_PHRASE_KNOWN', key: id });
              } else {
                highlighter.unmarkLemma(id);
                void browser.runtime.sendMessage({ type: 'MARK_KNOWN', lemma: id });
              }
              bigBang = {
                ...bigBang,
                chips: bigBang.chips.map((c) =>
                  c.kind === kind && c.lookupKey === id ? { ...c, isTarget: false } : c,
                ),
              };
              renderOverlay();
            }}
            onClose={closeBigBang}
          />
        </>,
      );
    }

    function scheduleHide(): void {
      if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
      }
      hideTimer = window.setTimeout(() => {
        cardVisible = false;
        activeSpan = null;
        activeSentenceHover = null;
        setFocusTarget(null);
        renderOverlay();
      }, 180);
    }

    function hasActiveSelection(): boolean {
      const sel = window.getSelection();
      return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
    }

    function hideHoverCardNow(): void {
      if (showTimer !== null) {
        window.clearTimeout(showTimer);
        showTimer = null;
      }
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }
      setFocusTarget(null);
      if (cardVisible || activeSpan) {
        cardVisible = false;
        activeSpan = null;
        renderOverlay();
      }
    }

    async function openCardForSpan(span: HTMLElement, replayMotion = true): Promise<void> {
      if (isPointerDown || bigBang.mode !== 'idle' || hasActiveSelection()) return;
      if (!span.isConnected) return;
      const rect = span.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) return;

      ensureOverlay();
      if (replayMotion) {
        cardOpenSeq += 1;
      }
      const phraseKey = span.dataset.ptPhrase;
      const word = span.dataset.ptWord ?? span.textContent ?? '';
      const lemma = span.dataset.ptLemma ?? word.toLowerCase();

      cardAnchor = {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };

      const cached = hoverResultCache.get(span);
      if (cached) {
        lookupSeq += 1;
        cardVisible = true;
        cardLoading = false;
        cardResult = cached;
        renderOverlay();
        return;
      }

      cardVisible = true;
      cardLoading = true;
      renderOverlay();

      const seq = ++lookupSeq;
      const ctx = extractSentenceContextForElement(span);

      let res: LookupResult | null = null;
      if (phraseKey) {
        res = (await browser.runtime.sendMessage({
          type: 'LOOKUP_PHRASE',
          key: phraseKey,
          matchedText: span.textContent ?? phraseKey,
          sentence: ctx.sentence,
          domain: currentDomain,
          hostname: window.location.hostname,
        })) as LookupPhraseResponse;
      } else if (word && lemma) {
        res = (await browser.runtime.sendMessage({
          type: 'LOOKUP_CONTEXT',
          word,
          lemma,
          sentence: ctx.sentence,
          charOffset: ctx.charOffset,
          domain: currentDomain,
          hostname: window.location.hostname,
        })) as LookupContextResponse;
      }

      if (res) {
        hoverResultCache.set(span, res);
      }

      if (seq !== lookupSeq || !cardVisible) return;
      cardLoading = false;
      cardResult = res;
      if (!res) {
        cardVisible = false;
      }
      renderOverlay();
    }

    function getClosestMarkSpan(target: EventTarget | null): HTMLElement | null {
      const node = target as Node | null;
      if (!node) return null;
      const el =
        node.nodeType === Node.ELEMENT_NODE ? (node as HTMLElement) : node.parentElement;
      return (el?.closest?.('span.pt-word-mark, span.pt-phrase-mark') as HTMLElement | null) ?? null;
    }

    function triggerHoverOpen(span: HTMLElement, immediate = false): void {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }

      if (activeSpan === span && cardVisible) return;
      activeSpan = span;
      if (settings?.focusMode) {
        setFocusTarget(span);
      }

      if (showTimer !== null) {
        window.clearTimeout(showTimer);
      }

      const delay = immediate ? 0 : Math.max(0, Math.min(1500, settings?.hoverDelayMs ?? 120));
      if (delay === 0) {
        void openCardForSpan(span);
        return;
      }

      showTimer = window.setTimeout(() => {
        void openCardForSpan(span);
      }, delay);
    }

    function handleMouseOver(event: MouseEvent): void {
      if (isPointerDown || event.buttons !== 0 || bigBang.mode !== 'idle' || hasActiveSelection()) {
        return;
      }
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      hoveredSpan = span;

      const trigger = settings?.cardTrigger ?? 'hover';
      if (trigger === 'click') return;
      if (trigger === 'alt-hover' && !event.altKey) return;
      if (trigger === 'ctrl-hover' && !event.ctrlKey && !event.metaKey) return;

      triggerHoverOpen(span);
    }

    function handleMouseOut(event: MouseEvent): void {
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      const related = event.relatedTarget as Node | null;
      const strictOnly = Boolean(settings?.strictHoverOnly && settings.cardTrigger !== 'click');
      if (related && span.contains(related)) {
        return;
      }
      if (!strictOnly && related && shadowHost?.contains(related)) {
        return;
      }
      if (hoveredSpan === span) {
        hoveredSpan = null;
      }
      if (settings?.cardTrigger === 'click') return;
      if (strictOnly) {
        hideHoverCardNow();
        return;
      }
      scheduleHide();
    }

    function handleClick(event: MouseEvent): void {
      if ((settings?.cardTrigger ?? 'hover') !== 'click') return;
      const target = event.target as Node | null;
      if (target && shadowHost?.contains(target)) return;
      if (hasActiveSelection() || bigBang.mode !== 'idle') return;
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      triggerHoverOpen(span, true);
    }

    function handleMouseDown(event: MouseEvent): void {
      const target = event.target as Node | null;
      if (target && shadowHost?.contains(target)) return;
      isPointerDown = true;
      hideHoverCardNow();
      if (bigBang.mode !== 'idle') {
        closeBigBang();
      }
    }

    function handleMouseUp(event: MouseEvent): void {
      isPointerDown = false;
      const target = event.target as HTMLElement | null;
      if (target && shadowHost?.contains(target)) return;
      if (!settings || !settings.enabled || !settings.selectionEnabled) return;
      if (isHostBlacklisted(window.location.hostname, settings.blacklist)) return;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.isContentEditable)
      ) {
        return;
      }

      window.setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          if (bigBang.mode === 'trigger') {
            closeBigBang();
          }
          return;
        }
        const raw = sel.toString().trim();
        if (!raw || !/[A-Za-z]{2,}/.test(raw)) {
          if (bigBang.mode === 'trigger') {
            closeBigBang();
          }
          return;
        }
        const range = sel.getRangeAt(0);
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        ensureOverlay();
        selectionText = raw;
        selectionContextSentence = extractSentenceForSelection(range, raw);
        bigBang = {
          mode: 'trigger',
          anchor: {
            left: rect.left,
            top: rect.top,
            bottom: rect.bottom,
            width: rect.width,
            height: rect.height,
          },
          chips: [],
          activeChipId: null,
          subWord: null,
          detailLoading: false,
          detail: null,
          bingStatus: 'idle',
          bingData: null,
        };
        renderOverlay();
      }, 24);
    }

    function handleKeyDown(event: KeyboardEvent): void {
      if (
        settings &&
        settings.enabled &&
        settings.quickSearchEnabled &&
        !isHostBlacklisted(window.location.hostname, settings.blacklist) &&
        matchesQuickSearchShortcut(event, settings.quickSearchShortcut)
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          toggleQuickSearch();
        }
        return;
      }
      if (quickSearchOpen) {
        if (event.key === 'Escape') {
          const path = event.composedPath();
          const inHoverCard = path.some(
            (node) => node instanceof HTMLElement && node.classList.contains('pt-card'),
          );
          if (inHoverCard) return;
          closeQuickSearch();
        }
        return;
      }
      if (event.key === 'Escape') {
        if (cardVisible) hideHoverCardNow();
        if (bigBang.mode !== 'idle') closeBigBang();
        return;
      }
      const trigger = settings?.cardTrigger ?? 'hover';
      if (
        hoveredSpan &&
        hoveredSpan.isConnected &&
        !cardVisible &&
        bigBang.mode === 'idle' &&
        !hasActiveSelection()
      ) {
        if (trigger === 'alt-hover' && event.key === 'Alt') {
          triggerHoverOpen(hoveredSpan, true);
        } else if (trigger === 'ctrl-hover' && (event.key === 'Control' || event.key === 'Meta')) {
          triggerHoverOpen(hoveredSpan, true);
        }
      }
    }

    function handleScroll(): void {
      if (!cardVisible || !activeSpan) return;
      if (!activeSpan.isConnected) {
        hideHoverCardNow();
        return;
      }
      const rect = activeSpan.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        hideHoverCardNow();
        return;
      }
      cardAnchor = {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
      renderOverlay();
    }

    function isOwnHighlightNode(node: Node): boolean {
      if (node === shadowHost) return true;
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      const el = node as HTMLElement;
      return (
        el.classList.contains('pt-word-mark') ||
        el.classList.contains('pt-phrase-mark') ||
        el.classList.contains('pt-ruby-slot')
      );
    }

    function nodeContainsOwnMark(node: Node): boolean {
      if (isOwnHighlightNode(node)) return true;
      if (node.nodeType !== Node.ELEMENT_NODE) return false;
      return Boolean((node as Element).querySelector('span.pt-word-mark, span.pt-phrase-mark'));
    }

    function startObserver(): void {
      if (observer) return;
      observer = new MutationObserver((mutations) => {
        if (highlighter.isMutatingDom()) return;

        for (const mutation of mutations) {
          let removedOurMark = false;
          for (const removed of mutation.removedNodes) {
            if (nodeContainsOwnMark(removed)) {
              removedOurMark = true;
              releaseRemovedMarks(removed);
            }
          }

          if (removedOurMark && mutation.target.isConnected && mutation.addedNodes.length > 0) {
            highlighter.protectContainer(mutation.target);
            if (activeSpan && !activeSpan.isConnected) {
              hideHoverCardNow();
            }
            continue;
          }

          if (highlighter.isInsideProtectedContainer(mutation.target)) {
            continue;
          }

          for (const node of mutation.addedNodes) {
            if (isOwnHighlightNode(node)) continue;
            if (highlighter.isInsideProtectedContainer(node)) continue;
            pendingNodes.add(node);
          }
        }
        if (pendingNodes.size === 0) return;
        if (mutationTimer !== null) {
          window.clearTimeout(mutationTimer);
        }
        mutationTimer = window.setTimeout(() => {
          const candidates = Array.from(pendingNodes).filter(
            (n) => n.isConnected && !highlighter.isInsideProtectedContainer(n),
          );
          pendingNodes.clear();
          if (candidates.length === 0) return;
          const candidateSet = new Set(candidates);
          const roots = candidates.filter((node) => {
            let parent = node.parentNode;
            while (parent) {
              if (candidateSet.has(parent)) return false;
              parent = parent.parentNode;
            }
            return true;
          });
          if (roots.length === 0) return;
          void highlighter.highlightRoots(roots, (marks) => {
            if (settings?.rubyMode) {
              observeMarksForRuby(marks);
            }
          });
        }, 260);
      });

      if (document.body) {
        observer.observe(document.body, {
          childList: true,
          subtree: true,
        });
      }
    }

    function stopObserver(): void {
      if (observer) {
        observer.disconnect();
        observer = null;
      }
      if (mutationTimer !== null) {
        window.clearTimeout(mutationTimer);
        mutationTimer = null;
      }
      pendingNodes.clear();
    }

    async function applyState(nextSettings: UserSettings, fullRehighlight: boolean): Promise<void> {
      settings = nextSettings;
      const blacklisted = isHostBlacklisted(window.location.hostname, settings.blacklist);
      let hasCustomTargets = false;
      if (settings.enabled && !blacklisted && settings.selectedTags.length === 0 && !settings.phraseEnabled) {
        const glossaries = await loadGlossaries();
        const customTerms = collectActiveGlossaryTerms(glossaries, window.location.hostname);
        hasCustomTargets = customTerms.words.size > 0 || customTerms.phrases.size > 0;
      }
      const hasHighlightTargets =
        settings.selectedTags.length > 0 || settings.phraseEnabled || hasCustomTargets;
      const shouldHighlight = settings.enabled && !blacklisted && hasHighlightTargets;

      if (!settings.enabled || blacklisted || !settings.selectionEnabled) {
        closeBigBang();
      }
      if (!settings.enabled || blacklisted || !settings.quickSearchEnabled) {
        closeQuickSearch();
      }

      if (!detectedPageColor) {
        detectedPageColor = extractPageAccentColor(document);
      }

      if (settings.enabled && !blacklisted && (hasHighlightTargets || settings.selectionEnabled)) {
        ensureOverlay();
      }

      if (!shouldHighlight) {
        stopObserver();
        stopRubyMode();
        cardVisible = false;
        renderOverlay();
        highlighter.clearAll();
        removeHighlightStyles();
        return;
      }

      if (fullRehighlight) {
        stopRubyMode();
        highlighter.clearAll();
      }

      if (document.body) {
        await highlighter.highlightRoots([document.body]);
      }
      if (settings.rubyMode) {
        observeAllMarksForRuby();
      } else {
        stopRubyMode();
      }
      startObserver();
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    mediaQuery.addEventListener('change', () => {
      if (settings && settings.themeMode === 'auto') {
        ensureOverlay();
      }
    });

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKeyDown, true);
    document.addEventListener('selectionchange', () => {
      if (hasActiveSelection()) {
        hideHoverCardNow();
      }
    });
    window.addEventListener('blur', () => {
      isPointerDown = false;
    });
    window.addEventListener('scroll', handleScroll, { passive: true });

    browser.runtime.onMessage.addListener((raw: unknown) => {
      const msg = raw as TabRequest | undefined;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) {
        return undefined;
      }

      if (msg.type === 'WORD_MARKED_KNOWN') {
        hoverResultCache = new WeakMap<HTMLElement, LookupResult>();
        highlighter.unmarkLemma(msg.lemma);
        return undefined;
      }

      if (msg.type === 'PHRASE_MARKED_KNOWN') {
        hoverResultCache = new WeakMap<HTMLElement, LookupResult>();
        highlighter.unmarkPhrase(msg.key);
        return undefined;
      }

      if (msg.type === 'SETTINGS_UPDATED') {
        hoverResultCache = new WeakMap<HTMLElement, LookupResult>();
        rubyGlossMap = new WeakMap<HTMLElement, RubyGloss>();
        sentenceHoverCache.clear();
        if (settings) {
          void applyState(settings, true);
        }
        return undefined;
      }

      if (msg.type === 'GET_PAGE_STATUS') {
        return (async (): Promise<PageStatusResponse> => {
          const current = settings ?? (await getSettings());
          if (!detectedPageColor) {
            detectedPageColor = extractPageAccentColor(document);
          }
          return {
            hostname: window.location.hostname,
            domain: currentDomain,
            domainLabel: DOMAIN_LABELS[currentDomain],
            highlightedCount: highlighter.getCount(),
            phraseCount: highlighter.getPhraseCount(),
            pageColor: detectedPageColor,
            isBlacklisted: isHostBlacklisted(window.location.hostname, current.blacklist),
            enabled: current.enabled,
          };
        })();
      }

      return undefined;
    });

    onSettingsChanged((next) => {
      const prev = settings;
      const engineChanged = Boolean(prev && prev.posEngine !== next.posEngine);
      const rubyModeRenderChanged = Boolean(prev && prev.rubyRenderMode !== next.rubyRenderMode);
      const contentChanged =
        !prev ||
        prev.selectedTags.join(',') !== next.selectedTags.join(',') ||
        prev.knownWords.length !== next.knownWords.length ||
        prev.knownPhrases.length !== next.knownPhrases.length ||
        prev.phraseEnabled !== next.phraseEnabled ||
        prev.enabled !== next.enabled ||
        prev.blacklist.join(',') !== next.blacklist.join(',');
      if (contentChanged || engineChanged) {
        hoverResultCache = new WeakMap<HTMLElement, LookupResult>();
        rubyGlossMap = new WeakMap<HTMLElement, RubyGloss>();
      }
      if (rubyModeRenderChanged) {
        stopRubyMode();
      }
      void applyState(next, contentChanged || engineChanged);
    });

    void (async () => {
      currentDomain = detectPageDomain(document);
      detectedPageColor = extractPageAccentColor(document);
      const initial = await getSettings();
      await applyState(initial, false);
    })();
  },
});
