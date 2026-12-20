import type { IconShape } from "@/lib/trades/look";
import { tradeAccentCss, tradeLook } from "@/lib/trades/look";

/**
 * A trade's own icon (lib/trades/look), an outline in the current text colour.
 * Usable on the server and in client components alike.
 */
export function TradeIcon({ shapes, size = 20, className }: { shapes: readonly IconShape[]; size?: number; className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      width={size}
      height={size}
      fill="none"
      stroke="currentColor"
      strokeWidth={1.8}
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
      className={className}
    >
      {shapes.map((s, i) => {
        switch (s.el) {
          case "path": return <path key={i} d={s.d} />;
          case "circle": return <circle key={i} cx={s.cx} cy={s.cy} r={s.r} />;
          case "rect": return <rect key={i} x={s.x} y={s.y} width={s.width} height={s.height} rx={s.rx} />;
          case "line": return <line key={i} x1={s.x1} y1={s.y1} x2={s.x2} y2={s.y2} />;
          case "polyline": return <polyline key={i} points={s.points} />;
        }
      })}
    </svg>
  );
}

/**
 * The trade's accent for every page under it: a style sheet that resets the
 * colour variables Duukar's gold sets. Nothing for repair.
 */
export function TradeSkin({ tradeKey }: { tradeKey: string | null | undefined }) {
  const look = tradeLook(tradeKey);
  if (!look) return null;
  return <style data-trade-skin={tradeKey ?? undefined}>{tradeAccentCss(look)}</style>;
}
