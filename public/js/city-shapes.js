/* The drawing of "Rota Horizonte" as plain shapes in map units. Both renderers read from here. */
const STEP = 150;
const MARGIN_CELLS = 3;
const BLOCK_TONES = ['#dfe6ec', '#e4eaf0', '#dbe2e9'];
const PARKS = [
  [2, 2],
  [7, 3],
];
export const AVENUE = [
  [-330, 912],
  [1300, -243],
];

/* The river banks as cubic Bézier segments: [start, control, control, end]. */
const NORTH_BANK = [
  [
    [-10, 800],
    [250, 760],
    [520, 850],
    [800, 830],
  ],
  [
    [800, 830],
    [1080, 810],
    [1300, 780],
    [1610, 850],
  ],
];
const SOUTH_BANK = [
  [
    [1610, 950],
    [1300, 880],
    [1050, 960],
    [800, 940],
  ],
  [
    [800, 940],
    [550, 920],
    [250, 880],
    [-10, 920],
  ],
];

function sample([a, b, c, d], steps = 20) {
  return Array.from({ length: steps + 1 }, (_, i) => {
    const t = i / steps;
    const u = 1 - t;
    return [0, 1].map(
      (k) => u * u * u * a[k] + 3 * u * u * t * b[k] + 3 * u * t * t * c[k] + t * t * t * d[k],
    );
  });
}

function streetAxis(grid, i) {
  if (i < 0) return grid[0] + i * STEP;
  if (i >= grid.length) return grid[grid.length - 1] + (i - grid.length + 1) * STEP;
  return grid[i];
}

function blocks(gx, gy) {
  const list = [];
  for (let i = -MARGIN_CELLS; i < gx.length - 1 + MARGIN_CELLS; i += 1) {
    for (let j = -MARGIN_CELLS; j < gy.length - 1 + MARGIN_CELLS; j += 1) {
      const park = PARKS.some(([a, b]) => a === i && b === j);
      list.push({
        x0: streetAxis(gx, i) + 13,
        y0: streetAxis(gy, j) + 13,
        x1: streetAxis(gx, i + 1) - 13,
        y1: streetAxis(gy, j + 1) - 13,
        color: park ? '#dbe6d6' : BLOCK_TONES[((i + 9) * 2 + j + 9) % 3],
      });
    }
  }
  return list;
}

/** Streets as {from, to, width}: the central ones are wider; the avenue crosses diagonally. */
function streets(gx, gy) {
  const [ymin, ymax] = [
    streetAxis(gy, -MARGIN_CELLS) - 40,
    streetAxis(gy, gy.length + MARGIN_CELLS) + 40,
  ];
  const [xmin, xmax] = [
    streetAxis(gx, -MARGIN_CELLS) - 40,
    streetAxis(gx, gx.length + MARGIN_CELLS) + 40,
  ];
  const list = [];
  for (let i = -MARGIN_CELLS; i < gx.length + MARGIN_CELLS; i += 1) {
    const x = streetAxis(gx, i);
    list.push({
      from: [x, ymin],
      to: [x, ymax],
      width: i === 4 ? 26 : 18,
    });
  }
  for (let j = -MARGIN_CELLS; j < gy.length + MARGIN_CELLS; j += 1) {
    const y = streetAxis(gy, j);
    list.push({ from: [xmin, y], to: [xmax, y], width: j === 3 ? 26 : 18 });
  }
  list.push({ from: AVENUE[0], to: AVENUE[1], width: 32 });
  return list;
}

function labels(city) {
  const { x: gx, y: gy } = city.grid;
  const list = [
    { cls: 'mp-park', text: 'Parque do Largo', x: gx[2] + 80, y: gy[1] + 47, rot: 0 },
    { cls: 'mp-park', text: 'Praça Nova', x: gx[6] + 105, y: gy[3] + 70, rot: 0 },
    { cls: 'mp-av', text: 'Av. Horizonte', x: 338, y: 352, rot: -35.2 },
    { cls: 'mp-rio', text: 'RIO CLARO', x: 880, y: 898, rot: 0 },
  ];
  gy.forEach((y, k) => {
    for (const x of [165, 640, 1120, 1435])
      list.push({ cls: 'mp-rua', text: city.streetsH[k], x, y: y - 19, rot: 0 });
  });
  gx.forEach((x, k) => {
    for (const y of [160, 660])
      list.push({ cls: 'mp-rua', text: city.streetsV[k], x: x - 19, y, rot: -90 });
  });
  return list;
}

export function cityShapes(city) {
  const { x: gx, y: gy } = city.grid;
  return {
    background: '#e3e9ee',
    blocks: blocks(gx, gy),
    streets: streets(gx, gy),
    river: [
      [-900, 800],
      ...NORTH_BANK.flatMap((s) => sample(s)),
      [2500, 850],
      [2500, 950],
      ...SOUTH_BANK.flatMap((s) => sample(s)),
      [-900, 920],
    ],
    bridges: [2, 6, -1, 10].map((k) => ({
      from: [streetAxis(gx, k), 770],
      to: [streetAxis(gx, k), 1000],
      width: 18,
    })),
    labels: labels(city),
  };
}
