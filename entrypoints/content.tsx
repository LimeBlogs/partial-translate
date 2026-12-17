import { createRoot, type Root } from 'react-dom/client';
import { HOVER_CARD_CSS, HoverCard, type AnchorRect } from '../components/HoverCard';
import { detectPageDomain } from '../lib/domain';
import {
  extractSentenceForElement,
  injectHighlightStyles,
  PageHighlighter,
  removeHighlightStyles,
} from '../lib/highlighter';
import {
  generateM3Tokens,
  resolveIsDark,
  tokensToCssVars,
} from '../lib/material-you';
import type { LookupContextResponse, PageStatusResponse, TabRequest } from '../lib/messages';
import { extractPageAccentColor } from '../lib/page-color';
import { getSettings, isHostBlacklisted, onSettingsChanged } from '../lib/storage';
import { DOMAIN_LABELS, type DomainId, type LookupResult, type UserSettings } from '../lib/types';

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

    let shadowHost: HTMLElement | null = null;
    let shadowRootRef: ShadowRoot | null = null;
    let reactRoot: Root | null = null;
    let currentThemeVars: Record<string, string> = {};

    let cardVisible = false;
    let cardLoading = false;
    let cardAnchor: AnchorRect | null = null;
    let cardResult: LookupResult | null = null;
    let activeSpan: HTMLElement | null = null;
    let pointerOnCard = false;
    let showTimer: number | null = null;
    let hideTimer: number | null = null;
    let moveRaf: number | null = null;
    let lookupSeq = 0;

    function getActiveSeedColor(s: UserSettings): string {
      if (s.colorSource === 'page' && detectedPageColor) {
        return detectedPageColor;
      }
      return s.seedColor;
    }

    function ensureOverlay(): void {
      if (!shadowHost) {
        shadowHost = document.createElement('pt-hover-root');
        shadowHost.id = 'pt-material-you-host';
        shadowHost.setAttribute('data-pt-ignore', 'true');
        shadowHost.style.cssText =
          'position:fixed!important;inset:0!important;width:100vw!important;height:100vh!important;pointer-events:none!important;z-index:2147483647!important;display:block!important;visibility:visible!important;opacity:1!important;transform:none!important;contain:none!important;';
        shadowRootRef = shadowHost.attachShadow({ mode: 'open' });

        const style = document.createElement('style');
        style.textContent = HOVER_CARD_CSS;
        shadowRootRef.appendChild(style);

        const mount = document.createElement('div');
        shadowRootRef.appendChild(mount);
        document.documentElement.appendChild(shadowHost);
        reactRoot = createRoot(mount);
      } else if (!shadowHost.isConnected) {
        document.documentElement.appendChild(shadowHost);
      }

      if (shadowHost && settings) {
        const seed = getActiveSeedColor(settings);
        const tokens = generateM3Tokens(seed, resolveIsDark(settings.themeMode));
        currentThemeVars = tokensToCssVars(tokens);
        injectHighlightStyles(tokens.primary, settings.underlineOpacity);
        renderCard();
      }
    }

    function renderCard(): void {
      if (!reactRoot) return;
      reactRoot.render(
        <HoverCard
          visible={cardVisible}
          loading={cardLoading}
          anchor={cardAnchor}
          result={cardResult}
          themeVars={currentThemeVars}
          onMouseEnter={() => {
            pointerOnCard = true;
            if (hideTimer !== null) {
              window.clearTimeout(hideTimer);
              hideTimer = null;
            }
          }}
          onMouseLeave={() => {
            pointerOnCard = false;
            scheduleHide();
          }}
          onMarkKnown={(lemma) => {
            pointerOnCard = false;
            cardVisible = false;
            renderCard();
            highlighter.unmarkLemma(lemma);
            void browser.runtime.sendMessage({ type: 'MARK_KNOWN', lemma });
          }}
        />,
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
        if (pointerOnCard) return;
        cardVisible = false;
        activeSpan = null;
        renderCard();
      }, 180);
    }

    async function openCardForSpan(span: HTMLElement): Promise<void> {
      if (!span.isConnected) return;
      ensureOverlay();
      const word = span.dataset.ptWord ?? span.textContent ?? '';
      const lemma = span.dataset.ptLemma ?? word.toLowerCase();
      if (!word || !lemma) return;

      const rect = span.getBoundingClientRect();
      cardAnchor = {
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      };
      cardVisible = true;
      cardLoading = true;
      renderCard();

      const seq = ++lookupSeq;
      const sentence = extractSentenceForElement(span);
      const res = (await browser.runtime.sendMessage({
        type: 'LOOKUP_CONTEXT',
        word,
        lemma,
        sentence,
        domain: currentDomain,
      })) as LookupContextResponse;

      if (seq !== lookupSeq || !cardVisible) return;
      cardLoading = false;
      cardResult = res;
      if (!res) {
        cardVisible = false;
      }
      renderCard();
    }

    function findMarkedSpanAtEvent(event: MouseEvent): HTMLElement | null {
      const target = event.target as HTMLElement | null;
      const direct = target?.closest?.('span.pt-word-mark') as HTMLElement | null;
      if (direct) return direct;

      if (typeof document.elementsFromPoint === 'function') {
        const stack = document.elementsFromPoint(event.clientX, event.clientY);
        for (const el of stack) {
          if (el === shadowHost) return null;
          if (el instanceof HTMLElement) {
            if (el.classList.contains('pt-word-mark')) {
              return el;
            }
            const nested = el.closest('span.pt-word-mark') as HTMLElement | null;
            if (nested) return nested;
          }
        }
      }
      return null;
    }

    function activateSpan(span: HTMLElement): void {
      if (hideTimer !== null) {
        window.clearTimeout(hideTimer);
        hideTimer = null;
      }

      if (activeSpan === span && cardVisible) return;
      activeSpan = span;

      if (showTimer !== null) {
        window.clearTimeout(showTimer);
      }

      showTimer = window.setTimeout(() => {
        void openCardForSpan(span);
      }, 120);
    }

    function handleMouseMove(event: MouseEvent): void {
      if (pointerOnCard) return;
      if (moveRaf !== null) return;
      const clientX = event.clientX;
      const clientY = event.clientY;
      const target = event.target;

      moveRaf = window.requestAnimationFrame(() => {
        moveRaf = null;
        if (pointerOnCard) return;

        const span = findMarkedSpanAtEvent({
          clientX,
          clientY,
          target,
        } as MouseEvent);

        if (span) {
          activateSpan(span);
          return;
        }

        if (activeSpan && !pointerOnCard) {
          if (hideTimer === null) {
            scheduleHide();
          }
        }
      });
    }

    function handleMouseOver(event: MouseEvent): void {
      const span = findMarkedSpanAtEvent(event);
      if (!span) return;
      activateSpan(span);
    }

    function handleMouseOut(event: MouseEvent): void {
      const target = event.target as HTMLElement | null;
      const span = target?.closest?.('span.pt-word-mark') as HTMLElement | null;
      if (!span) return;
      const related = event.relatedTarget as Node | null;
      if (related && (span.contains(related) || shadowHost?.contains(related))) {
        return;
      }
      scheduleHide();
    }

    function handleScroll(): void {
      if (cardVisible && activeSpan && activeSpan.isConnected) {
        const rect = activeSpan.getBoundingClientRect();
        cardAnchor = {
          left: rect.left,
          top: rect.top,
          bottom: rect.bottom,
          width: rect.width,
          height: rect.height,
        };
        renderCard();
      }
    }

    function startObserver(): void {
      if (observer) return;
      observer = new MutationObserver((mutations) => {
        for (const mutation of mutations) {
          for (const node of mutation.addedNodes) {
            if (node === shadowHost) continue;
            pendingNodes.add(node);
          }
        }
        if (pendingNodes.size === 0) return;
        if (mutationTimer !== null) {
          window.clearTimeout(mutationTimer);
        }
        mutationTimer = window.setTimeout(() => {
          const roots = Array.from(pendingNodes);
          pendingNodes.clear();
          void highlighter.highlightRoots(roots);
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
      const shouldRun = settings.enabled && !blacklisted && settings.selectedTags.length > 0;

      if (!shouldRun) {
        stopObserver();
        cardVisible = false;
        renderCard();
        highlighter.clearAll();
        removeHighlightStyles();
        return;
      }

      if (!detectedPageColor) {
        detectedPageColor = extractPageAccentColor(document);
      }
      ensureOverlay();

      if (fullRehighlight) {
        highlighter.clearAll();
        highlighter.resetCache();
      }

      if (document.body) {
        await highlighter.highlightRoots([document.body]);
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
    document.addEventListener('mousemove', handleMouseMove, { passive: true, capture: true });
    window.addEventListener('scroll', handleScroll, { passive: true });

    browser.runtime.onMessage.addListener((raw: unknown) => {
      const msg = raw as TabRequest | undefined;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) {
        return undefined;
      }

      if (msg.type === 'WORD_MARKED_KNOWN') {
        highlighter.unmarkLemma(msg.lemma);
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
      const tagsChanged =
        !prev ||
        prev.selectedTags.join(',') !== next.selectedTags.join(',') ||
        prev.knownWords.length !== next.knownWords.length ||
        prev.enabled !== next.enabled ||
        prev.blacklist.join(',') !== next.blacklist.join(',');
      void applyState(next, tagsChanged);
    });

    void (async () => {
      currentDomain = detectPageDomain(document);
      detectedPageColor = extractPageAccentColor(document);
      const initial = await getSettings();
      await applyState(initial, false);
    })();
  },
});
