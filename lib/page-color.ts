import {
  argbFromHex,
  argbFromRgb,
  Hct,
  hexFromArgb,
  Score,
} from '@material/material-color-utilities';

let colorCanvasCtx: CanvasRenderingContext2D | null | undefined;

function getColorCanvasCtx(): CanvasRenderingContext2D | null {
  if (colorCanvasCtx !== undefined) return colorCanvasCtx;
  try {
    const canvas = document.createElement('canvas');
    canvas.width = 1;
    canvas.height = 1;
    colorCanvasCtx = canvas.getContext('2d', { willReadFrequently: true });
  } catch {
    colorCanvasCtx = null;
  }
  return colorCanvasCtx;
}

function parseRgb(color: string): [number, number, number, number] | null {
  const match = color.match(
    /rgba?\(\s*([\d.]+)\s*[,\s]\s*([\d.]+)\s*[,\s]\s*([\d.]+)(?:\s*[,/]\s*([\d.]+%?))?\s*\)/i,
  );
  if (!match) return null;
  const r = Math.round(Number(match[1]));
  const g = Math.round(Number(match[2]));
  const b = Math.round(Number(match[3]));
  let a = 1;
  if (match[4] !== undefined) {
    a = match[4].endsWith('%') ? Number(match[4].slice(0, -1)) / 100 : Number(match[4]);
  }
  if (!Number.isFinite(r) || !Number.isFinite(g) || !Number.isFinite(b) || !Number.isFinite(a)) {
    return null;
  }
  return [r, g, b, a];
}

function parseCssColorViaCanvas(raw: string): [number, number, number, number] | null {
  const ctx = getColorCanvasCtx();
  if (!ctx) return null;
  ctx.clearRect(0, 0, 1, 1);
  ctx.fillStyle = 'rgba(0, 0, 0, 0)';
  ctx.fillStyle = raw;
  ctx.fillRect(0, 0, 1, 1);
  const data = ctx.getImageData(0, 0, 1, 1).data;
  const a = (data[3] ?? 0) / 255;
  if (a <= 0) return null;
  return [data[0] ?? 0, data[1] ?? 0, data[2] ?? 0, a];
}

function parseColorToArgb(raw: string): number | null {
  const trimmed = raw.trim();
  if (!trimmed || trimmed === 'transparent' || trimmed === 'none') return null;

  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return argbFromHex(trimmed);
  }
  if (/^#[0-9a-fA-F]{3}$/.test(trimmed)) {
    const r = trimmed[1];
    const g = trimmed[2];
    const b = trimmed[3];
    return argbFromHex(`#${r}${r}${g}${g}${b}${b}`);
  }
  const rgb = parseRgb(trimmed);
  if (rgb) {
    if (rgb[3] < 0.5) return null;
    return argbFromRgb(rgb[0], rgb[1], rgb[2]);
  }
  if (/^(?:oklch|oklab|lab|lch|hsl|hsla|hwb|color)\(/i.test(trimmed)) {
    const resolved = parseCssColorViaCanvas(trimmed);
    if (resolved && resolved[3] >= 0.5) {
      return argbFromRgb(resolved[0], resolved[1], resolved[2]);
    }
  }
  return null;
}

function isChromaticCandidate(argb: number, minChroma = 18): boolean {
  const hct = Hct.fromInt(argb);
  return hct.chroma >= minChroma && hct.tone >= 15 && hct.tone <= 88;
}

function isOwnOverlayNode(el: Element): boolean {
  return Boolean(el.closest('#pt-material-you-host, [data-pt-ignore="true"]'));
}

function getVisibleAreaWeight(el: Element, maxBoost: number): number {
  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) return 0;
  const vw = window.innerWidth || 1280;
  const vh = window.innerHeight || 800;
  if (rect.right < 0 || rect.left > vw || rect.bottom < -vh || rect.top > vh * 2.5) {
    return 0;
  }
  const area = rect.width * rect.height;
  if (area < 24) return 0;
  return Math.min(maxBoost, Math.max(0.4, Math.log2(1 + area / 500)));
}

function isElementVisuallyRendered(style: CSSStyleDeclaration): boolean {
  if (style.display === 'none' || style.visibility === 'hidden') return false;
  const opacity = Number(style.opacity);
  if (Number.isFinite(opacity) && opacity < 0.35) return false;
  return true;
}

