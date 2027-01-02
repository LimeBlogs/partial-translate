import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState } from 'react';
import { splitIntoSentenceSpans } from '../../lib/llm-page-scanner';
import type {
  LlmCacheLookupResponse,
  LlmTranslateBatchResponse,
  TabRequest,
} from '../../lib/messages';
import {
  DOMAIN_LABELS,
  type DomainId,
  type LlmContextWindow,
  type LlmRecentTranslation,
  type LlmSentencePayload,
  type UserSettings,
} from '../../lib/types';
import {
  endsWithTerminalPunctuation,
  extractPdfPageParagraphs,
  type PdfPageParagraph,
} from './pdfContext';

export type PdfPageTransStatus = 'idle' | 'extracting' | 'translating' | 'done' | 'error';

export interface PdfPageTranslationState {
  status: PdfPageTransStatus;
  paragraphs: PdfPageParagraph[];
  translations: Record<string, string>;
  error?: string;
}

interface UsePdfBilingualParams {
  doc: PDFDocumentProxy | null;
  numPages: number;
  docTitle: string;
  sourceHostname: string;
  settings: UserSettings;
  domain?: DomainId;
}

export function usePdfBilingual({
  doc,
  numPages,
  docTitle,
  sourceHostname,
  settings,
  domain = 'general',
}: UsePdfBilingualParams) {
  const [pagesMap, setPagesMap] = useState<Record<number, PdfPageTranslationState>>({});
  const [activePageTranslating, setActivePageTranslating] = useState<number | null>(null);
  const [autoRunning, setAutoRunning] = useState(false);

  const pagesMapRef = useRef(pagesMap);
  pagesMapRef.current = pagesMap;
  const docRef = useRef(doc);
  docRef.current = doc;
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const titleRef = useRef(docTitle);
  titleRef.current = docTitle;
  const hostRef = useRef(sourceHostname);
  hostRef.current = sourceHostname;
  const domainRef = useRef(domain);
  domainRef.current = domain;

  const runSeqRef = useRef(0);
  const activeJobIdRef = useRef<string | null>(null);
  const activeJobPageRef = useRef<number | null>(null);
  const recentTranslationsRef = useRef<LlmRecentTranslation[]>([]);
  const extractedParasRef = useRef<Map<number, PdfPageParagraph[]>>(new Map());
  const autoRunningRef = useRef(false);
  const inFlightPagesRef = useRef<Set<number>>(new Set());

  const llmConfigured = Boolean(settings.llm.baseUrl.trim() && settings.llm.model.trim());

  const hasTerminalPunctuation = (text: string): boolean => endsWithTerminalPunctuation(text);

  const startsAsStructuralBlock = (text: string): boolean => {
    const clean = text.trim();
    if (!clean) return true;
    if (/^[•·▪◦–—-]\s+/.test(clean)) return true;
    if (
      /^(?:\(\d{1,2}\)|\[\d{1,2}\]|\d{1,2}(?:\.\d{1,2})+\.?|\d{1,2}[.)]|[A-Z]\.\d+|[IVXLCDM]+\.)\s+/.test(
        clean,
      )
    ) {
      return true;
    }
    if (
      clean.length <= 60 &&
      !hasTerminalPunctuation(clean) &&
      /^(?:Abstract|Introduction|Background|Related\s+Work|Methodology|Methods?|Experiments?|Results?|Discussion|Conclusions?|Limitations?|Ethics\s+Statement|Acknowledgm?ents?|References|Appendix)\b/i.test(
        clean,
      )
    ) {
      return true;
    }
    return false;
  };

  const findCrossPageMergeIndices = (
    prevParas: PdfPageParagraph[],
    nextParas: PdfPageParagraph[],
  ): { prevIdx: number; nextIdx: number } | null => {
    if (prevParas.length === 0 || nextParas.length === 0) return null;

    let prevIdx = prevParas.length - 1;
    while (prevIdx >= 0 && (prevParas[prevIdx]!.isCaption || prevParas[prevIdx]!.isFootnote)) {
      prevIdx -= 1;
    }
    if (prevIdx < 0) return null;
    const prevPara = prevParas[prevIdx]!;
    const prevText = prevPara.text.trim();
    if (
      !prevText ||
      prevPara.isHeading ||
      prevPara.isCaption ||
      hasTerminalPunctuation(prevText)
    ) {
      return null;
    }
    if (!prevPara.wrapsToMargin && !/[A-Za-z]-$/.test(prevText)) {
      return null;
    }

    let nextIdx = 0;
    while (nextIdx < nextParas.length && nextParas[nextIdx]!.isCaption) {
      nextIdx += 1;
    }
    if (nextIdx >= nextParas.length) return null;
    const nextPara = nextParas[nextIdx]!;
    const nextText = nextPara.text.trim();
    if (
      !nextText ||
      nextPara.isHeading ||
      nextPara.isCaption ||
      startsAsStructuralBlock(nextText)
    ) {
      return null;
    }
    if (!hasTerminalPunctuation(nextText) && !nextPara.wrapsToMargin) {
      return null;
    }
    if (/[:：]["'”’)\]]*$/.test(prevText) && !/^[a-z]/.test(nextText)) {
      return null;
    }

    return { prevIdx, nextIdx };
  };

  const splitFirstSentenceCarry = (
    text: string,
  ): { carry: string; rest: string } => {
    const clean = text.replace(/\s+/g, ' ').trim();
    if (!clean) return { carry: '', rest: '' };
    const spans = splitIntoSentenceSpans(clean);
    if (spans.length === 0) return { carry: clean, rest: '' };
    const first = spans[0]!;
    const carry = first.text.trim();
    const rest = clean.slice(first.end).trim();
    return { carry, rest };
  };

  const joinSplitSentence = (head: string, tail: string): string => {
    const cleanHead = head.trim();
    const cleanTail = tail.trim();
    if (!cleanTail) return cleanHead;
    if (/[A-Za-z]-$/.test(cleanHead) && /^[a-z]/.test(cleanTail)) {
      return `${cleanHead.slice(0, -1)}${cleanTail}`;
    }
    return `${cleanHead} ${cleanTail}`;
  };

  const getOrExtractPageParagraphs = useCallback(
    async (pageNumber: number, force = false): Promise<PdfPageParagraph[]> => {
      const currentDoc = docRef.current;
      if (!currentDoc || pageNumber < 1 || pageNumber > currentDoc.numPages) return [];
      if (!force) {
        const cached = extractedParasRef.current.get(pageNumber);
        if (cached) return cached;
      }
      const page = await currentDoc.getPage(pageNumber);
      const paras = await extractPdfPageParagraphs(page, pageNumber);
      extractedParasRef.current.set(pageNumber, paras);
      return paras;
    },
    [],
  );

  const cancelActiveJob = useCallback(() => {
    runSeqRef.current += 1;
    autoRunningRef.current = false;
    setAutoRunning(false);
    setActivePageTranslating(null);
    inFlightPagesRef.current.clear();
    if (activeJobIdRef.current) {
      void browser.runtime.sendMessage({
        type: 'LLM_CANCEL_JOB',
        jobId: activeJobIdRef.current,
      });
      activeJobIdRef.current = null;
      activeJobPageRef.current = null;
    }
  }, []);

  const resetAllTranslations = useCallback(() => {
    cancelActiveJob();
    recentTranslationsRef.current = [];
    extractedParasRef.current.clear();
    setPagesMap({});
  }, [cancelActiveJob]);

  useEffect(() => {
    resetAllTranslations();
  }, [doc, resetAllTranslations]);

  useEffect(() => {
    const onMessage = (raw: unknown) => {
      const msg = raw as TabRequest | undefined;
      if (!msg || typeof msg !== 'object' || msg.type !== 'LLM_TRANSLATIONS_CHUNK') {
        return undefined;
      }
      if (!msg.jobId || msg.jobId !== activeJobIdRef.current) return undefined;
      const pageNum = activeJobPageRef.current;
      if (!pageNum) return undefined;

      setPagesMap((prev) => {
        const cur = prev[pageNum];
        if (!cur) return prev;
        const nextTrans = { ...cur.translations };
        let changed = false;
        for (const item of msg.items) {
          const clean = item.translation.trim();
          if (clean && nextTrans[item.id] !== clean) {
            nextTrans[item.id] = clean;
            changed = true;
          }
        }
        if (!changed) return prev;
        return {
          ...prev,
          [pageNum]: { ...cur, translations: nextTrans },
        };
      });
      return undefined;
    };

    const onPageHide = () => {
      if (activeJobIdRef.current) {
        void browser.runtime.sendMessage({
          type: 'LLM_CANCEL_JOB',
          jobId: activeJobIdRef.current,
        });
        activeJobIdRef.current = null;
      }
    };

    browser.runtime.onMessage.addListener(onMessage);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      browser.runtime.onMessage.removeListener(onMessage);
      window.removeEventListener('pagehide', onPageHide);
      if (activeJobIdRef.current) {
        void browser.runtime.sendMessage({
          type: 'LLM_CANCEL_JOB',
          jobId: activeJobIdRef.current,
        });
        activeJobIdRef.current = null;
      }
    };
  }, []);

  const translateSinglePage = useCallback(
    async (pageNumber: number, forceRetranslate = false, seqOverride?: number): Promise<boolean> => {
      const currentDoc = docRef.current;
      if (!currentDoc || pageNumber < 1 || pageNumber > currentDoc.numPages) return false;

      const llm = settingsRef.current.llm;
      if (!llm.baseUrl.trim() || !llm.model.trim()) {
        return false;
      }

      const existing = pagesMapRef.current[pageNumber];
      if (!forceRetranslate && existing?.status === 'done') {
        return true;
      }
      if (!forceRetranslate && inFlightPagesRef.current.has(pageNumber)) {
        return false;
      }

      const seq = seqOverride ?? ++runSeqRef.current;
      inFlightPagesRef.current.add(pageNumber);
      setActivePageTranslating(pageNumber);

      try {
        let rawParagraphs = existing?.paragraphs;
        if (!rawParagraphs || rawParagraphs.length === 0 || forceRetranslate) {
          setPagesMap((prev) => ({
            ...prev,
            [pageNumber]: {
              status: 'extracting',
              paragraphs: prev[pageNumber]?.paragraphs ?? [],
              translations: forceRetranslate ? {} : (prev[pageNumber]?.translations ?? {}),
            },
          }));
          rawParagraphs = await getOrExtractPageParagraphs(pageNumber, forceRetranslate);
          if (seq !== runSeqRef.current) return false;
        } else {
          rawParagraphs = await getOrExtractPageParagraphs(pageNumber, false);
          if (seq !== runSeqRef.current) return false;
        }

        if (rawParagraphs.length === 0) {
          setPagesMap((prev) => ({
            ...prev,
            [pageNumber]: {
              status: 'done',
              paragraphs: [],
              translations: {},
            },
          }));
          return true;
        }

        const [prevPageParas, nextPageParas] = await Promise.all([
          pageNumber > 1 ? getOrExtractPageParagraphs(pageNumber - 1) : Promise.resolve([]),
          pageNumber < currentDoc.numPages
            ? getOrExtractPageParagraphs(pageNumber + 1)
            : Promise.resolve([]),
        ]);
        if (seq !== runSeqRef.current) return false;

        const prevPageLastPara =
          prevPageParas.length > 0 ? prevPageParas[prevPageParas.length - 1] : undefined;
        const nextPageFirstPara = nextPageParas.length > 0 ? nextPageParas[0] : undefined;

        const paragraphs: PdfPageParagraph[] = rawParagraphs.map((p) => ({ ...p }));

        const prevLink = findCrossPageMergeIndices(prevPageParas, rawParagraphs);
        if (prevLink) {
          const target = paragraphs[prevLink.nextIdx]!;
          const { rest } = splitFirstSentenceCarry(target.text);
          if (!rest) {
            target.mergedIntoPrev = true;
            target.text = '';
          } else {
            target.text = rest;
          }
        }

        const nextLink = findCrossPageMergeIndices(rawParagraphs, nextPageParas);
        if (nextLink) {
          const target = paragraphs[nextLink.prevIdx]!;
          if (!target.mergedIntoPrev) {
            const { carry } = splitFirstSentenceCarry(nextPageParas[nextLink.nextIdx]!.text);
            if (carry) {
              target.text = joinSplitSentence(target.text, carry);
            }
          }
        }

        const firstParaId = paragraphs[0]?.id;
        const lastParaId = paragraphs[paragraphs.length - 1]?.id;
        const translatableParagraphs = paragraphs.filter((p) => !p.mergedIntoPrev && p.text.trim());

        const initialTranslations: Record<string, string> = forceRetranslate
          ? {}
          : { ...(pagesMapRef.current[pageNumber]?.translations ?? {}) };

        if (!forceRetranslate) {
          const uncached = translatableParagraphs.filter((p) => !initialTranslations[p.id]);
          if (uncached.length > 0) {
            try {
              const cacheRes = (await browser.runtime.sendMessage({
                type: 'LLM_CACHE_LOOKUP',
                hostname: hostRef.current,
                model: llm.model,
                items: uncached.map((p) => ({ id: p.id, text: p.text })),
              })) as LlmCacheLookupResponse | undefined;
              const hits = cacheRes?.hits ?? {};
              for (const p of uncached) {
                if (hits[p.id]) {
                  initialTranslations[p.id] = hits[p.id]!;
                }
              }
            } catch {
            }
          }
        }

        if (seq !== runSeqRef.current) return false;

        const remaining = translatableParagraphs.filter((p) => !initialTranslations[p.id]);
        setPagesMap((prev) => ({
          ...prev,
          [pageNumber]: {
            status: remaining.length === 0 ? 'done' : 'translating',
            paragraphs,
            translations: initialTranslations,
          },
        }));

        if (remaining.length === 0) {
          return true;
        }

        const batchSize = Math.max(1, llm.batchSize || 12);
        const contextLimit = llm.contextCount ?? 6;
        const collectedTranslations = { ...initialTranslations };

        for (let offset = 0; offset < remaining.length; offset += batchSize) {
          if (seq !== runSeqRef.current) return false;
          const slice = remaining.slice(offset, offset + batchSize);
          const sentences: LlmSentencePayload[] = slice.map((p, idx) => ({
            id: p.id,
            paragraphId: p.id,
            text: p.text,
            order: offset + idx,
          }));

          const contextMap: Record<string, LlmContextWindow> = {};
          for (const p of slice) {
            const pIdx = paragraphs.findIndex((item) => item.id === p.id);
            const prevPara =
              pIdx > 0
                ? paragraphs[pIdx - 1]
                : p.id === firstParaId
                  ? prevPageLastPara
                  : undefined;
            const nextPara =
              pIdx >= 0 && pIdx < paragraphs.length - 1
                ? paragraphs[pIdx + 1]
                : p.id === lastParaId
                  ? nextPageFirstPara
                  : undefined;
            contextMap[p.id] = {
              paragraphId: p.id,
              sentences: [{ id: p.id, paragraphId: p.id, text: p.text, order: pIdx }],
              prevParagraph:
                prevPara && prevPara.text ? { id: prevPara.id, text: prevPara.text } : undefined,
              nextParagraph:
                nextPara && nextPara.text ? { id: nextPara.id, text: nextPara.text } : undefined,
            };
          }

          const jobId = `pdf-llm-${pageNumber}-${seq}-${offset}`;
          activeJobIdRef.current = jobId;
          activeJobPageRef.current = pageNumber;

          const recentSlice =
            contextLimit > 0 && recentTranslationsRef.current.length > 0
              ? recentTranslationsRef.current.slice(-contextLimit)
              : undefined;

          const res = (await browser.runtime.sendMessage({
            type: 'LLM_TRANSLATE_BATCH',
            jobId,
            pageContext: {
              title: titleRef.current,
              hostname: hostRef.current,
              domain: domainRef.current,
              domainLabel: DOMAIN_LABELS[domainRef.current],
              totalSentences: translatableParagraphs.length,
              totalParagraphs: translatableParagraphs.length,
            },
            sentences,
            contextMap,
            recentTranslations: recentSlice,
          })) as LlmTranslateBatchResponse | undefined;

          if (activeJobIdRef.current === jobId) {
            activeJobIdRef.current = null;
            activeJobPageRef.current = null;
          }

          if (seq !== runSeqRef.current) return false;

          if (res?.translated && res.translated.length > 0) {
            for (const item of res.translated) {
              const clean = item.translation.trim();
              if (!clean) continue;
              collectedTranslations[item.id] = clean;
              const srcPara = paragraphs.find((p) => p.id === item.id);
              if (srcPara && contextLimit > 0) {
                recentTranslationsRef.current = recentTranslationsRef.current.filter(
                  (r) => r.id !== item.id,
                );
                recentTranslationsRef.current.push({
                  id: item.id,
                  text: srcPara.text,
                  translation: clean,
                });
              }
            }
            if (contextLimit > 0 && recentTranslationsRef.current.length > contextLimit) {
              recentTranslationsRef.current = recentTranslationsRef.current.slice(-contextLimit);
            }
            setPagesMap((prev) => ({
              ...prev,
              [pageNumber]: {
                status: 'translating',
                paragraphs: paragraphs!,
                translations: { ...collectedTranslations },
              },
            }));
          }

          if (res?.cancelled) return false;
          if (!res?.ok) {
            setPagesMap((prev) => ({
              ...prev,
              [pageNumber]: {
                status: 'error',
                paragraphs: paragraphs!,
                translations: { ...collectedTranslations },
                error: res?.error ?? '大模型翻译失败',
              },
            }));
            return false;
          }
        }

        if (seq !== runSeqRef.current) return false;
        setPagesMap((prev) => ({
          ...prev,
          [pageNumber]: {
            status: 'done',
            paragraphs: paragraphs!,
            translations: { ...collectedTranslations },
          },
        }));
        return true;
      } catch (err) {
        if (seq !== runSeqRef.current) return false;
        const msg = err instanceof Error ? err.message : '翻译请求异常';
        setPagesMap((prev) => ({
          ...prev,
          [pageNumber]: {
            status: 'error',
            paragraphs: prev[pageNumber]?.paragraphs ?? [],
            translations: prev[pageNumber]?.translations ?? {},
            error: msg,
          },
        }));
        return false;
      } finally {
        inFlightPagesRef.current.delete(pageNumber);
        if (seq === runSeqRef.current && !autoRunningRef.current) {
          setActivePageTranslating(null);
        }
      }
    },
    [],
  );

  const startAutoTranslateFrom = useCallback(
    async (startPage: number) => {
      if (!docRef.current || !llmConfigured) return;
      cancelActiveJob();
      const seq = ++runSeqRef.current;
      autoRunningRef.current = true;
      setAutoRunning(true);

      const order: number[] = [];
      for (let p = startPage; p <= numPages; p += 1) order.push(p);
      for (let p = 1; p < startPage; p += 1) order.push(p);

      try {
        for (const pageNum of order) {
          if (seq !== runSeqRef.current || !autoRunningRef.current) break;
          if (pagesMapRef.current[pageNum]?.status === 'done') continue;
          const ok = await translateSinglePage(pageNum, false, seq);
          if (!ok && seq === runSeqRef.current) {
            break;
          }
        }
      } finally {
        if (seq === runSeqRef.current) {
          autoRunningRef.current = false;
          setAutoRunning(false);
          setActivePageTranslating(null);
        }
      }
    },
    [cancelActiveJob, llmConfigured, numPages, translateSinglePage],
  );

  return {
    pagesMap,
    llmConfigured,
    activePageTranslating,
    autoRunning,
    translateSinglePage,
    startAutoTranslateFrom,
    cancelActiveJob,
    resetAllTranslations,
  };
}
