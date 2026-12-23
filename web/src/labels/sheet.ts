/* A4 sheets of labels to cut out. Every measure is in millimetres of the paper. */
import type { LabelSize } from './types';

export const PAGE = { width: 210, height: 297 } as const;
/** Kept clear of the edge: desktop printers do not reach it. */
export const MARGIN = 8;
const GAP = 4;

export const LABEL_MM = { '100x150': [100, 150], '100x50': [100, 50] } as const;
const GRID = { '100x150': [2, 2], '100x50': [2, 5] } as const;

export const perSheet = (size: LabelSize): number => GRID[size][0] * GRID[size][1];

export interface Box {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** A single label comes out at its real size, centred; several share the grid of their size. */
export function sheetBoxes(size: LabelSize, total: number): Box[][] {
  const [width, height] = LABEL_MM[size];
  if (total === 1)
    return [[{ x: (PAGE.width - width) / 2, y: (PAGE.height - height) / 2, width, height }]];
  const [columns, rows] = GRID[size];
  const cellWidth = (PAGE.width - 2 * MARGIN - (columns - 1) * GAP) / columns;
  const cellHeight = (PAGE.height - 2 * MARGIN - (rows - 1) * GAP) / rows;
  const scale = Math.min(1, cellWidth / width, cellHeight / height);
  const slot = (i: number): Box => ({
    x: MARGIN + (i % columns) * (cellWidth + GAP) + (cellWidth - width * scale) / 2,
    y: MARGIN + Math.floor(i / columns) * (cellHeight + GAP) + (cellHeight - height * scale) / 2,
    width: width * scale,
    height: height * scale,
  });
  const count = perSheet(size);
  return Array.from({ length: Math.ceil(total / count) }, (_, page) =>
    Array.from({ length: Math.min(count, total - page * count) }, (_, i) => slot(i)),
  );
}

/** Short strokes continuing each edge outward from the four corners, to guide the scissors. */
export function cropMarks({ x, y, width, height }: Box, length = 2.5, offset = 0.8) {
  const corners = [
    [x, y, -1, -1],
    [x + width, y, 1, -1],
    [x, y + height, -1, 1],
    [x + width, y + height, 1, 1],
  ] as const;
  return corners.flatMap(([cx, cy, dx, dy]) => [
    { x1: cx + dx * offset, y1: cy, x2: cx + dx * (offset + length), y2: cy },
    { x1: cx, y1: cy + dy * offset, x2: cx, y2: cy + dy * (offset + length) },
  ]);
}
