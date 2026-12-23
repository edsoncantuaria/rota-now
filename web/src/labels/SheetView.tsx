import { LabelElements } from './Preview';
import { PAGE, cropMarks, type Box } from './sheet';
import type { Label } from './types';

/** One A4 page: the labels with a dashed cutting line and crop marks, all vector. */
export function SheetView({
  labels,
  boxes,
  className,
  title,
}: {
  labels: Label[];
  boxes: Box[];
  className?: string;
  title?: string;
}) {
  return (
    <svg
      viewBox={`0 0 ${PAGE.width} ${PAGE.height}`}
      className={className}
      role="img"
      aria-label={title}
      style={{ background: '#fff' }}
    >
      {boxes.map((box, i) => {
        const label = labels[i]!;
        return (
          <g key={label.orderId} data-testid="sheet-label">
            <svg
              {...box}
              viewBox={`0 0 ${label.width} ${label.height}`}
              fill="#000"
              shapeRendering="crispEdges"
            >
              <LabelElements elements={label.elements} />
            </svg>
            <rect {...box} fill="none" stroke="#000" strokeWidth={0.25} strokeDasharray="2 1.5" />
            {cropMarks(box).map((line, mark) => (
              <line key={mark} {...line} stroke="#000" strokeWidth={0.25} />
            ))}
          </g>
        );
      })}
    </svg>
  );
}
