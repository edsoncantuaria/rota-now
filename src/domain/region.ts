/* Extent of the state of Rio de Janeiro (IBGE mesh), for the default view and the data cuts. */
export const RJ_BOUNDS = {
  minLng: -44.89,
  minLat: -23.38,
  maxLng: -40.95,
  maxLat: -20.76,
};

/** Widest side of a map area the zone layer is served for: the whole state on a narrow screen. */
export const MAX_BBOX_SPAN_DEG = 16;

/** True when the point falls inside the box of the state; a coarse test, used to frame the map. */
export const inStateBox = (point: { lat: number; lng: number }): boolean =>
  point.lng >= RJ_BOUNDS.minLng &&
  point.lng <= RJ_BOUNDS.maxLng &&
  point.lat >= RJ_BOUNDS.minLat &&
  point.lat <= RJ_BOUNDS.maxLat;
