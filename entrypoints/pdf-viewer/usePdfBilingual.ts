import type { PDFDocumentProxy } from 'pdfjs-dist';
import { useCallback, useEffect, useRef, useState } from 'react';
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
import { extractPdfPageParagraphs, type PdfPageParagraph } from './pdfContext';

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
  const autoRunningRef = useRef(false);
  const inFlightPagesRef = useRef<Set<number>>(new Set());

  const llmConfigured = Boolean(settings.llm.baseUrl.trim() && settings.llm.model.trim());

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
        let paragraphs = existing?.paragraphs;
        if (!paragraphs || paragraphs.length === 0 || forceRetranslate) {
          setPagesMap((prev) => ({
            ...prev,
            [pageNumber]: {
              status: 'extracting',
              paragraphs: prev[pageNumber]?.paragraphs ?? [],
              translations: forceRetranslate ? {} : (prev[pageNumber]?.translations ?? {}),
            },
          }));
          const page = await currentDoc.getPage(pageNumber);
          if (seq !== runSeqRef.current) return false;
          paragraphs = await extractPdfPageParagraphs(page, pageNumber);
          if (seq !== runSeqRef.current) return false;
        }

        if (paragraphs.length === 0) {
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

        const initialTranslations: Record<string, string> = forceRetranslate
          ? {}
          : { ...(pagesMapRef.current[pageNumber]?.translations ?? {}) };

        if (!forceRetranslate) {
          const uncached = paragraphs.filter((p) => !initialTranslations[p.id]);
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

        const remaining = paragraphs.filter((p) => !initialTranslations[p.id]);
        setPagesMap((prev) => ({
          ...prev,
          [pageNumber]: {
            status: remaining.length === 0 ? 'done' : 'translating',
            paragraphs: paragraphs!,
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
            const prevPara = pIdx > 0 ? paragraphs[pIdx - 1] : undefined;
            const nextPara = pIdx >= 0 && pIdx < paragraphs.length - 1 ? paragraphs[pIdx + 1] : undefined;
            contextMap[p.id] = {
              paragraphId: p.id,
              sentences: [{ id: p.id, paragraphId: p.id, text: p.text, order: pIdx }],
              prevParagraph: prevPara ? { id: prevPara.id, text: prevPara.text } : undefined,
              nextParagraph: nextPara ? { id: nextPara.id, text: nextPara.text } : undefined,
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
              title: `${titleRef.current} (Page ${pageNumber})`,
              hostname: hostRef.current,
              domain: domainRef.current,
              domainLabel: DOMAIN_LABELS[domainRef.current],
              totalSentences: paragraphs.length,
              totalParagraphs: paragraphs.length,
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
