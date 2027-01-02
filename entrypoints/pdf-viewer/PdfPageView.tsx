import { type PDFDocumentProxy, TextLayer } from 'pdfjs-dist';
import { type CSSProperties, useEffect, useRef, useState } from 'react';

interface PdfPageViewProps {
  doc: PDFDocumentProxy;
  pageNumber: number;
  scale: number;
  baseWidth: number;
  baseHeight: number;
  onVisible?: (pageNumber: number, ratio: number) => void;
  registerElement?: (pageNumber: number, el: HTMLDivElement | null) => void;
}

export function PdfPageView({
  doc,
  pageNumber,
  scale,
  baseWidth,
  baseHeight,
  onVisible,
  registerElement,
}: PdfPageViewProps) {
  const hostRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const textLayerRef = useRef<HTMLDivElement | null>(null);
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
      const canvas = canvasRef.current;
      if (canvas) {
        canvas.width = 0;
        canvas.height = 0;
      }
      if (textLayerRef.current) {
        textLayerRef.current.replaceChildren();
      }
      return;
    }

    let cancelled = false;
    let renderTask: { cancel: () => void; promise: Promise<void> } | null = null;
    let textLayer: TextLayer | null = null;

    void (async () => {
      try {
        const page = await doc.getPage(pageNumber);
        if (cancelled) return;

        const viewport = page.getViewport({ scale });
        const cssW = Math.round(viewport.width);
        const cssH = Math.round(viewport.height);
        setPageSize((prev) => (prev.w === cssW && prev.h === cssH ? prev : { w: cssW, h: cssH }));

        const canvas = canvasRef.current;
        if (!canvas || cancelled) return;

        const baseScale = Math.min(3, Math.max(window.devicePixelRatio || 1, 2));
        const maxPixels = 12_000_000;
        const pageArea = Math.max(1, viewport.width * viewport.height);
        const outputScale =
          pageArea * baseScale * baseScale > maxPixels
            ? Math.max(1, Math.sqrt(maxPixels / pageArea))
            : baseScale;

        canvas.width = Math.floor(viewport.width * outputScale);
        canvas.height = Math.floor(viewport.height * outputScale);
        canvas.style.width = `${viewport.width}px`;
        canvas.style.height = `${viewport.height}px`;

        const transform = outputScale !== 1 ? [outputScale, 0, 0, outputScale, 0, 0] : undefined;
        renderTask = page.render({
          canvas,
          viewport,
          transform,
        });
        await renderTask.promise;
        if (cancelled) return;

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
        const isWhitespaceOnly = (el: HTMLSpanElement) => !/\S/.test(el.textContent ?? '');
        const findNextVisibleSpan = (fromIdx: number): HTMLSpanElement | null => {
          for (let j = fromIdx + 1; j < spans.length; j += 1) {
            const candidate = spans[j]!;
            if (!isWhitespaceOnly(candidate)) return candidate;
          }
          return null;
        };

        for (let i = 0; i < spans.length; i += 1) {
          const span = spans[i]!;
          if (span.childNodes.length !== 1 || span.firstChild?.nodeType !== Node.TEXT_NODE) {
            continue;
          }
          const raw = span.firstChild.nodeValue ?? '';
          if (!raw) continue;

          if (!/\S/.test(raw)) {
            const rect = span.getBoundingClientRect();
            const nextVisible = findNextVisibleSpan(i);
            const nextRect = nextVisible?.getBoundingClientRect();
            const atLineEnd =
              !nextRect ||
              rect.height === 0 ||
              Math.abs(nextRect.top - rect.top) > Math.max(rect.height, nextRect.height) * 0.55 ||
              nextRect.left < rect.left - 4;
            const isStretchedBlank = rect.height > 0 && rect.width > rect.height * 1.1;
            if (atLineEnd || isStretchedBlank || raw.length >= 2) {
              span.classList.add('pdf-ws-noop');
            }
            continue;
          }

          const trailMatch = raw.match(/([ \t\u00a0]+)$/);
          if (trailMatch && trailMatch[1]) {
            const nextVisible = findNextVisibleSpan(i);
            const rect = span.getBoundingClientRect();
            const nextRect = nextVisible?.getBoundingClientRect();
            const atLineEnd =
              !nextRect ||
              rect.height === 0 ||
              Math.abs(nextRect.top - rect.top) > Math.max(rect.height, nextRect.height) * 0.55 ||
              nextRect.left < rect.left - 4;
            if (atLineEnd || trailMatch[1].length >= 2) {
              const head = raw.slice(0, raw.length - trailMatch[1].length);
              span.textContent = '';
              span.appendChild(document.createTextNode(head));
              const tail = document.createElement('span');
              tail.className = 'pdf-ws-noop-inline';
              tail.textContent = trailMatch[1];
              span.appendChild(tail);
            }
          }
        }

        const endOfContent = document.createElement('div');
        endOfContent.className = 'endOfContent';
        textContainer.appendChild(endOfContent);
      } catch {
      }
    })();

    return () => {
      cancelled = true;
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

  useEffect(() => {
    const clearSelecting = () => {
      textLayerRef.current?.classList.remove('selecting');
    };
    window.addEventListener('mouseup', clearSelecting);
    window.addEventListener('blur', clearSelecting);
    return () => {
      window.removeEventListener('mouseup', clearSelecting);
      window.removeEventListener('blur', clearSelecting);
    };
  }, []);

  return (
    <div
      ref={hostRef}
      className="pdf-page-shell"
      data-page-number={pageNumber}
      style={
        {
          width: pageSize.w,
          height: pageSize.h,
          '--total-scale-factor': scale,
          '--scale-factor': scale,
        } as CSSProperties
      }
    >
      <canvas ref={canvasRef} className="pdf-page-canvas" />
      <div
        ref={textLayerRef}
        className="textLayer"
        onMouseDown={() => {
          textLayerRef.current?.classList.add('selecting');
        }}
      />
      <span className="pdf-page-badge">{pageNumber}</span>
    </div>
  );
}
