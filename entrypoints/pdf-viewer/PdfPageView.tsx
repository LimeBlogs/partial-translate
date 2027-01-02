import { type PDFDocumentProxy, TextLayer } from 'pdfjs-dist';
import { type CSSProperties, type MouseEvent, useEffect, useRef, useState } from 'react';
import type { PdfPageParagraph } from './pdfContext';
import { registerPdfTextLayer } from './pdfSelection';

interface PdfPageViewProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  baseWidth: number;
  baseHeight: number;
  paragraphs?: PdfPageParagraph[];
  hoveredParagraph?: PdfPageParagraph | null;
  onHoverParagraph?: (paragraph: PdfPageParagraph | null) => void;
  onVisible?: (pageNumber: number, ratio: number) => void;
  registerElement?: (pageNumber: number, el: HTMLDivElement | null) => void;
  onTextLayerReady?: (pageNumber: number, textLayer: HTMLElement) => void;
  onPageSized?: (pageNumber: number, size: { w: number; h: number }) => void;
}

export function PdfPageView({
  doc,
  pageNumber,
  scale,
  baseWidth,
  baseHeight,
  paragraphs,
  hoveredParagraph,
  onHoverParagraph,
  onVisible,
  registerElement,
  onTextLayerReady,
  onPageSized,
}: PdfPageViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasWrapRef = useRef<HTMLDivElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
  const onTextLayerReadyRef = useRef(onTextLayerReady);
  onTextLayerReadyRef.current = onTextLayerReady;
  const onPageSizedRef = useRef(onPageSized);
  onPageSizedRef.current = onPageSized;
  const [inRange, setInRange] = useState(pageNumber <= 3);
  const [pageSize, setPageSize] = useState<{ w: number; h: number }>({
    w: Math.round(baseWidth * scale),
    h: Math.round(baseHeight * scale),
  });

  useEffect(() => {
    setPageSize({
      w: Math.round(baseWidth * scale),
      h: Math.round(baseHeight * scale),
    });
  }, [baseWidth, baseHeight, scale]);

  useEffect(() => {
    const el = hostRef.current;
    registerElement?.(pageNumber, el);
    return () => {
      registerElement?.(pageNumber, null);
    };
  }, [pageNumber, registerElement]);

  useEffect(() => {
    const el = hostRef.current;
    if (!el) return;

    const rangeObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        setInRange(entry.isIntersecting);
      },
      { rootMargin: '650px 0px' },
    );
    rangeObserver.observe(el);

    const visibleObserver = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (!entry) return;
        onVisible?.(pageNumber, entry.isIntersecting ? entry.intersectionRatio : 0);
      },
      { threshold: [0, 0.25, 0.5, 0.75, 1] },
    );
    visibleObserver.observe(el);

    return () => {
      rangeObserver.disconnect();
      visibleObserver.disconnect();
    };
  }, [pageNumber, onVisible]);

  useEffect(() => {
    if (!inRange) {
      if (canvasWrapRef.current) {
        canvasWrapRef.current.replaceChildren();
      }
      if (textLayerRef.current) {
        textLayerRef.current.replaceChildren();
      }
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayer: TextLayer | null = null;
    let unregisterSelection: (() => void) | null = null;

    void (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const cssW = Math.round(viewport.width);
        const cssH = Math.round(viewport.height);
        setPageSize((prev) => (prev.w === cssW && prev.h === cssH ? prev : { w: cssW, h: cssH }));
        onPageSizedRef.current?.(pageNumber, { w: cssW, h: cssH });

        const wrap = canvasWrapRef.current;
        if (!wrap || cancelled) return;

        const baseScale = Math.min(3, Math.max(window.devicePixelRatio || 1, 2));
        const maxPixels = 12_000_000;
        const pageArea = Math.max(1, viewport.width * viewport.height);
        const outputScale =
          pageArea * baseScale * baseScale > maxPixels
            ? Math.max(1, Math.sqrt(maxPixels / pageArea))
            : baseScale;

        const nextCanvas = document.createElement('canvas');
        nextCanvas.className = 'pdf-page-canvas';
        nextCanvas.width = Math.floor(viewport.width * outputScale);
        nextCanvas.height = Math.floor(viewport.height * outputScale);
        nextCanvas.style.width = `${viewport.width}px`;
        nextCanvas.style.height = `${viewport.height}px`;

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        renderTask = page.render({
          canvas: nextCanvas,
          viewport,
          transform,
        });
        await renderTask.promise;
        if (cancelled) {
          nextCanvas.width = 0;
          nextCanvas.height = 0;
          return;
        }

        if (canvasWrapRef.current) {
          canvasWrapRef.current.replaceChildren(nextCanvas);
        }

        const textContainer = textLayerRef.current;
        if (!textContainer) return;
        textContainer.replaceChildren();

        const textContent = await page.getTextContent();
        if (cancelled) return;

        textLayer = new TextLayer({
          textContentSource: textContent,
          container: textContainer,
          viewport,
        });
        await textLayer.render();
        if (cancelled) return;

        const spans = Array.from(textContainer.querySelectorAll<HTMLSpanElement>('span'));
        for (const span of spans) {
          if (span.childNodes.length !== 1 || span.firstChild?.nodeType !== Node.TEXT_NODE) {
            continue;
          }
          const raw = span.firstChild.nodeValue ?? '';
          if (raw && !/\S/.test(raw)) {
            const rect = span.getBoundingClientRect();
            if (raw.length >= 2 || (rect.height > 0 && rect.width > rect.height * 1.1)) {
              span.classList.add('pdf-ws-noop');
            }
          }
        }

        const endOfContent = document.createElement('div');
        endOfContent.className = 'endOfContent';
        textContainer.appendChild(endOfContent);
        unregisterSelection = registerPdfTextLayer(textContainer, endOfContent);
        onTextLayerReadyRef.current?.(pageNumber, textContainer);
      } catch {
      }
    })();

    return () => {
      cancelled = true;
      unregisterSelection?.();
      unregisterSelection = null;
      try {
        renderTask?.cancel();
      } catch {
      }
      try {
        textLayer?.cancel();
      } catch {
      }
    };
  }, [doc, pageNumber, scale, inRange]);

  function handlePointerMove(e: MouseEvent<HTMLDivElement>) {
    if (!onHoverParagraph || !paragraphs || paragraphs.length === 0) return;
    const host = hostRef.current;
    if (!host) return;
    const rect = host.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return;
    const xr = (e.clientX - rect.left) / rect.width;
    const yr = (e.clientY - rect.top) / rect.height;
    const hit =
      paragraphs.find(
        (p) =>
          xr >= p.leftRatio - 0.015 &&
          xr <= p.rightRatio + 0.015 &&
          yr >= p.topRatio - 0.008 &&
          yr <= p.bottomRatio + 0.008,
      ) ?? null;
    if (hit?.id !== hoveredParagraph?.id) {
      onHoverParagraph(hit);
    }
  }

  const activeHighlight =
    hoveredParagraph && hoveredParagraph.pageNumber === pageNumber ? hoveredParagraph : null;

  return (
    <div
      ref={hostRef}
      className="pdf-page-shell"
      data-page-number={pageNumber}
      onMouseMove={handlePointerMove}
      onMouseLeave={() => {
        if (hoveredParagraph?.pageNumber === pageNumber) {
          onHoverParagraph?.(null);
        }
      }}
      style={
        {
          width: pageSize.w,
          height: pageSize.h,
          '--user-unit': 1,
          '--scale-factor': scale,
          '--total-scale-factor': scale,
          '--scale-round-x': '1px',
          '--scale-round-y': '1px',
        } as CSSProperties
      }
    >
      <div ref={canvasWrapRef} className="pdf-canvas-wrap" />
      {activeHighlight && (
        <div
          className="pdf-para-highlight"
          style={{
            left: `${Math.max(0, activeHighlight.leftRatio * 100 - 0.8)}%`,
            top: `${Math.max(0, activeHighlight.topRatio * 100 - 0.5)}%`,
            width: `${Math.min(100, (activeHighlight.rightRatio - activeHighlight.leftRatio) * 100 + 1.6)}%`,
            height: `${Math.min(100, (activeHighlight.bottomRatio - activeHighlight.topRatio) * 100 + 1.0)}%`,
          }}
        />
      )}
      <div ref={textLayerRef} className="textLayer" lang="en" />
      <span className="pdf-page-badge">{pageNumber}</span>
    </div>
  );
}