export function extractPageAccentColor(doc: Document): string | null {
  const population = new Map<number, number>();
  let strongBrandSignal = false;
  let chromaticSamples = 0;
  let totalChromaticScore = 0;

  const addCandidate = (argb: number, weight: number, isBrandSurface = false) => {
    if (weight <= 0) return;
    const rounded = Math.max(1, Math.round(weight));
    population.set(argb, (population.get(argb) ?? 0) + rounded);
    chromaticSamples += 1;
    totalChromaticScore += rounded;
    if (isBrandSurface) {
      strongBrandSignal = true;
    }
  };

  const metaTheme = doc.querySelector('meta[name="theme-color"]')?.getAttribute('content');
  if (metaTheme) {
    const argb = parseColorToArgb(metaTheme);
    if (argb !== null && isChromaticCandidate(argb, 18)) {
      addCandidate(argb, 140, true);
    }
  }

  const surfaceTargets = [
    doc.documentElement,
    doc.body,
    ...Array.from(doc.querySelectorAll('header, nav, main')).slice(0, 10),
  ].filter((el): el is HTMLElement => Boolean(el) && !isOwnOverlayNode(el));

  for (const el of surfaceTargets) {
    const style = window.getComputedStyle(el);
    if (!isElementVisuallyRendered(style)) continue;
    const areaFactor = getVisibleAreaWeight(el, 4.5);
    if (areaFactor <= 0) continue;
    const bgArgb = parseColorToArgb(style.backgroundColor);
    if (bgArgb !== null && isChromaticCandidate(bgArgb, 14)) {
      const baseWeight = el.tagName === 'HEADER' || el.tagName === 'NAV' ? 32 : 24;
      addCandidate(bgArgb, baseWeight * areaFactor, true);
    }
  }

  const brandIconNodes = Array.from(
    doc.querySelectorAll('header svg, nav svg, header [class*="logo" i], nav [class*="logo" i]'),
  ).slice(0, 12);
  for (const el of brandIconNodes) {
    if (isOwnOverlayNode(el)) continue;
    const style = window.getComputedStyle(el);
    if (!isElementVisuallyRendered(style)) continue;
    const areaFactor = getVisibleAreaWeight(el, 2.4);
    if (areaFactor <= 0) continue;
    const fillArgb = parseColorToArgb(style.fill) ?? parseColorToArgb(style.color);
    if (fillArgb !== null && isChromaticCandidate(fillArgb, 22)) {
      addCandidate(fillArgb, 24 * areaFactor, areaFactor >= 1.2);
    }
  }

  const buttonNodes = Array.from(
    doc.querySelectorAll(
      'button, a[role="button"], [role="button"], input[type="submit"], .btn, .button',
    ),
  ).slice(0, 36);
  for (const el of buttonNodes) {
    if (isOwnOverlayNode(el)) continue;
    const style = window.getComputedStyle(el);
    if (!isElementVisuallyRendered(style)) continue;
    const areaFactor = getVisibleAreaWeight(el, 2.5);
    if (areaFactor <= 0) continue;
    const bgArgb = parseColorToArgb(style.backgroundColor);
    if (bgArgb !== null && isChromaticCandidate(bgArgb, 22)) {
      addCandidate(bgArgb, 18 * areaFactor, false);
    }
  }

  const linkNodes = Array.from(doc.querySelectorAll('main a[href], article a[href], a[href]')).slice(
    0,
    36,
  );
  const seenLinks = new Set<Element>();
  for (const el of linkNodes) {
    if (seenLinks.has(el) || isOwnOverlayNode(el)) continue;
    seenLinks.add(el);
    const style = window.getComputedStyle(el);
    if (!isElementVisuallyRendered(style)) continue;
    const areaFactor = getVisibleAreaWeight(el, 1.5);
    if (areaFactor <= 0) continue;
    const colorArgb = parseColorToArgb(style.color);
    if (colorArgb !== null && isChromaticCandidate(colorArgb, 24)) {
      addCandidate(colorArgb, 6 * areaFactor, false);
    }
  }

  if (population.size === 0) {
    return null;
  }

  if (!strongBrandSignal && (chromaticSamples < 3 || totalChromaticScore < 55)) {
    return null;
  }

  const ranked = Score.score(population, { desired: 1, filter: true });
  const top = ranked[0];
  if (typeof top !== 'number') return null;

  const topHct = Hct.fromInt(top);
  if (topHct.chroma < 16) return null;
  return hexFromArgb(top);
}
