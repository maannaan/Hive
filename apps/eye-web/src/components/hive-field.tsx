const FIELD_COLORS = ['#ff5d45', '#6d78ff', '#f2b436', '#f3eadc'];

export function hexPoints(cx: number, cy: number, radius: number) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 180) * (-90 + index * 60);
    return `${(cx + radius * Math.cos(angle)).toFixed(1)},${(cy + radius * Math.sin(angle)).toFixed(1)}`;
  }).join(' ');
}

const FIELD_DOTS = Array.from({ length: 28 }, (_, row) =>
  Array.from({ length: 42 }, (_, column) => {
    const x = 16 + column * 28;
    const y = 16 + row * 28;
    const underType = x < 680 && y < 470;
    if (underType && (column + row) % 3 !== 0) return null;
    return {
      x,
      y,
      r: underType ? 1.15 : column % 5 === 0 ? 2.6 : 1.7,
      fill: FIELD_COLORS[(column + row) % FIELD_COLORS.length]!,
      opacity: underType ? 0.28 : 0.72,
    };
  }),
)
  .flat()
  .filter((dot): dot is NonNullable<typeof dot> => dot !== null);

const FIELD_HEXES: Array<{
  x: number;
  y: number;
  r: number;
  fill: string;
  opacity: number;
  stroke?: string;
}> = [
  { x: 980, y: 150, r: 54, fill: '#ff5d45', opacity: 0.9 },
  { x: 860, y: 250, r: 72, fill: 'none', stroke: '#f3eadc', opacity: 0.7 },
  { x: 1080, y: 310, r: 40, fill: '#6d78ff', opacity: 0.85 },
  { x: 760, y: 420, r: 48, fill: '#f2b436', opacity: 0.8 },
  { x: 1120, y: 520, r: 64, fill: 'none', stroke: '#6d78ff', opacity: 0.8 },
  { x: 900, y: 560, r: 36, fill: '#f3eadc', opacity: 0.55 },
  { x: 180, y: 640, r: 58, fill: '#6d78ff', opacity: 0.75 },
  { x: 320, y: 720, r: 34, fill: '#ff5d45', opacity: 0.8 },
  { x: 70, y: 180, r: 28, fill: '#f2b436', opacity: 0.45 },
];

export function HiveField({ className = 'hive-hero-field' }: { className?: string }) {
  return (
    <svg
      className={className}
      viewBox="0 0 1200 800"
      preserveAspectRatio="xMidYMid slice"
      aria-hidden="true"
    >
      {FIELD_DOTS.map((dot, index) => (
        <circle key={index} cx={dot.x} cy={dot.y} r={dot.r} fill={dot.fill} opacity={dot.opacity} />
      ))}
      {FIELD_HEXES.map((cell, index) => (
        <polygon
          key={index}
          points={hexPoints(cell.x, cell.y, cell.r)}
          fill={cell.fill}
          stroke={cell.stroke}
          strokeWidth={cell.stroke ? 3 : 0}
          opacity={cell.opacity}
          className="hive-hero-hex"
          style={{ animationDelay: `${index * -0.7}s` }}
        />
      ))}
    </svg>
  );
}
