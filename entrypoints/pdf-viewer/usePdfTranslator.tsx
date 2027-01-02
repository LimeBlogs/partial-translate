import { useCallback, useEffect, useRef, useState } from 'react';
import {
  BIG_BANG_CSS,
  BigBangCard,
  type BigBangState,
  type BigBangTab,
  type BigBangTranslationState,
} from '../../components/BigBangCard';
import { HOVER_CARD_CSS, HoverCard, type AnchorRect } from '../../components/HoverCard';
import { QUICK_SEARCH_CSS, QuickSearchModal } from '../../components/QuickSearchModal';
import {
  injectHighlightStyles,
  PageHighlighter,
  removeHighlightStyles,
  setFocusTarget,
} from '../../lib/highlighter';
import { generateM3Tokens, resolveIsDark, tokensToCssVars } from '../../lib/material-you';
import type {
  AnalyzeSentencePosResponse,
  ExplodeSelectionResponse,
  LookupBingWebResponse,
  LookupContextResponse,
  LookupPhraseResponse,
  SearchDictionaryResponse,
  TabRequest,
} from '../../lib/messages';
import type { SelectionTranslationContext } from '../../lib/selection-context';
import {
  DOMAIN_LABELS,
  type DomainId,
  type ExplodeChip,
  type LookupResult,
  type QuickSearchItem,
  type QuickSearchShortcut,
  type SentencePosResult,
  type SentencePosToken,
  type UserSettings,
} from '../../lib/types';
import { extractPdfSelectionContext, extractPdfSentenceForElement } from './pdfContext';

const OVERLAY_STYLE_ID = 'pt-pdf-overlay-styles';

function emptyBigBangTranslation(): BigBangTranslationState {
  return {
    status: 'idle',
    sourceText: '',
    translatedText: '',
    fromCache: false,
    error: null,
    contextCount: 0,
    canExpandSentence: false,
    usingFullSentence: false,
  };
}

function emptyBigBangState(): BigBangState {
  return {
    mode: 'idle',
    activeTab: 'words',
    anchor: null,
    chips: [],
    activeChipId: null,
    subWord: null,
    detailLoading: false,
    detail: null,
    bingStatus: 'idle',
    bingData: null,
    translation: emptyBigBangTranslation(),
  };
}

function matchesQuickSearchShortcut(
  event: KeyboardEvent,
  shortcut: QuickSearchShortcut,
): boolean {
  const isSpace = event.code === 'Space' || event.key === ' ';
  switch (shortcut) {
    case 'ctrl-space':
      return event.ctrlKey && !event.altKey && !event.shiftKey && !event.metaKey && isSpace;
    case 'alt-space':
      return event.altKey && !event.ctrlKey && !event.shiftKey && !event.metaKey && isSpace;
    case 'ctrl-shift-k':
      return event.ctrlKey && event.shiftKey && !event.altKey && event.code === 'KeyK';
    case 'alt-q':
      return event.altKey && !event.ctrlKey && !event.shiftKey && event.code === 'KeyQ';
  }
}

function getClosestMarkSpan(target: EventTarget | null): HTMLElement | null {
  if (!(target instanceof Element)) return null;
  return target.closest<HTMLElement>('span.pt-word-mark, span.pt-phrase-mark');
}

function hasActiveSelection(): boolean {
  const sel = window.getSelection();
  return Boolean(sel && !sel.isCollapsed && sel.toString().trim().length > 0);
}

interface UsePdfTranslatorParams {
  settings: UserSettings;
  highlightEnabled: boolean;
  docTitle: string;
  sourceHostname: string;
}

