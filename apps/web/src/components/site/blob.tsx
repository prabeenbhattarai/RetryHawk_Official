import { useId } from "react";

// Organic morphing blobs drawn as SVG paths. Each blob animates between
// several deterministic shapes (same command count) using SMIL <animate>.

function rng(seed: number) {
  return () => {
    seed = (seed * 16807) % 2147483647;
    return (seed - 1) / 2147483646;
  };
}

export function blobPath(seed: number, points = 7, variance = 0.24, size = 200) {
  const r = rng(seed * 9973 + 7);
  const c = size / 2;
  const base = size * 0.4;
  const pts = Array.from({ length: points }, (_, i) => {
    const a = (i / points) * Math.PI * 2;
    const rad = base * (1 - variance + r() * variance * 2);
    return [c + Math.cos(a) * rad, c + Math.sin(a) * rad];
  });
  // Catmull-Rom → cubic Bézier for a smooth closed outline
  const f = (n: number) => n.toFixed(2);
  let d = `M${f(pts[0][0])},${f(pts[0][1])}`;
  for (let i = 0; i < points; i++) {
    const p0 = pts[(i - 1 + points) % points], p1 = pts[i], p2 = pts[(i + 1) % points], p3 = pts[(i + 2) % points];
    const c1 = [p1[0] + (p2[0] - p0[0]) / 6, p1[1] + (p2[1] - p0[1]) / 6];
    const c2 = [p2[0] - (p3[0] - p1[0]) / 6, p2[1] - (p3[1] - p1[1]) / 6];
    d += ` C${f(c1[0])},${f(c1[1])} ${f(c2[0])},${f(c2[1])} ${f(p2[0])},${f(p2[1])}`;
  }
  return d + "Z";
}

export function Blob({
  seed = 1, colors = ["#c6f16b", "#a9dc3f"], dur = 16, className, style, variance = 0.24, opacity = 1, stroke,
}: {
  seed?: number; colors?: [string, string]; dur?: number; className?: string; style?: React.CSSProperties; variance?: number; opacity?: number; stroke?: string;
}) {
  const id = useId().replace(/:/g, "");
  const shapes = [seed, seed + 11, seed + 23, seed + 37].map((s) => blobPath(s, 7, variance));
  return (
    <svg viewBox="0 0 200 200" className={className} style={style} aria-hidden>
      <defs>
        <linearGradient id={`g${id}`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0%" stopColor={colors[0]} />
          <stop offset="100%" stopColor={colors[1]} />
        </linearGradient>
      </defs>
      <path d={shapes[0]} fill={stroke ? "none" : `url(#g${id})`} stroke={stroke} strokeWidth={stroke ? 0.6 : 0} opacity={opacity}>
        <animate attributeName="d" dur={`${dur}s`} repeatCount="indefinite" values={[...shapes, shapes[0]].join(";")} calcMode="spline" keySplines={"0.45 0 0.55 1;".repeat(4).slice(0, -1)} keyTimes="0;0.25;0.5;0.75;1" />
      </path>
    </svg>
  );
}
