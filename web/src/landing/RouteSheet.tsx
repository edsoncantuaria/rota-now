import type { LngLat } from '../lib/geo';

/** A survey-sheet drawing of a real street route: graticule, path and numbered ends. */
export function RouteSheet({ path }: { path: LngLat[] }) {
  const lngs = path.map((p) => p[0]);
  const lats = path.map((p) => p[1]);
  const [minX, maxX] = [Math.min(...lngs), Math.max(...lngs)];
  const [minY, maxY] = [Math.min(...lats), Math.max(...lats)];
  const scale = 620 / Math.max(maxX - minX, maxY - minY);
  const project = ([lng, lat]: LngLat): [number, number] => [
    (lng - minX) * scale + (800 - (maxX - minX) * scale) / 2,
    (maxY - lat) * scale + (900 - (maxY - minY) * scale) / 2,
  ];
  const d = path
    .map(
      (p, i) =>
        `${i ? 'L' : 'M'}${project(p)
          .map((v) => v.toFixed(1))
          .join(' ')}`,
    )
    .join('');
  const marks = [0, 0.27, 0.52, 0.76, 1].map((share) =>
    project(path[Math.min(path.length - 1, Math.round(share * (path.length - 1)))]!),
  );
  return (
    <svg
      viewBox="0 0 800 900"
      preserveAspectRatio="xMidYMid slice"
      className="absolute inset-0 size-full"
    >
      <g stroke="var(--line)" strokeWidth="1">
        {Array.from({ length: 17 }, (_, i) => (
          <line key={`v${i}`} x1={i * 50} x2={i * 50} y1="0" y2="900" />
        ))}
        {Array.from({ length: 19 }, (_, i) => (
          <line key={`h${i}`} y1={i * 50} y2={i * 50} x1="0" x2="800" />
        ))}
      </g>
      <path
        d={d}
        fill="none"
        stroke="var(--sheet)"
        strokeWidth="10"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      <path
        d={d}
        fill="none"
        stroke="var(--route)"
        strokeWidth="4"
        strokeLinejoin="round"
        strokeLinecap="round"
      />
      {marks.map(([x, y], i) => (
        <g key={i} transform={`translate(${x} ${y})`}>
          <circle r="13" fill="var(--sheet)" stroke="var(--ink)" strokeWidth="2" />
          <text
            textAnchor="middle"
            dy="4"
            fontSize="12"
            fontWeight="700"
            fill="var(--ink)"
            fontFamily="var(--font-mono)"
          >
            {i + 1}
          </text>
        </g>
      ))}
    </svg>
  );
}