export function usePdfTranslator({
  settings,
  highlightEnabled,
  docTitle,
  sourceHostname,
}: UsePdfTranslatorParams) {
  const highlighterRef = useRef<PageHighlighter>(new PageHighlighter());
  const overlayHostRef = useRef<HTMLDivElement | null>(null);
  const settingsRef = useRef<UserSettings>(settings);
  const highlightEnabledRef = useRef<boolean>(highlightEnabled);
  const docTitleRef = useRef<string>(docTitle);
  const hostnameRef = useRef<string>(sourceHostname);
  const domainRef = useRef<DomainId>('general');

  settingsRef.current = settings;
  highlightEnabledRef.current = highlightEnabled;
  docTitleRef.current = docTitle;
  hostnameRef.current = sourceHostname;

  const [themeVars, setThemeVars] = useState<Record<string, string>>({});
  const [highlightVersion, setHighlightVersion] = useState(0);
  const [cardVisible, setCardVisible] = useState(false);
  const [cardLoading, setCardLoading] = useState(false);
  const [cardOpenSeq, setCardOpenSeq] = useState(0);
  const [cardAnchor, setCardAnchor] = useState<AnchorRect | null>(null);
  const [cardResult, setCardResult] = useState<LookupResult | null>(null);
  const [quickSearchOpen, setQuickSearchOpen] = useState(false);
  const [bigBang, setBigBang] = useState<BigBangState>(emptyBigBangState);

  const bigBangRef = useRef<BigBangState>(bigBang);
  bigBangRef.current = bigBang;
  const cardVisibleRef = useRef<boolean>(cardVisible);
  cardVisibleRef.current = cardVisible;
  const quickSearchOpenRef = useRef<boolean>(quickSearchOpen);
  quickSearchOpenRef.current = quickSearchOpen;

  const activeSpanRef = useRef<HTMLElement | null>(null);
  const hoveredSpanRef = useRef<HTMLElement | null>(null);
  const showTimerRef = useRef<number | null>(null);
  const hideTimerRef = useRef<number | null>(null);
  const lookupSeqRef = useRef(0);
  const hoverResultCacheRef = useRef<WeakMap<HTMLElement, LookupResult>>(new WeakMap());
  const sentenceHoverCacheRef = useRef<Map<string, LookupResult>>(new Map());
  const activeSentenceHoverRef = useRef<{
    token: SentencePosToken;
    sentence: string;
    rect: AnchorRect;
  } | null>(null);

  const selectionTextRef = useRef('');
  const selectionRangeRef = useRef<Range | null>(null);
  const bigBangSentenceRef = useRef('');
  const bigBangTransCtxRef = useRef<SelectionTranslationContext | null>(null);
  const bigBangPortRef = useRef<ReturnType<typeof browser.runtime.connect> | null>(null);
  const bigBangTransSeqRef = useRef(0);
  const bigBangFragmentCacheRef = useRef<Map<string, string>>(new Map());
  const bigBangSeqRef = useRef(0);
  const bingSeqRef = useRef(0);
  const isPointerDownRef = useRef(false);
  const quickSearchRestoreFocusRef = useRef<HTMLElement | null>(null);

  useEffect(() => {
    let styleEl = document.getElementById(OVERLAY_STYLE_ID) as HTMLStyleElement | null;
    if (!styleEl) {
      styleEl = document.createElement('style');
      styleEl.id = OVERLAY_STYLE_ID;
      document.head.appendChild(styleEl);
    }
    const scopedHoverCss = HOVER_CARD_CSS.replace(/:host\s*\{/, '#pt-material-you-host {').replace(
      /\*\s*\{[^}]*\}/,
      '',
    );
    styleEl.textContent = `${scopedHoverCss}\n${BIG_BANG_CSS}\n${QUICK_SEARCH_CSS}`;
    return () => {
      styleEl?.remove();
    };
  }, []);

  useEffect(() => {
    const tokens = generateM3Tokens(settings.seedColor, resolveIsDark(settings.themeMode));
    setThemeVars(tokensToCssVars(tokens));
    if (settings.enabled && highlightEnabled) {
      injectHighlightStyles(tokens.primary, settings.underlineOpacity);
    } else {
      removeHighlightStyles();
    }
  }, [settings.seedColor, settings.themeMode, settings.underlineOpacity, settings.enabled, highlightEnabled]);

  const highlightTextLayer = useCallback((textLayer: HTMLElement) => {
    if (!settingsRef.current.enabled || !highlightEnabledRef.current) return;
    if (!textLayer.isConnected) return;
    void highlighterRef.current.highlightRoots([textLayer]).then(() => {
      setHighlightVersion((v) => v + 1);
    });
  }, []);

  const hideHoverCardNow = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
      hideTimerRef.current = null;
    }
    lookupSeqRef.current += 1;
    activeSpanRef.current = null;
    activeSentenceHoverRef.current = null;
    setFocusTarget(null);
    setCardVisible(false);
    setCardLoading(false);
  }, []);

  const rehighlightAllLayers = useCallback(() => {
    highlighterRef.current.clearAll();
    hoverResultCacheRef.current = new WeakMap<HTMLElement, LookupResult>();
    if (!settingsRef.current.enabled || !highlightEnabledRef.current) {
      hideHoverCardNow();
      setHighlightVersion((v) => v + 1);
      return;
    }
    const layers = Array.from(document.querySelectorAll<HTMLElement>('.textLayer'));
    if (layers.length > 0) {
      void highlighterRef.current.highlightRoots(layers).then(() => {
        setHighlightVersion((v) => v + 1);
      });
    } else {
      setHighlightVersion((v) => v + 1);
    }
  }, [hideHoverCardNow]);

  const markKnownItem = useCallback((id: string, kind: 'word' | 'phrase') => {
    if (kind === 'phrase') {
      highlighterRef.current.unmarkPhrase(id);
      void browser.runtime.sendMessage({ type: 'MARK_PHRASE_KNOWN', key: id });
    } else {
      highlighterRef.current.unmarkLemma(id);
      void browser.runtime.sendMessage({ type: 'MARK_KNOWN', lemma: id });
    }
    setHighlightVersion((v) => v + 1);
  }, []);

  const tagSignature = settings.selectedTags.join(',');
  useEffect(() => {
    rehighlightAllLayers();
  }, [
    rehighlightAllLayers,
    settings.enabled,
    highlightEnabled,
    settings.phraseEnabled,
    settings.posEngine,
    tagSignature,
    settings.knownWords.length,
    settings.knownPhrases.length,
  ]);

  const scheduleHide = useCallback(() => {
    if (showTimerRef.current !== null) {
      window.clearTimeout(showTimerRef.current);
      showTimerRef.current = null;
    }
    if (hideTimerRef.current !== null) {
      window.clearTimeout(hideTimerRef.current);
    }
    hideTimerRef.current = window.setTimeout(() => {
      hideTimerRef.current = null;
      activeSpanRef.current = null;
      activeSentenceHoverRef.current = null;
      setFocusTarget(null);
      setCardVisible(false);
      setCardLoading(false);
    }, 180);
  }, []);

  const disconnectBigBangPort = useCallback(() => {
    if (bigBangPortRef.current) {
      try {
        bigBangPortRef.current.disconnect();
      } catch {
      }
      bigBangPortRef.current = null;
    }
  }, []);

  const closeBigBang = useCallback(() => {
    if (bigBangRef.current.mode === 'idle') return;
    bingSeqRef.current += 1;
    bigBangTransSeqRef.current += 1;
    disconnectBigBangPort();
    bigBangTransCtxRef.current = null;
    selectionRangeRef.current = null;
    setBigBang(emptyBigBangState());
  }, [disconnectBigBangPort]);

  const openCardForSpan = useCallback(async (span: HTMLElement, replayMotion = true) => {
    if (!span.isConnected) return;
    const rect = span.getBoundingClientRect();
    if (rect.width === 0 && rect.height === 0) return;

    const anchor: AnchorRect = {
      left: rect.left,
      top: rect.top,
      bottom: rect.bottom,
      width: rect.width,
      height: rect.height,
    };

    if (replayMotion) {
      setCardOpenSeq((n) => n + 1);
    }
    activeSpanRef.current = span;
    activeSentenceHoverRef.current = null;
    if (settingsRef.current.focusMode) {
      setFocusTarget(span);
    }

    const cached = hoverResultCacheRef.current.get(span);
    if (cached) {
      setCardAnchor(anchor);
      setCardResult(cached);
      setCardLoading(false);
      setCardVisible(true);
      return;
    }

    const seq = ++lookupSeqRef.current;
    let skeletonTimer: number | null = window.setTimeout(() => {
      skeletonTimer = null;
      if (seq !== lookupSeqRef.current) return;
      setCardAnchor(anchor);
      setCardResult(null);
      setCardLoading(true);
      setCardVisible(true);
    }, 60);

    try {
      const ctx = extractPdfSentenceForElement(span);
      const phraseKey = span.dataset.ptPhrase;
      let result: LookupResult | null = null;
      if (phraseKey) {
        result = (await browser.runtime.sendMessage({
          type: 'LOOKUP_PHRASE',
          key: phraseKey,
          matchedText: span.textContent ?? phraseKey,
          sentence: ctx.sentence,
          domain: domainRef.current,
          hostname: hostnameRef.current,
        })) as LookupPhraseResponse;
      } else {
        const word = span.dataset.ptWord ?? span.textContent ?? '';
        const lemma = span.dataset.ptLemma ?? word.toLowerCase();
        result = (await browser.runtime.sendMessage({
          type: 'LOOKUP_CONTEXT',
          word,
          lemma,
          sentence: ctx.sentence,
          charOffset: ctx.charOffset,
          domain: domainRef.current,
          hostname: hostnameRef.current,
        })) as LookupContextResponse;
      }

      if (skeletonTimer !== null) {
        window.clearTimeout(skeletonTimer);
        skeletonTimer = null;
      }
      if (seq !== lookupSeqRef.current) return;
      if (!result) {
        setCardVisible(false);
        setCardLoading(false);
        return;
      }
      hoverResultCacheRef.current.set(span, result);
      setCardAnchor(anchor);
      setCardResult(result);
      setCardLoading(false);
      setCardVisible(true);
    } catch {
      if (skeletonTimer !== null) {
        window.clearTimeout(skeletonTimer);
        skeletonTimer = null;
      }
      if (seq === lookupSeqRef.current) {
        setCardVisible(false);
        setCardLoading(false);
      }
    }
  }, []);

  const triggerHoverOpen = useCallback(
    (span: HTMLElement, immediate = false) => {
      if (hideTimerRef.current !== null) {
        window.clearTimeout(hideTimerRef.current);
        hideTimerRef.current = null;
      }
      if (showTimerRef.current !== null) {
        window.clearTimeout(showTimerRef.current);
        showTimerRef.current = null;
      }
      const delay = immediate ? 0 : (settingsRef.current.hoverDelayMs ?? 120);
      if (delay <= 0) {
        void openCardForSpan(span);
      } else {
        showTimerRef.current = window.setTimeout(() => {
          showTimerRef.current = null;
          void openCardForSpan(span);
        }, delay);
      }
    },
    [openCardForSpan],
  );

  const loadBingWeb = useCallback(async (word: string) => {
    if (!settingsRef.current.bingWebEnabled || bigBangRef.current.mode !== 'exploded') return;
    const seq = ++bingSeqRef.current;
    setBigBang((prev) => ({ ...prev, bingStatus: 'loading', bingData: null }));
    try {
      const res = (await browser.runtime.sendMessage({
        type: 'LOOKUP_BING_WEB',
        word,
      })) as LookupBingWebResponse | undefined;
      if (seq !== bingSeqRef.current || bigBangRef.current.mode !== 'exploded') return;
      if (!res || !res.ok) {
        setBigBang((prev) => ({ ...prev, bingStatus: 'error', bingData: null }));
      } else {
        setBigBang((prev) => ({ ...prev, bingStatus: 'done', bingData: res.data }));
      }
    } catch {
      if (seq !== bingSeqRef.current || bigBangRef.current.mode !== 'exploded') return;
      setBigBang((prev) => ({ ...prev, bingStatus: 'error', bingData: null }));
    }
  }, []);

  const loadChipDetail = useCallback(async (chip: ExplodeChip) => {
    const seq = ++bigBangSeqRef.current;
    bingSeqRef.current += 1;
    setBigBang((prev) => ({
      ...prev,
      activeChipId: chip.id,
      subWord: null,
      detailLoading: true,
      bingStatus: 'idle',
      bingData: null,
    }));

    let res: LookupResult | null = null;
    if (chip.kind === 'phrase') {
      res = (await browser.runtime.sendMessage({
        type: 'LOOKUP_PHRASE',
        key: chip.lookupKey,
        matchedText: chip.text,
        sentence: bigBangSentenceRef.current,
        domain: domainRef.current,
        hostname: hostnameRef.current,
      })) as LookupPhraseResponse;
    } else {
      res = (await browser.runtime.sendMessage({
        type: 'LOOKUP_CONTEXT',
        word: chip.text,
        lemma: chip.lookupKey,
        sentence: bigBangSentenceRef.current,
        domain: domainRef.current,
        hostname: hostnameRef.current,
      })) as LookupContextResponse;
    }

    if (seq !== bigBangSeqRef.current || bigBangRef.current.mode !== 'exploded') return;
    setBigBang((prev) => ({ ...prev, detailLoading: false, detail: res }));
  }, []);

  const loadSubWordDetail = useCallback(async (word: string) => {
    const seq = ++bigBangSeqRef.current;
    bingSeqRef.current += 1;
    setBigBang((prev) => ({
      ...prev,
      subWord: word,
      detailLoading: true,
      bingStatus: 'idle',
      bingData: null,
    }));

    const res = (await browser.runtime.sendMessage({
      type: 'LOOKUP_CONTEXT',
      word,
      lemma: word.toLowerCase(),
      sentence: bigBangSentenceRef.current,
      domain: domainRef.current,
      hostname: hostnameRef.current,
    })) as LookupContextResponse;

    if (seq !== bigBangSeqRef.current || bigBangRef.current.mode !== 'exploded') return;
    setBigBang((prev) => ({ ...prev, detailLoading: false, detail: res }));
  }, []);

  const startBigBangTranslation = useCallback(
    (forceRetranslate: boolean, useFullSentence: boolean) => {
      if (bigBangRef.current.mode !== 'exploded') return;
      const ctx = bigBangTransCtxRef.current;
      if (!ctx) return;

      const effectiveFull = Boolean(useFullSentence && ctx.fullSentence);
      const targetText = effectiveFull ? ctx.fullSentence! : ctx.selectedText;
      const isComplete = effectiveFull ? true : ctx.isCompleteSentence;
      const cacheText = effectiveFull ? ctx.fullSentence! : ctx.cacheText;
      const contextCount = ctx.prevSentences.length + ctx.nextSentences.length;
      const canExpandSentence = Boolean(!ctx.isCompleteSentence && ctx.fullSentence);

      disconnectBigBangPort();
      const seq = ++bigBangTransSeqRef.current;

      const model = settingsRef.current.llm.model;
      const baseUrl = settingsRef.current.llm.baseUrl;
      if (!baseUrl.trim() || !model.trim()) {
        setBigBang((prev) => ({
          ...prev,
          translation: {
            status: 'not-configured',
            sourceText: targetText,
            translatedText: '',
            fromCache: false,
            error: null,
            contextCount,
            canExpandSentence,
            usingFullSentence: effectiveFull,
          },
        }));
        return;
      }

      const fragKey = `${model.trim().toLowerCase()}\0${targetText.replace(/\s+/g, ' ').trim()}\0${ctx.prevSentences.slice(-1)[0] ?? ''}\0${ctx.nextSentences[0] ?? ''}`;
      if (!forceRetranslate && !isComplete) {
        const memHit = bigBangFragmentCacheRef.current.get(fragKey);
        if (memHit) {
          setBigBang((prev) => ({
            ...prev,
            translation: {
              status: 'done',
              sourceText: targetText,
              translatedText: memHit,
              fromCache: true,
              error: null,
              contextCount,
              canExpandSentence,
              usingFullSentence: effectiveFull,
            },
          }));
          return;
        }
      }

      setBigBang((prev) => ({
        ...prev,
        translation: {
          status: 'streaming',
          sourceText: targetText,
          translatedText: '',
          fromCache: false,
          error: null,
          contextCount,
          canExpandSentence,
          usingFullSentence: effectiveFull,
        },
      }));

      const port = browser.runtime.connect({ name: 'pt-bigbang-translate' });
      bigBangPortRef.current = port;

      port.onMessage.addListener((raw: unknown) => {
        if (seq !== bigBangTransSeqRef.current || bigBangRef.current.mode !== 'exploded') return;
        const msg = raw as
          | { type?: string; chunk?: string; text?: string; error?: string }
          | undefined;
        if (!msg || !msg.type) return;

        if (msg.type === 'NOT_CONFIGURED') {
          setBigBang((prev) => ({
            ...prev,
            translation: { ...prev.translation, status: 'not-configured', translatedText: '', error: null },
          }));
          disconnectBigBangPort();
          return;
        }

        if (msg.type === 'CACHE_HIT') {
          setBigBang((prev) => ({
            ...prev,
            translation: {
              ...prev.translation,
              status: 'done',
              translatedText: msg.text ?? '',
              fromCache: true,
              error: null,
            },
          }));
          disconnectBigBangPort();
          return;
        }

        if (msg.type === 'DELTA' && typeof msg.chunk === 'string') {
          const chunk = msg.chunk;
          setBigBang((prev) => ({
            ...prev,
            translation: {
              ...prev.translation,
              status: 'streaming',
              translatedText: prev.translation.translatedText + chunk,
            },
          }));
          return;
        }

        if (msg.type === 'DONE') {
          const finalText = (msg.text || bigBangRef.current.translation.translatedText).trim();
          if (!isComplete && finalText) {
            if (bigBangFragmentCacheRef.current.size >= 80) {
              const oldest = bigBangFragmentCacheRef.current.keys().next().value;
              if (oldest !== undefined) bigBangFragmentCacheRef.current.delete(oldest);
            }
            bigBangFragmentCacheRef.current.set(fragKey, finalText);
          }
          setBigBang((prev) => ({
            ...prev,
            translation: {
              ...prev.translation,
              status: 'done',
              translatedText: finalText,
              fromCache: false,
              error: null,
            },
          }));
          disconnectBigBangPort();
          return;
        }

        if (msg.type === 'ERROR') {
          setBigBang((prev) => ({
            ...prev,
            translation: {
              ...prev.translation,
              status: 'error',
              error: msg.error || '翻译失败',
            },
          }));
          disconnectBigBangPort();
        }
      });

      port.onDisconnect.addListener(() => {
        if (bigBangPortRef.current === port) {
          bigBangPortRef.current = null;
        }
      });

      try {
        port.postMessage({
          type: 'START',
          payload: {
            text: targetText,
            fullSentence: ctx.fullSentence,
            isCompleteSentence: isComplete,
            cacheText,
            prevSentences: ctx.prevSentences,
            nextSentences: ctx.nextSentences,
            hostname: hostnameRef.current,
            title: docTitleRef.current,
            domainLabel: DOMAIN_LABELS[domainRef.current],
            forceRetranslate,
          },
        });
      } catch {
        setBigBang((prev) => ({
          ...prev,
          translation: { ...prev.translation, status: 'error', error: '连接后台服务失败' },
        }));
        disconnectBigBangPort();
      }
    },
    [disconnectBigBangPort],
  );

  useEffect(() => {
    if (
      bigBangRef.current.mode === 'exploded' &&
      bigBangRef.current.activeTab === 'translate' &&
      bigBangRef.current.translation.status === 'not-configured' &&
      settings.llm.baseUrl.trim() &&
      settings.llm.model.trim()
    ) {
      startBigBangTranslation(false, bigBangRef.current.translation.usingFullSentence);
    }
  }, [settings.llm.baseUrl, settings.llm.model, startBigBangTranslation]);

  const handleTriggerExplode = useCallback(async () => {
    const rawText = selectionTextRef.current;
    if (!rawText || bigBangRef.current.mode !== 'trigger') return;
    const savedRange =
      selectionRangeRef.current && selectionRangeRef.current.commonAncestorContainer.isConnected
        ? selectionRangeRef.current
        : null;
    const ctx: SelectionTranslationContext = savedRange
      ? extractPdfSelectionContext(savedRange, rawText)
      : {
          selectedText: rawText,
          isCompleteSentence: false,
          prevSentences: [],
          nextSentences: [],
        };
    selectionRangeRef.current = null;
    window.getSelection()?.removeAllRanges();
    hideHoverCardNow();
    bigBangTransCtxRef.current = ctx;
    bigBangSentenceRef.current = ctx.fullSentence ?? ctx.selectedText;

    const initTranslation: BigBangTranslationState = {
      status: 'idle',
      sourceText: ctx.selectedText,
      translatedText: '',
      fromCache: false,
      error: null,
      contextCount: ctx.prevSentences.length + ctx.nextSentences.length,
      canExpandSentence: Boolean(!ctx.isCompleteSentence && ctx.fullSentence),
      usingFullSentence: false,
    };

    const explodedDraft: BigBangState = {
      ...bigBangRef.current,
      mode: 'exploded',
      activeTab: 'words',
      detailLoading: true,
      translation: initTranslation,
    };
    bigBangRef.current = explodedDraft;
    setBigBang(explodedDraft);

    const res = (await browser.runtime.sendMessage({
      type: 'EXPLODE_SELECTION',
      text: ctx.selectedText,
      hostname: hostnameRef.current,
    })) as ExplodeSelectionResponse;

    if (bigBangRef.current.mode !== 'exploded') return;

    const chips = res.chips;
    const initialChip =
      chips.find((c) => c.kind === 'phrase') ??
      chips.find((c) => c.isTarget) ??
      chips.find((c) => c.hasDict && !c.isCommon) ??
      chips.find((c) => c.hasDict) ??
      chips[0] ??
      null;

    setBigBang((prev) => ({
      ...prev,
      mode: 'exploded',
      chips,
      activeChipId: initialChip?.id ?? null,
      subWord: null,
      detailLoading: Boolean(initialChip),
      detail: null,
      bingStatus: 'idle',
      bingData: null,
    }));

    if (initialChip) {
      void loadChipDetail(initialChip);
    }
  }, [hideHoverCardNow, loadChipDetail]);

  const handleSwitchTab = useCallback(
    (tab: BigBangTab) => {
      const cur = bigBangRef.current;
      if (cur.mode !== 'exploded' || cur.activeTab === tab) return;
      const next: BigBangState = { ...cur, activeTab: tab };
      bigBangRef.current = next;
      setBigBang(next);
      if (tab === 'translate' && cur.translation.status === 'idle') {
        startBigBangTranslation(false, cur.translation.usingFullSentence);
      }
    },
    [startBigBangTranslation],
  );

  const openQuickSearch = useCallback(() => {
    if (quickSearchOpenRef.current) return;
    hideHoverCardNow();
    closeBigBang();
    const active = document.activeElement;
    quickSearchRestoreFocusRef.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    setQuickSearchOpen(true);
  }, [closeBigBang, hideHoverCardNow]);

  const closeQuickSearch = useCallback(() => {
    if (!quickSearchOpenRef.current) return;
    setQuickSearchOpen(false);
    activeSentenceHoverRef.current = null;
    hideHoverCardNow();
    const restore = quickSearchRestoreFocusRef.current;
    quickSearchRestoreFocusRef.current = null;
    if (restore && restore.isConnected) {
      restore.focus({ preventScroll: true });
    }
  }, [hideHoverCardNow]);

  const openCardForSentenceWord = useCallback(
    async (token: SentencePosToken, sentence: string, rect: AnchorRect, replayMotion = true) => {
      if (!quickSearchOpenRef.current) return;
      if (replayMotion) {
        setCardOpenSeq((n) => n + 1);
      }
      activeSpanRef.current = null;
      activeSentenceHoverRef.current = { token, sentence, rect };
      const cacheKey = `${sentence}\0${token.start}\0${token.text}`;
      const cached = sentenceHoverCacheRef.current.get(cacheKey);
      if (cached) {
        setCardAnchor(rect);
        setCardResult(cached);
        setCardLoading(false);
        setCardVisible(true);
        return;
      }

      const seq = ++lookupSeqRef.current;
      let skeletonTimer: number | null = window.setTimeout(() => {
        skeletonTimer = null;
        if (seq !== lookupSeqRef.current || !quickSearchOpenRef.current) return;
        setCardAnchor(rect);
        setCardResult(null);
        setCardLoading(true);
        setCardVisible(true);
      }, 60);

      try {
        const result = (await browser.runtime.sendMessage({
          type: 'LOOKUP_CONTEXT',
          word: token.text,
          lemma: token.lemma ?? token.text.toLowerCase(),
          sentence,
          charOffset: token.start,
          domain: domainRef.current,
          hostname: hostnameRef.current,
        })) as LookupContextResponse;

        if (skeletonTimer !== null) {
          window.clearTimeout(skeletonTimer);
          skeletonTimer = null;
        }
        if (seq !== lookupSeqRef.current || !quickSearchOpenRef.current) return;
        if (!result) {
          setCardVisible(false);
          setCardLoading(false);
          return;
        }
        if (sentenceHoverCacheRef.current.size >= 80) {
          const oldest = sentenceHoverCacheRef.current.keys().next().value;
          if (oldest !== undefined) sentenceHoverCacheRef.current.delete(oldest);
        }
        sentenceHoverCacheRef.current.set(cacheKey, result);
        setCardAnchor(rect);
        setCardResult(result);
        setCardLoading(false);
        setCardVisible(true);
      } catch {
        if (skeletonTimer !== null) {
          window.clearTimeout(skeletonTimer);
          skeletonTimer = null;
        }
        if (seq === lookupSeqRef.current) {
          setCardVisible(false);
          setCardLoading(false);
        }
      }
    },
    [],
  );

  useEffect(() => {
    const handleMouseOver = (event: MouseEvent) => {
      if (isPointerDownRef.current || hasActiveSelection()) return;
      if (bigBangRef.current.mode === 'exploded' || quickSearchOpenRef.current) return;
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      hoveredSpanRef.current = span;
      const trigger = settingsRef.current.cardTrigger ?? 'hover';
      if (trigger === 'click') return;
      if (trigger === 'alt-hover' && !event.altKey) return;
      if (trigger === 'ctrl-hover' && !event.ctrlKey && !event.metaKey) return;
      if (activeSpanRef.current === span && cardVisibleRef.current) {
        if (hideTimerRef.current !== null) {
          window.clearTimeout(hideTimerRef.current);
          hideTimerRef.current = null;
        }
        return;
      }
      triggerHoverOpen(span);
    };

    const handleMouseOut = (event: MouseEvent) => {
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      const related = event.relatedTarget as Node | null;
      const strictOnly = Boolean(
        settingsRef.current.strictHoverOnly && settingsRef.current.cardTrigger !== 'click',
      );
      if (related && span.contains(related)) return;
      if (!strictOnly && related && overlayHostRef.current?.contains(related)) return;
      if (hoveredSpanRef.current === span) {
        hoveredSpanRef.current = null;
      }
      if (settingsRef.current.cardTrigger === 'click') return;
      if (strictOnly) {
        hideHoverCardNow();
        return;
      }
      scheduleHide();
    };

    const handleClick = (event: MouseEvent) => {
      if ((settingsRef.current.cardTrigger ?? 'hover') !== 'click') return;
      const target = event.target as Node | null;
      if (target && overlayHostRef.current?.contains(target)) return;
      if (hasActiveSelection() || bigBangRef.current.mode !== 'idle') return;
      const span = getClosestMarkSpan(event.target);
      if (!span) return;
      triggerHoverOpen(span, true);
    };

    const handleMouseDown = (event: MouseEvent) => {
      const target = event.target as Node | null;
      if (target && overlayHostRef.current?.contains(target)) return;
      isPointerDownRef.current = true;
      hideHoverCardNow();
      if (bigBangRef.current.mode !== 'idle') {
        closeBigBang();
      }
    };

    const handleMouseUp = (event: MouseEvent) => {
      isPointerDownRef.current = false;
      const target = event.target as HTMLElement | null;
      if (target && overlayHostRef.current?.contains(target)) return;
      if (!settingsRef.current.enabled || !settingsRef.current.selectionEnabled) return;
      if (target && (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA')) return;

      window.setTimeout(() => {
        const sel = window.getSelection();
        if (!sel || sel.isCollapsed || sel.rangeCount === 0) {
          if (bigBangRef.current.mode === 'trigger') {
            closeBigBang();
          }
          return;
        }
        const range = sel.getRangeAt(0);
        const startEl =
          range.startContainer.nodeType === Node.ELEMENT_NODE
            ? (range.startContainer as Element)
            : range.startContainer.parentElement;
        if (!startEl?.closest('.textLayer')) return;

        const raw = sel.toString().trim();
        if (!raw || !/[A-Za-z]{2,}/.test(raw)) {
          if (bigBangRef.current.mode === 'trigger') {
            closeBigBang();
          }
          return;
        }
        const rect = range.getBoundingClientRect();
        if (rect.width === 0 && rect.height === 0) return;

        selectionTextRef.current = raw;
        selectionRangeRef.current = range.cloneRange();
        setBigBang({
          mode: 'trigger',
          activeTab: 'words',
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
          translation: emptyBigBangTranslation(),
        });
      }, 24);
    };

    const handleKeyDown = (event: KeyboardEvent) => {
      if (
        settingsRef.current.enabled &&
        settingsRef.current.quickSearchEnabled &&
        matchesQuickSearchShortcut(event, settingsRef.current.quickSearchShortcut)
      ) {
        event.preventDefault();
        event.stopPropagation();
        if (!event.repeat) {
          if (quickSearchOpenRef.current) {
            closeQuickSearch();
          } else {
            openQuickSearch();
          }
        }
        return;
      }
      if (quickSearchOpenRef.current) {
        if (event.key === 'Escape') {
          closeQuickSearch();
        }
        return;
      }
      if (event.key === 'Escape') {
        if (cardVisibleRef.current) hideHoverCardNow();
        if (bigBangRef.current.mode !== 'idle') closeBigBang();
        return;
      }
      const trigger = settingsRef.current.cardTrigger ?? 'hover';
      if (
        hoveredSpanRef.current &&
        hoveredSpanRef.current.isConnected &&
        !cardVisibleRef.current &&
        bigBangRef.current.mode === 'idle' &&
        !hasActiveSelection()
      ) {
        if (trigger === 'alt-hover' && event.key === 'Alt') {
          triggerHoverOpen(hoveredSpanRef.current, true);
        } else if (trigger === 'ctrl-hover' && (event.key === 'Control' || event.key === 'Meta')) {
          triggerHoverOpen(hoveredSpanRef.current, true);
        }
      }
    };

    const handleScroll = () => {
      if (!cardVisibleRef.current || !activeSpanRef.current) return;
      if (!activeSpanRef.current.isConnected) {
        hideHoverCardNow();
        return;
      }
      const rect = activeSpanRef.current.getBoundingClientRect();
      if (rect.width === 0 && rect.height === 0) {
        hideHoverCardNow();
        return;
      }
      setCardAnchor({
        left: rect.left,
        top: rect.top,
        bottom: rect.bottom,
        width: rect.width,
        height: rect.height,
      });
    };

    const handleRuntimeMessage = (raw: unknown) => {
      const msg = raw as TabRequest | undefined;
      if (!msg || typeof msg !== 'object' || !('type' in msg)) return undefined;
      if (msg.type === 'WORD_MARKED_KNOWN') {
        hoverResultCacheRef.current = new WeakMap<HTMLElement, LookupResult>();
        highlighterRef.current.unmarkLemma(msg.lemma);
        setHighlightVersion((v) => v + 1);
      } else if (msg.type === 'PHRASE_MARKED_KNOWN') {
        hoverResultCacheRef.current = new WeakMap<HTMLElement, LookupResult>();
        highlighterRef.current.unmarkPhrase(msg.key);
        setHighlightVersion((v) => v + 1);
      } else if (msg.type === 'SETTINGS_UPDATED') {
        hoverResultCacheRef.current = new WeakMap<HTMLElement, LookupResult>();
        sentenceHoverCacheRef.current.clear();
        rehighlightAllLayers();
      }
      return undefined;
    };

    document.addEventListener('mouseover', handleMouseOver, true);
    document.addEventListener('mouseout', handleMouseOut, true);
    document.addEventListener('mousedown', handleMouseDown, true);
    document.addEventListener('mouseup', handleMouseUp, true);
    document.addEventListener('click', handleClick, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('scroll', handleScroll, { passive: true });
    browser.runtime.onMessage.addListener(handleRuntimeMessage);

    return () => {
      document.removeEventListener('mouseover', handleMouseOver, true);
      document.removeEventListener('mouseout', handleMouseOut, true);
      document.removeEventListener('mousedown', handleMouseDown, true);
      document.removeEventListener('mouseup', handleMouseUp, true);
      document.removeEventListener('click', handleClick, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('scroll', handleScroll);
      browser.runtime.onMessage.removeListener(handleRuntimeMessage);
      disconnectBigBangPort();
    };
  }, [
    closeBigBang,
    closeQuickSearch,
    disconnectBigBangPort,
    hideHoverCardNow,
    openQuickSearch,
    rehighlightAllLayers,
    scheduleHide,
    triggerHoverOpen,
  ]);

  const overlay = (
    <div ref={overlayHostRef} id="pt-material-you-host" data-pt-ignore="true">
      <QuickSearchModal
        open={quickSearchOpen}
        themeVars={themeVars}
        onSearch={async (query): Promise<QuickSearchItem[]> => {
          const res = (await browser.runtime.sendMessage({
            type: 'SEARCH_DICTIONARY',
            query,
            hostname: hostnameRef.current,
          })) as SearchDictionaryResponse | undefined;
          return res?.items ?? [];
        }}
        onAnalyzeSentencePos={async (sentence): Promise<SentencePosResult> => {
          const res = (await browser.runtime.sendMessage({
            type: 'ANALYZE_SENTENCE_POS',
            sentence,
            hostname: hostnameRef.current,
          })) as AnalyzeSentencePosResponse | undefined;
          return res ?? { sentence, tokens: [] };
        }}
        onHoverSentenceWord={(token, sentence, rect) => {
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = null;
          }
          if (showTimerRef.current !== null) {
            window.clearTimeout(showTimerRef.current);
            showTimerRef.current = null;
          }
          const delay = Math.min(settingsRef.current.hoverDelayMs ?? 120, 140);
          if (delay <= 0) {
            void openCardForSentenceWord(token, sentence, rect);
          } else {
            showTimerRef.current = window.setTimeout(() => {
              showTimerRef.current = null;
              void openCardForSentenceWord(token, sentence, rect);
            }, delay);
          }
        }}
        onLeaveSentenceWord={() => {
          if (showTimerRef.current !== null) {
            window.clearTimeout(showTimerRef.current);
            showTimerRef.current = null;
          }
          if (cardVisibleRef.current || activeSentenceHoverRef.current) {
            scheduleHide();
          }
        }}
        onClose={closeQuickSearch}
      />

      <HoverCard
        visible={cardVisible && bigBang.mode !== 'exploded'}
        loading={cardLoading}
        cardKey={cardOpenSeq}
        anchor={cardAnchor}
        result={cardResult}
        themeVars={themeVars}
        animationStyle={settings.cardAnimation ?? 'fade'}
        strictHoverOnly={Boolean(
          !quickSearchOpen && settings.strictHoverOnly && settings.cardTrigger !== 'click',
        )}
        onMouseEnter={() => {
          if (hideTimerRef.current !== null) {
            window.clearTimeout(hideTimerRef.current);
            hideTimerRef.current = null;
          }
        }}
        onMouseLeave={() => {
          if (quickSearchOpen || settings.cardTrigger !== 'click') {
            scheduleHide();
          }
        }}
        onMarkKnown={(id, kind) => {
          setCardVisible(false);
          setFocusTarget(null);
          markKnownItem(id, kind);
        }}
        onSaveCustomMeaning={async (payload) => {
          await browser.runtime.sendMessage({
            type: 'UPSERT_GLOSSARY_ENTRY',
            term: payload.term,
            pos: payload.pos,
            meaning: payload.meaning,
            scope: payload.scope,
            hostname: hostnameRef.current,
          });
          sentenceHoverCacheRef.current.clear();
          if (!payload.meaning.trim()) {
            hideHoverCardNow();
            return;
          }
          if (activeSentenceHoverRef.current && quickSearchOpenRef.current) {
            await openCardForSentenceWord(
              activeSentenceHoverRef.current.token,
              activeSentenceHoverRef.current.sentence,
              activeSentenceHoverRef.current.rect,
              false,
            );
            return;
          }
          if (activeSpanRef.current && activeSpanRef.current.isConnected) {
            hoverResultCacheRef.current.delete(activeSpanRef.current);
            await openCardForSpan(activeSpanRef.current, false);
          }
        }}
      />

      <BigBangCard
        state={bigBang}
        bingWebEnabled={Boolean(settings.bingWebEnabled)}
        themeVars={themeVars}
        onTriggerClick={() => {
          void handleTriggerExplode();
        }}
        onSwitchTab={handleSwitchTab}
        onSelectChip={(chip) => {
          void loadChipDetail(chip);
        }}
        onInspectSubWord={(word) => {
          void loadSubWordDetail(word);
        }}
        onBackToPhrase={() => {
          const currentChip = bigBangRef.current.chips.find(
            (c) => c.id === bigBangRef.current.activeChipId,
          );
          if (currentChip) {
            void loadChipDetail(currentChip);
          }
        }}
        onRequestBingWeb={(word) => {
          void loadBingWeb(word);
        }}
        onMarkKnown={(id, kind) => {
          markKnownItem(id, kind);
          setBigBang((prev) => ({
            ...prev,
            chips: prev.chips.map((c) =>
              c.kind === kind && c.lookupKey === id ? { ...c, isTarget: false } : c,
            ),
          }));
        }}
        onToggleFullSentence={() => {
          startBigBangTranslation(false, !bigBangRef.current.translation.usingFullSentence);
        }}
        onRetranslate={() => {
          startBigBangTranslation(true, bigBangRef.current.translation.usingFullSentence);
        }}
        onOpenLlmSettings={() => {
          void browser.runtime.sendMessage({ type: 'OPEN_OPTIONS_PAGE', hash: 'llm' });
        }}
        onClose={closeBigBang}
      />
    </div>
  );

  const closeOverlay = useCallback(() => {
    hideHoverCardNow();
    closeBigBang();
  }, [hideHoverCardNow, closeBigBang]);

  return {
    highlightTextLayer,
    highlightVersion,
    markKnownItem,
    closeOverlay,
    overlay,
  };
}
