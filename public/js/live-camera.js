/* Map units <-> MapLibre coordinates. Zoom is expressed like the static map: 1 = the city covers the box. */
const EARTH_M = 40075016.686;
const TILE_PX = 512;
const M_PER_DEG_LAT = 111320;

export function cameraFor(city) {
  const cosLat = Math.cos((city.origin.lat * Math.PI) / 180);
  const lngLat = ([x, y]) => [
    city.origin.lng + (x * city.metersPerUnit) / (M_PER_DEG_LAT * cosLat),
    city.origin.lat - (y * city.metersPerUnit) / M_PER_DEG_LAT,
  ];
  /** MapLibre zoom at which one map unit measures `pxPerUnit` pixels. */
  const zoomAt = (pxPerUnit) =>
    Math.log2((pxPerUnit * EARTH_M * cosLat) / (TILE_PX * city.metersPerUnit));
  const cover = (node) =>
    Math.max(node.clientWidth / city.size.width, node.clientHeight / city.size.height) || 1;

  return {
    lngLat,
    zoomAt,
    zoomFor: (scale, node) => zoomAt(scale * cover(node)),
    /** Center and zoom that fit `box` (map units) inside the screen area left free by `margins` (px). */
    frame(box, margins, node, zoomMax, zoomMin) {
      const m = { e: 0, d: 0, t: 0, b: 0, ...margins };
      const [width, height] = [node.clientWidth, node.clientHeight];
      const [freeW, freeH] = [width - m.e - m.d, height - m.t - m.b];
      const [bw, bh] = [Math.max(box[2] - box[0], 160), Math.max(box[3] - box[1], 160)];
      const kk = cover(node);
      const scale = Math.max(Math.min(freeW / (bw * kk), freeH / (bh * kk), zoomMax), zoomMin);
      const px = scale * kk;
      const center = [
        (box[0] + box[2]) / 2 - (m.e + freeW / 2 - width / 2) / px,
        (box[1] + box[3]) / 2 - (m.t + freeH / 2 - height / 2) / px,
      ];
      return { center: lngLat(center), zoom: zoomAt(px) };
    },
  };
}
