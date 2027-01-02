import { AnimatePresence, motion } from 'motion/react';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import { type ChangeEvent, type DragEvent, useCallback, useEffect, useRef, useState } from 'react';
import { BookIcon, InfoIcon, SparklesIcon, TranslateIcon, UploadIcon } from '../../components/Icons';
import { M3LoadingIndicator } from '../../components/M3LoadingIndicator';
import { applyM3TokensToElement } from '../../lib/material-you';
import { M3_EASE_DECELERATE, M3_SPRING_EXPRESSIVE } from '../../lib/motion';
import { getSettings, onSettingsChanged } from '../../lib/storage';
import { DEFAULT_SETTINGS, type UserSettings } from '../../lib/types';
import type { PdfPageParagraph } from './pdfContext';
import { PdfPageView } from './PdfPageView';
import { PdfTranslationPage } from './PdfTranslationPage';
import { PdfVocabSidebar } from './PdfVocabSidebar';
import { usePdfBilingual } from './usePdfBilingual';
import { usePdfTranslator } from './usePdfTranslator';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

type PdfViewMode = 'read' | 'vocab' | 'bilingual';

const PDF_BILINGUAL_NOTICE_KEY = 'pt_pdf_bilingual_notice_dismissed';

function extractFileNameFromUrl(rawUrl: string): string {
  try {
    const url = new URL(rawUrl);
    const seg = url.pathname.split('/').filter(Boolean).pop() ?? '';
    const decoded = decodeURIComponent(seg);
    return decoded || url.hostname;
  } catch {
    return '在线 PDF 文档';
  }
}

