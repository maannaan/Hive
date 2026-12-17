function hexPoints(cx: number, cy: number, radius: number) {
  return Array.from({ length: 6 }, (_, index) => {
    const angle = (Math.PI / 180) * (-90 + index * 60);
    return `${(cx + radius * Math.cos(angle)).toFixed(2)},${(cy + radius * Math.sin(angle)).toFixed(2)}`;
  }).join(' ');
}

export function HiveMark({ className = 'hive-logo' }: { className?: string }) {
  return (
    <svg className={className} viewBox="0 0 48 48" aria-hidden="true">
      <polygon points={hexPoints(26, 28, 15)} fill="#ff5d45" />
      <polygon points={hexPoints(22, 22, 15)} fill="#f3eadc" />
      <polygon points={hexPoints(30, 16, 6.5)} fill="#6d78ff" />
      <polygon points={hexPoints(15, 30, 5.5)} fill="#f2b436" />
    </svg>
  );
}
