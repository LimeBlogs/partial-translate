import {
  argbFromHex,
  argbFromRgb,
  Hct,
  hexFromArgb,
  Score,
} from '@material/material-color-utilities';

function parseRgb(color: string): [number, number, number, number] | null {
  const match = color.match(/rgba?\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)(?:\s*,\s*([\d.]+))?\s*\)/);
  if (!match) return null;
  const r = Number(match[1]);
  const g = Number(match[2]);
  const b = Number(match[3]);
  const a = match[4] !== undefined ? Number(match[4]) : 1;
  return [r, g, b, a];
}

function parseColorToArgb(raw: string): number | null {
  const trimmed = raw.trim();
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
  if (rgb && rgb[3] >= 0.45) {
    return argbFromRgb(rgb[0], rgb[1], rgb[2]);
  }
  return null;
}

function isChromaticCandidate(argb: number): boolean {
  const hct = Hct.fromInt(argb);
  return hct.chroma >= 16 && hct.tone >= 14 && hct.tone <= 88;
}

export function extractPageAccentColor(doc: Document): string | null {
  const population = new Map<number, number>();

  const metaTheme = doc.querySelector('meta[name="theme-color"]')?.getAttribute('content');
  if (metaTheme) {
    const argb = parseColorToArgb(metaTheme);
    if (argb !== null && isChromaticCandidate(argb)) {
      population.set(argb, (population.get(argb) ?? 0) + 120);
    }
  }

  const groups = [
    { sel: 'header, nav', weight: 28, props: ['backgroundColor'] as const },
    { sel: 'button, [role="button"], .btn', weight: 22, props: ['backgroundColor', 'borderColor'] as const },
    { sel: 'a[href]', weight: 14, props: ['color'] as const },
    { sel: 'h1, h2', weight: 10, props: ['color'] as const },
  ];

  for (const group of groups) {
    const nodes = Array.from(doc.querySelectorAll(group.sel)).slice(0, 28);
    for (const node of nodes) {
      const style = window.getComputedStyle(node);
      for (const prop of group.props) {
        const argb = parseColorToArgb(style[prop]);
        if (argb === null || !isChromaticCandidate(argb)) continue;
        population.set(argb, (population.get(argb) ?? 0) + group.weight);
      }
    }
  }

  if (population.size === 0) {
    return null;
  }

  const ranked = Score.score(population, { desired: 1, filter: true });
  const top = ranked[0];
  if (typeof top !== 'number') return null;
  return hexFromArgb(top);
}