export default function App() {
  const [settings, setSettings] = useState<UserSettings>(DEFAULT_SETTINGS);
  const [doc, setDoc] = useState<pdfjsLib.PDFDocumentProxy | null>(null);
  const [docTitle, setDocTitle] = useState('PDF 阅读器');
  const [numPages, setNumPages] = useState(0);
  const [currentPage, setCurrentPage] = useState(1);
  const [pageInput, setPageInput] = useState('1');
  const [scale, setScale] = useState(1.25);
  const [baseSize, setBaseSize] = useState<{ w: number; h: number }>({ w: 612, h: 792 });
  const [pageSizes, setPageSizes] = useState<Record<number, { w: number; h: number }>>({});
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [dragActive, setDragActive] = useState(false);
  const [highlightEnabled, setHighlightEnabled] = useState(true);
  const [viewMode, setViewMode] = useState<PdfViewMode>('read');
  const viewModeRef = useRef<PdfViewMode>('read');
  viewModeRef.current = viewMode;
  const [hoveredParagraph, setHoveredParagraph] = useState<PdfPageParagraph | null>(null);
  const [sourceHostname, setSourceHostname] = useState('pdf-local');
  const [noticeDismissedForever, setNoticeDismissedForever] = useState(true);
  const [noticeClosed, setNoticeClosed] = useState(false);

  const { highlightTextLayer, highlightVersion, markKnownItem, closeOverlay, overlay } =
    usePdfTranslator({
      settings,
      highlightEnabled,
      docTitle,
      sourceHostname,
    });

  const {
    pagesMap,
    llmConfigured,
    activePageTranslating,
    autoRunning,
    translateSinglePage,
    startAutoTranslateFrom,
    cancelActiveJob,
  } = usePdfBilingual({
    doc,
    numPages,
    docTitle,
    sourceHostname,
    settings,
  });

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pageElementsRef = useRef<Map<number, HTMLDivElement>>(new Map());
  const visibleRatiosRef = useRef<Map<number, number>>(new Map());
  const loadingTaskRef = useRef<pdfjsLib.PDFDocumentLoadingTask | null>(null);
  const loadSeqRef = useRef(0);

  useEffect(() => {
    void getSettings().then(setSettings);
    return onSettingsChanged(setSettings);
  }, []);

  useEffect(() => {
    void browser.storage.local
      .get(PDF_BILINGUAL_NOTICE_KEY)
      .then((res) => {
        setNoticeDismissedForever(Boolean(res[PDF_BILINGUAL_NOTICE_KEY]));
      })
      .catch(() => {
        setNoticeDismissedForever(false);
      });
  }, []);

  const dismissNoticeForever = useCallback(() => {
    setNoticeDismissedForever(true);
    void browser.storage.local.set({ [PDF_BILINGUAL_NOTICE_KEY]: true }).catch(() => {});
  }, []);

  useEffect(() => {
    applyM3TokensToElement(document.documentElement, settings.seedColor, settings.themeMode);
  }, [settings.seedColor, settings.themeMode]);

  useEffect(() => {
    const handleCopy = (e: ClipboardEvent) => {
      const sel = window.getSelection();
      if (!sel || sel.isCollapsed || sel.rangeCount === 0) return;
      const anchorEl =
        sel.anchorNode?.nodeType === Node.ELEMENT_NODE
          ? (sel.anchorNode as Element)
          : sel.anchorNode?.parentElement;
      if (!anchorEl?.closest('.textLayer')) return;
      const raw = sel.toString();
      if (!raw) return;
      const cleaned = raw
        .replace(/\r\n?/g, '\n')
        .split('\n')
        .map((line) => line.replace(/[ \t\u00a0]+/g, ' ').trim())
        .join('\n')
        .replace(/\n{3,}/g, '\n\n')
        .trim();
      if (!cleaned) return;
      e.clipboardData?.setData('text/plain', cleaned);
      e.preventDefault();
    };
    document.addEventListener('copy', handleCopy);
    return () => {
      document.removeEventListener('copy', handleCopy);
    };
  }, []);

  const computeFitScale = useCallback((pageWidth: number, mode: PdfViewMode): number => {
    const vw = window.innerWidth || 1280;
    let available: number;
    if (mode === 'bilingual') {
      available = Math.max(300, Math.min(720, (vw - 72) / 2));
    } else if (mode === 'vocab') {
      available = Math.max(320, Math.min(880, vw - 350));
    } else {
      available = Math.max(320, Math.min(960, vw - 64));
    }
    const raw = available / pageWidth;
    return Math.round(Math.max(0.55, Math.min(2.2, raw)) * 20) / 20;
  }, []);

  const openPdfBytes = useCallback(
    async (bytes: ArrayBuffer, title: string) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);

      try {
        closeOverlay();
        const loadingTask = pdfjsLib.getDocument({ data: new Uint8Array(bytes) });
        const loadedDoc = await loadingTask.promise;
        if (seq !== loadSeqRef.current) {
          void loadingTask.destroy();
          return;
        }

        const prevTask = loadingTaskRef.current;
        if (prevTask) {
          void prevTask.destroy();
        }
        loadingTaskRef.current = loadingTask;
        visibleRatiosRef.current.clear();

        const firstPage = await loadedDoc.getPage(1);
        const vp = firstPage.getViewport({ scale: 1 });
        if (seq !== loadSeqRef.current) return;

        setBaseSize({ w: vp.width, h: vp.height });
        setPageSizes({});
        setHoveredParagraph(null);
        setScale(computeFitScale(vp.width, viewModeRef.current));
        setDoc(loadedDoc);
        setNumPages(loadedDoc.numPages);
        setCurrentPage(1);
        setPageInput('1');
        setDocTitle(title);
        document.title = `${title} · 局部翻译`;
        window.scrollTo({ top: 0 });
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : 'PDF 解析失败';
        setError(`无法打开 PDF：${msg}`);
      } finally {
        if (seq === loadSeqRef.current) {
          setLoading(false);
        }
      }
    },
    [computeFitScale, closeOverlay],
  );

  const openPdfFromUrl = useCallback(
    async (url: string) => {
      const seq = ++loadSeqRef.current;
      setLoading(true);
      setError(null);
      const title = extractFileNameFromUrl(url);
      try {
        setSourceHostname(new URL(url).hostname || 'pdf-online');
      } catch {
        setSourceHostname('pdf-online');
      }
      try {
        const res = await fetch(url, { credentials: 'include' });
        if (!res.ok) {
          throw new Error(`服务器返回状态码 ${res.status}`);
        }
        const bytes = await res.arrayBuffer();
        if (seq !== loadSeqRef.current) return;
        await openPdfBytes(bytes, title);
      } catch (err) {
        if (seq !== loadSeqRef.current) return;
        const msg = err instanceof Error ? err.message : '网络请求失败';
        setError(`在线 PDF 加载失败（${msg}），你可以将其下载后直接拖入此页面打开`);
        setLoading(false);
      }
    },
    [openPdfBytes],
  );

  const openPdfFromUrlRef = useRef(openPdfFromUrl);
  openPdfFromUrlRef.current = openPdfFromUrl;

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const src = params.get('src')?.trim();
    if (src && /^https?:\/\//i.test(src)) {
      void openPdfFromUrlRef.current(src);
    }
    return () => {
      if (loadingTaskRef.current) {
        void loadingTaskRef.current.destroy();
        loadingTaskRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (viewMode !== 'bilingual' || !doc || !llmConfigured) return;
    if (autoRunning || activePageTranslating !== null) return;
    const curState = pagesMap[currentPage];
    if (!curState || curState.status === 'idle') {
      void translateSinglePage(currentPage, false);
    }
  }, [
    viewMode,
    doc,
    llmConfigured,
    currentPage,
    pagesMap,
    autoRunning,
    activePageTranslating,
    translateSinglePage,
  ]);

  const handleFileSelected = useCallback(
    async (file: File | undefined) => {
      if (!file) return;
      if (!file.name.toLowerCase().endsWith('.pdf') && file.type !== 'application/pdf') {
        setError('请选择扩展名为 .pdf 的文件');
        return;
      }
      const bytes = await file.arrayBuffer();
      setSourceHostname('pdf-local');
      await openPdfBytes(bytes, file.name);
    },
    [openPdfBytes],
  );

  function handleFileInputChange(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0];
    e.target.value = '';
    void handleFileSelected(file);
  }

  function handleDragOver(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    if (!dragActive) setDragActive(true);
  }

  function handleDragLeave(e: DragEvent<HTMLDivElement>) {
    if (e.currentTarget === e.target) {
      setDragActive(false);
    }
  }

  function handleDrop(e: DragEvent<HTMLDivElement>) {
    e.preventDefault();
    setDragActive(false);
    const file = e.dataTransfer.files?.[0];
    void handleFileSelected(file);
  }

  const registerElement = useCallback((pageNumber: number, el: HTMLDivElement | null) => {
    if (el) {
      pageElementsRef.current.set(pageNumber, el);
    } else {
      pageElementsRef.current.delete(pageNumber);
    }
  }, []);

  const handlePageVisible = useCallback((pageNumber: number, ratio: number) => {
    if (ratio > 0) {
      visibleRatiosRef.current.set(pageNumber, ratio);
    } else {
      visibleRatiosRef.current.delete(pageNumber);
    }
    let bestPage = 0;
    let bestRatio = -1;
    for (const [p, r] of visibleRatiosRef.current.entries()) {
      if (r > bestRatio) {
        bestRatio = r;
        bestPage = p;
      }
    }
    if (bestPage > 0) {
      setCurrentPage(bestPage);
      setPageInput(String(bestPage));
    }
  }, []);

  const handlePageSized = useCallback((pageNumber: number, size: { w: number; h: number }) => {
    setPageSizes((prev) => {
      const cur = prev[pageNumber];
      if (cur && cur.w === size.w && cur.h === size.h) return prev;
      return { ...prev, [pageNumber]: size };
    });
  }, []);

  function jumpToPage(target: number) {
    if (numPages <= 0) return;
    const clamped = Math.max(1, Math.min(numPages, Math.round(target)));
    setCurrentPage(clamped);
    setPageInput(String(clamped));
    const el = pageElementsRef.current.get(clamped);
    if (el) {
      el.scrollIntoView({ behavior: 'smooth', block: 'start' });
    }
  }

  function adjustScale(delta: number) {
    setScale((prev) => Math.round(Math.max(0.5, Math.min(2.6, prev + delta)) * 20) / 20);
  }

  function switchViewMode(nextMode: PdfViewMode) {
    if (nextMode === viewMode) return;
    if (viewMode === 'bilingual' && nextMode !== 'bilingual') {
      cancelActiveJob();
      setHoveredParagraph(null);
    }
    setViewMode(nextMode);
    if (doc) {
      setScale(computeFitScale(baseSize.w, nextMode));
    }
  }

  const handleTextLayerReady = useCallback(
    (_pageNumber: number, textLayer: HTMLElement) => {
      highlightTextLayer(textLayer);
    },
    [highlightTextLayer],
  );

  return (
    <div
      className="pdf-shell"
      onDragOver={handleDragOver}
      onDragLeave={handleDragLeave}
      onDrop={handleDrop}
    >
      {overlay}
      <header className="pdf-topbar">
        <div className="pdf-brand">
          <div className="pdf-brand-icon">
            <TranslateIcon size={18} />
          </div>
          <div className="pdf-doc-title" title={docTitle}>
            {docTitle}
          </div>
        </div>

        <div className="pdf-controls">
          {numPages > 0 && (
            <>
              <AnimatePresence initial={false}>
                {viewMode === 'bilingual' && llmConfigured && (
                  <motion.button
                    key="pdf-auto-trans-btn"
                    type="button"
                    className={
                      autoRunning ? 'm3-btn-surface pdf-open-btn' : 'm3-btn-filled pdf-open-btn'
                    }
                    initial={{ opacity: 0, scale: 0.92 }}
                    animate={{ opacity: 1, scale: 1 }}
                    exit={{ opacity: 0, scale: 0.92 }}
                    transition={{ duration: 0.16, ease: M3_EASE_DECELERATE }}
                    onClick={() => {
                      if (autoRunning || activePageTranslating !== null) {
                        cancelActiveJob();
                      } else {
                        void startAutoTranslateFrom(currentPage);
                      }
                    }}
                  >
                    <SparklesIcon size={14} />
                    <span>
                      {autoRunning
                        ? `暂停 · 第 ${activePageTranslating ?? currentPage} 页`
                        : activePageTranslating !== null
                          ? `翻译第 ${activePageTranslating} 页中`
                          : '连续翻全书'}
                    </span>
                  </motion.button>
                )}
              </AnimatePresence>

              <div className="m3-segmented pdf-mode-segmented">
                {(
                  [
                    { id: 'read', label: '纯阅读' },
                    { id: 'vocab', label: '伴读' },
                    { id: 'bilingual', label: '翻译' },
                  ] as Array<{ id: PdfViewMode; label: string }>
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    className="m3-segmented-btn pdf-mode-btn"
                    data-active={viewMode === opt.id}
                    onClick={() => switchViewMode(opt.id)}
                  >
                    {viewMode === opt.id && (
                      <motion.span
                        layoutId="pdf-view-mode-pill"
                        className="m3-segmented-pill"
                        transition={M3_SPRING_EXPRESSIVE}
                      />
                    )}
                    <span>{opt.label}</span>
                  </button>
                ))}
              </div>

              <div className="pdf-control-group">
                <button
                  type="button"
                  className="pdf-icon-btn"
                  disabled={currentPage <= 1}
                  onClick={() => jumpToPage(currentPage - 1)}
                >
                  ‹
                </button>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const parsed = Number.parseInt(pageInput, 10);
                    if (Number.isFinite(parsed)) {
                      jumpToPage(parsed);
                    } else {
                      setPageInput(String(currentPage));
                    }
                  }}
                >
                  <input
                    type="text"
                    inputMode="numeric"
                    className="pdf-page-input"
                    value={pageInput}
                    onChange={(e) => setPageInput(e.target.value)}
                    onBlur={() => setPageInput(String(currentPage))}
                  />
                </form>
                <span className="pdf-page-total">/ {numPages}</span>
                <button
                  type="button"
                  className="pdf-icon-btn"
                  disabled={currentPage >= numPages}
                  onClick={() => jumpToPage(currentPage + 1)}
                >
                  ›
                </button>
              </div>

              <div className="pdf-control-group">
                <button
                  type="button"
                  className="pdf-icon-btn"
                  disabled={scale <= 0.55}
                  onClick={() => adjustScale(-0.15)}
                >
                  −
                </button>
                <span className="pdf-scale-label">{Math.round(scale * 100)}%</span>
                <button
                  type="button"
                  className="pdf-icon-btn"
                  disabled={scale >= 2.55}
                  onClick={() => adjustScale(0.15)}
                >
                  +
                </button>
                <button
                  type="button"
                  className="pdf-icon-btn"
                  onClick={() => setScale(computeFitScale(baseSize.w, viewMode))}
                >
                  适宽
                </button>
              </div>

              <button
                type="button"
                className={
                  highlightEnabled ? 'm3-btn-tonal pdf-open-btn' : 'm3-btn-surface pdf-open-btn'
                }
                onClick={() => setHighlightEnabled((v) => !v)}
              >
                <SparklesIcon size={14} />
                <span>{highlightEnabled ? '高亮开' : '高亮关'}</span>
              </button>
            </>
          )}

          <button
            type="button"
            className="m3-btn-tonal pdf-open-btn"
            onClick={() => fileInputRef.current?.click()}
          >
            <UploadIcon size={15} />
            <span>打开 PDF</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept=".pdf,application/pdf"
            style={{ display: 'none' }}
            onChange={handleFileInputChange}
          />
        </div>
      </header>

      {dragActive && <div className="pdf-drag-overlay">松开鼠标打开 PDF 文件</div>}

      {loading ? (
        <div className="pdf-empty-wrap">
          <M3LoadingIndicator size={48} label="正在加载 PDF 文档…" />
        </div>
      ) : !doc ? (
        <div className="pdf-empty-wrap">
          <div className="pdf-drop-card" data-drag={dragActive}>
            <div className="pdf-drop-icon">
              <BookIcon size={28} />
            </div>
            <div className="pdf-drop-title">把本地 PDF 拖到这里即可阅读</div>
            <div className="pdf-drop-desc">
              文件完全在本地浏览器中解析渲染，不会上传到任何服务器。
            </div>
            {error && <div className="pdf-error-box">{error}</div>}
            <button
              type="button"
              className="m3-btn-filled"
              onClick={() => fileInputRef.current?.click()}
            >
              <UploadIcon size={16} />
              <span>选择本地 PDF 文件</span>
            </button>
          </div>
        </div>
      ) : (
        <div className="pdf-workspace" data-mode={viewMode}>
          <main className="pdf-stage">
            <AnimatePresence initial={false}>
              {viewMode === 'bilingual' && !noticeDismissedForever && !noticeClosed && (
                <motion.div
                  key="pdf-bilingual-notice"
                  className="pdf-notice-wrap"
                  initial={{ opacity: 0, height: 0, marginBottom: -18 }}
                  animate={{ opacity: 1, height: 'auto', marginBottom: 0 }}
                  exit={{ opacity: 0, height: 0, marginBottom: -18 }}
                  transition={{ duration: 0.24, ease: M3_EASE_DECELERATE }}
                >
                  <div className="pdf-notice-banner">
                    <span className="pdf-notice-icon">
                      <InfoIcon size={17} />
                    </span>
                    <span className="pdf-notice-text">
                      <strong className="pdf-notice-lead">
                        局部翻译可能不会翻译 PDF 内的部分标题
                      </strong>
                      ，同时会自动跳过公式、页码与过短片段，需要时可直接划词查看。
                    </span>
                    <div className="pdf-notice-actions">
                      <button
                        type="button"
                        className="pdf-notice-btn"
                        onClick={() => setNoticeClosed(true)}
                      >
                        关闭
                      </button>
                      <button
                        type="button"
                        className="pdf-notice-btn pdf-notice-btn-tonal"
                        onClick={dismissNoticeForever}
                      >
                        以后不再显示
                      </button>
                    </div>
                  </div>
                </motion.div>
              )}
            </AnimatePresence>
            {error && (
              <div className="pdf-error-box" style={{ maxWidth: 640 }}>
                {error}
              </div>
            )}
            {Array.from({ length: numPages }, (_, idx) => idx + 1).map((pageNum) => {
              const pSize = pageSizes[pageNum] ?? {
                w: Math.round(baseSize.w * scale),
                h: Math.round(baseSize.h * scale),
              };
              const pageTrans = pagesMap[pageNum];

              if (viewMode === 'bilingual') {
                return (
                  <div key={pageNum} className="pdf-bilingual-row">
                    <PdfPageView
                      doc={doc}
                      pageNumber={pageNum}
                      scale={scale}
                      baseWidth={baseSize.w}
                      baseHeight={baseSize.h}
                      paragraphs={pageTrans?.paragraphs}
                      hoveredParagraph={hoveredParagraph}
                      onHoverParagraph={setHoveredParagraph}
                      onVisible={handlePageVisible}
                      registerElement={registerElement}
                      onTextLayerReady={handleTextLayerReady}
                      onPageSized={handlePageSized}
                    />
                    <PdfTranslationPage
                      pageNumber={pageNum}
                      width={pSize.w}
                      minHeight={pSize.h}
                      state={pageTrans}
                      llmConfigured={llmConfigured}
                      hoveredParagraphId={hoveredParagraph?.id ?? null}
                      onHoverParagraph={setHoveredParagraph}
                      onTranslatePage={(p, force) => {
                        void translateSinglePage(p, Boolean(force));
                      }}
                      onOpenLlmSettings={() => {
                        void browser.runtime.sendMessage({
                          type: 'OPEN_OPTIONS_PAGE',
                          hash: 'llm',
                        });
                      }}
                    />
                  </div>
                );
              }

              return (
                <PdfPageView
                  key={pageNum}
                  doc={doc}
                  pageNumber={pageNum}
                  scale={scale}
                  baseWidth={baseSize.w}
                  baseHeight={baseSize.h}
                  onVisible={handlePageVisible}
                  registerElement={registerElement}
                  onTextLayerReady={handleTextLayerReady}
                  onPageSized={handlePageSized}
                />
              );
            })}
          </main>

          {viewMode === 'vocab' && (
            <PdfVocabSidebar
              currentPage={currentPage}
              refreshTick={highlightVersion}
              highlightEnabled={highlightEnabled && settings.enabled}
              hostname={sourceHostname}
              domain="general"
              onMarkKnown={markKnownItem}
            />
          )}
        </div>
      )}
    </div>
  );
}
