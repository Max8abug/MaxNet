import { useVisitCount } from "../lib/visits";
import { Marquee, Odometer, PixelGlobe, Rainbow } from "./VisitorSign";

const STARS = Array.from({ length: 34 }, (_, i) => ({ x: (i * 397) % 760, y: (i * 211 + i * i * 13) % 500, size: 3 + (i % 3) * 2 }));

export function VisitCounter() {
  const count = useVisitCount();
  const width = (count?.length ?? 7) * 84;

  return (
    <svg className="vs-window" viewBox="0 0 760 500" role="img" aria-label={count === null ? "Visitor counter" : `Visitors since the desktop opened: ${Number(count)}`}>
      {STARS.map(({ x, y, size }, i) => (
        <rect key={i} className="vs-star" x={x} y={y} width={size} height={size} fill="#fff" style={{ animationDelay: `${-(i % 7) * 0.6}s` }} />
      ))}
      <PixelGlobe x={36} y={28} size={136} />
      <text className="vs-title" x="206" y="84" style={{ fontSize: 62 }}>YOU ARE</text>
      <text className="vs-title" x="206" y="150" style={{ fontSize: 62 }}>VISITOR No.</text>
      <Rainbow x={36} y={190} width={688} />
      <Odometer count={count} x={(760 - width) / 2 + 2} y={236} />
      <text className="vs-news" x="380" y="410" textAnchor="middle" style={{ fontSize: 28, fill: "#ffb8ee" }}>since the desktop opened</text>
      <Marquee y={430} width={760} />
    </svg>
  );
}
