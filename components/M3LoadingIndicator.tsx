import { motion } from 'motion/react';
import { useEffect, useState } from 'react';
import { M3_SPRING_EXPRESSIVE } from '../lib/motion';

function buildClosedPolarPath(
  radiusFn: (angle: number) => number,
  segments = 16,
  cx = 24,
  cy = 24,
): string {
  const pts: Array<[number, number]> = [];
  for (let i = 0; i < segments; i += 1) {
    const a = (i / segments) * Math.PI * 2;
    const r = radiusFn(a);
    pts.push([cx + Math.cos(a) * r, cy + Math.sin(a) * r]);
  }

  const fmt = (n: number) => n.toFixed(2);
  let d = '';
  for (let i = 0; i < segments; i += 1) {
    const p0 = pts[(i - 1 + segments) % segments]!;
    const p1 = pts[i]!;
    const p2 = pts[(i + 1) % segments]!;
    const p3 = pts[(i + 2) % segments]!;

    const cp1x = p1[0] + (p2[0] - p0[0]) / 6;
    const cp1y = p1[1] + (p2[1] - p0[1]) / 6;
    const cp2x = p2[0] - (p3[0] - p1[0]) / 6;
    const cp2y = p2[1] - (p3[1] - p1[1]) / 6;

    if (i === 0) {
      d += `M ${fmt(p1[0])} ${fmt(p1[1])}`;
    }
    d += ` C ${fmt(cp1x)} ${fmt(cp1y)}, ${fmt(cp2x)} ${fmt(cp2y)}, ${fmt(p2[0])} ${fmt(p2[1])}`;
  }
  return `${d} Z`;
}

const EXPRESSIVE_SHAPES = [
  buildClosedPolarPath((a) => 14.8 + 3.2 * Math.cos(4 * a)),
  buildClosedPolarPath((a) => 15.6 + 2.2 * Math.cos(8 * a)),
  buildClosedPolarPath((a) => 14.5 + 3.6 * Math.cos(4 * a + Math.PI / 4)),
  buildClosedPolarPath((a) => 15.8 + 1.5 * Math.cos(4 * a)),
];

interface M3LoadingIndicatorProps {
  size?: number;
  label?: string;
}

export function M3LoadingIndicator({ size = 34, label }: M3LoadingIndicatorProps) {
  const [step, setStep] = useState(0);

  useEffect(() => {
    const id = window.setInterval(() => {
      setStep((prev) => prev + 1);
    }, 620);
    return () => window.clearInterval(id);
  }, []);

  const shapePath = EXPRESSIVE_SHAPES[step % EXPRESSIVE_SHAPES.length]!;
  const rotation = step * 90;

  return (
    <div className="pt-m3-loader">
      <div
        className="pt-m3-loader-badge"
        style={{ width: size, height: size }}
      >
        <motion.svg
          width={Math.round(size * 0.72)}
          height={Math.round(size * 0.72)}
          viewBox="0 0 48 48"
          animate={{ rotate: rotation }}
          transition={M3_SPRING_EXPRESSIVE}
        >
          <motion.path
            fill="currentColor"
            animate={{ d: shapePath }}
            transition={M3_SPRING_EXPRESSIVE}
          />
        </motion.svg>
      </div>
      {label && <span className="pt-m3-loader-label">{label}</span>}
    </div>
  );
}

