const textLayers = new Map<HTMLElement, HTMLElement>();
let listenerController: AbortController | null = null;
let isPointerDown = false;
let prevRange: Range | null = null;

function resetLayer(end: HTMLElement, textLayer: HTMLElement): void {
  if (end.parentNode !== textLayer || textLayer.lastChild !== end) {
    textLayer.append(end);
  }
  end.style.width = '';
  end.style.height = '';
  end.style.userSelect = '';
  textLayer.classList.remove('selecting');
}

function resetAllLayers(): void {
  for (const [textLayer, end] of textLayers.entries()) {
    resetLayer(end, textLayer);
  }
  prevRange = null;
}

function isNativeSelectionStable(sampleLayer: HTMLElement): boolean {
  const mozSelect = window.getComputedStyle(sampleLayer).getPropertyValue('-moz-user-select');
  if (mozSelect === 'none') {
    return true;
  }
  const nav = navigator as Navigator & {
    userAgentData?: { brands?: Array<{ brand: string; version: string }> };
  };
  const chromeVer = nav.userAgentData?.brands?.find((b) => b.brand === 'Chromium')?.version ??
    /\bChrome\/(\d+)\b/.exec(navigator.userAgent)?.[1];
  return Boolean(chromeVer && Number.parseInt(chromeVer, 10) >= 148);
}

function ensureGlobalListeners(): void {
  if (listenerController) return;
  const controller = new AbortController();
  listenerController = controller;
  const { signal } = controller;

  document.addEventListener(
    'pointerdown',
    () => {
      isPointerDown = true;
    },
    { signal },
  );

  document.addEventListener(
    'pointerup',
    () => {
      isPointerDown = false;
      resetAllLayers();
    },
    { signal },
  );

  window.addEventListener(
    'blur',
    () => {
      isPointerDown = false;
      resetAllLayers();
    },
    { signal },
  );

  document.addEventListener(
    'keyup',
    () => {
      if (!isPointerDown) {
        resetAllLayers();
      }
    },
    { signal },
  );

  let nativeStable: boolean | null = null;

  document.addEventListener(
    'selectionchange',
    () => {
      const selection = document.getSelection();
      if (!selection || selection.rangeCount === 0) {
        resetAllLayers();
        return;
      }

      const activeLayers = new Set<HTMLElement>();
      for (let i = 0; i < selection.rangeCount; i += 1) {
        const range = selection.getRangeAt(i);
        if (range.collapsed && !isPointerDown) {
          continue;
        }
        for (const textLayer of textLayers.keys()) {
          if (!activeLayers.has(textLayer)) {
            try {
              if (range.intersectsNode(textLayer)) {
                activeLayers.add(textLayer);
              }
            } catch {
            }
          }
        }
      }

      for (const [textLayer, end] of textLayers.entries()) {
        if (activeLayers.has(textLayer)) {
          textLayer.classList.add('selecting');
        } else {
          resetLayer(end, textLayer);
        }
      }

      if (activeLayers.size === 0) {
        prevRange = null;
        return;
      }

      if (nativeStable === null) {
        const firstLayer = textLayers.keys().next().value;
        if (firstLayer) {
          nativeStable = isNativeSelectionStable(firstLayer);
        }
      }
      if (nativeStable) {
        return;
      }

      try {
        const range = selection.getRangeAt(0);
        const modifyStart =
          prevRange !== null &&
          (range.compareBoundaryPoints(Range.END_TO_END, prevRange) === 0 ||
            range.compareBoundaryPoints(Range.START_TO_END, prevRange) === 0);

        let anchor: Node | null = modifyStart ? range.startContainer : range.endContainer;
        if (anchor.nodeType === Node.TEXT_NODE) {
          anchor = anchor.parentNode;
        }
        while (
          anchor instanceof HTMLElement &&
          (anchor.classList.contains('highlight') ||
            anchor.classList.contains('pt-word-mark') ||
            anchor.classList.contains('pt-phrase-mark'))
        ) {
          anchor = anchor.parentNode;
        }

        if (!modifyStart && range.endOffset === 0 && anchor) {
          let guard = 0;
          do {
            while (anchor && !anchor.previousSibling) {
              anchor = anchor.parentNode;
              if (anchor instanceof HTMLElement && anchor.classList.contains('textLayer')) {
                anchor = null;
                break;
              }
            }
            if (!anchor) break;
            anchor = anchor.previousSibling;
            guard += 1;
          } while (anchor && anchor.childNodes.length === 0 && guard < 64);
        }

        if (anchor instanceof HTMLElement && anchor.parentElement) {
          const parentTextLayer = anchor.parentElement.closest<HTMLElement>('.textLayer');
          const endDiv = parentTextLayer ? textLayers.get(parentTextLayer) : undefined;
          if (parentTextLayer && endDiv && anchor !== endDiv) {
            endDiv.style.width = parentTextLayer.style.width || `${parentTextLayer.offsetWidth}px`;
            endDiv.style.height =
              parentTextLayer.style.height || `${parentTextLayer.offsetHeight}px`;
            endDiv.style.userSelect = 'text';
            anchor.parentElement.insertBefore(endDiv, modifyStart ? anchor : anchor.nextSibling);
          }
        }
        prevRange = range.cloneRange();
      } catch {
        prevRange = null;
      }
    },
    { signal },
  );
}

export function registerPdfTextLayer(
  textLayer: HTMLElement,
  endOfContent: HTMLElement,
): () => void {
  const onMouseDown = () => {
    textLayer.classList.add('selecting');
  };
  textLayer.addEventListener('mousedown', onMouseDown);
  textLayers.set(textLayer, endOfContent);
  ensureGlobalListeners();

  return () => {
    textLayer.removeEventListener('mousedown', onMouseDown);
    textLayers.delete(textLayer);
    if (textLayers.size === 0 && listenerController) {
      listenerController.abort();
      listenerController = null;
      prevRange = null;
      isPointerDown = false;
    }
  };
}
