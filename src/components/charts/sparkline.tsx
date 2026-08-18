import { cn } from "@/lib/utils";

/**
 * 12-point trend for a stat tile. Deliberately axis-less and label-less: it
 * carries shape, not values — the tile's figure carries the number.
 */
export function Sparkline({
  data,
  className,
  color = "var(--chart-1)",
}: {
  data: number[];
  className?: string;
  color?: string;
}) {
  if (data.length < 2) return null;

  const w = 96;
  const h = 24;
  const max = Math.max(...data, 1);
  const step = w / (data.length - 1);
  const pts = data.map((v, i) => ({
    x: i * step,
    y: h - (v / max) * (h - 3) - 1.5,
  }));
  const path = pts.map((p, i) => `${i === 0 ? "M" : "L"}${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(" ");
  const last = pts[pts.length - 1];

  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      className={cn("h-6 w-24 overflow-visible", className)}
      aria-hidden
    >
      <path
        d={`${path} L${w},${h} L0,${h} Z`}
        fill={color}
        opacity="0.10"
      />
      <path d={path} fill="none" stroke={color} strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
      <circle cx={last.x} cy={last.y} r="2.5" fill={color} stroke="var(--card)" strokeWidth="1.5" />
    </svg>
  );
}
