import maplibregl, { type Map as MapLibre } from 'maplibre-gl';
import { Protocol } from 'pmtiles';

let protocolReady = false;

/** Lets configured styles read `pmtiles://` archives. */
export function registerPmtiles(): void {
  if (protocolReady) return;
  maplibregl.addProtocol('pmtiles', new Protocol().tile);
  protocolReady = true;
}

/** The stock dark style hides streets; a dispatcher has to read them. */
function liftStreets(map: MapLibre): void {
  for (const layer of map.getStyle().layers) {
    if (layer.type !== 'line' || layer['source-layer'] !== 'transportation') continue;
    map.setPaintProperty(
      layer.id,
      'line-color',
      /motorway|major|trunk|primary/.test(layer.id) ? '#3a4a60' : '#253141',
    );
  }
}

/** Shifts the stock light/dark styles toward the product paper and ink. */
export function tintStyle(map: MapLibre, theme: 'light' | 'dark'): void {
  const paint: [string, string, string][] =
    theme === 'light'
      ? [
          ['background', 'background-color', '#f1f1ec'],
          ['water', 'fill-color', '#c9dde3'],
          ['park', 'fill-color', '#dfe8da'],
        ]
      : [
          ['background', 'background-color', '#0d1218'],
          ['water', 'fill-color', '#152535'],
        ];
  for (const [layer, property, value] of paint)
    if (map.getLayer(layer)) map.setPaintProperty(layer, property, value);
  if (theme === 'dark') liftStreets(map);
}
