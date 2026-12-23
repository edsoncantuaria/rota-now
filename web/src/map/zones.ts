/* Risk polygons on the map and the tooltip that names them. */
import maplibregl, { type GeoJSONSource, type Map as MapLibre } from 'maplibre-gl';
import type { MapZone } from '../risk/types';

export function drawZones(map: MapLibre, zones: readonly MapZone[]): void {
  const data = {
    type: 'FeatureCollection' as const,
    features: zones.map((zone) => ({
      type: 'Feature' as const,
      properties: {
        color: zone.color,
        quiet: !!zone.quiet,
        title: zone.title,
        detail: zone.detail,
      },
      geometry: zone.geometry,
    })),
  };
  const source = map.getSource('zones') as GeoJSONSource | undefined;
  if (source) {
    source.setData(data);
    return;
  }
  const above = map.getLayer('ring-fill') ? 'ring-fill' : undefined;
  map.addSource('zones', { type: 'geojson', data });
  map.addLayer(
    {
      id: 'zone-fill',
      type: 'fill',
      source: 'zones',
      paint: {
        'fill-color': ['get', 'color'],
        'fill-opacity': ['case', ['get', 'quiet'], 0.08, 0.2],
      },
    },
    above,
  );
  map.addLayer(
    {
      id: 'zone-line',
      type: 'line',
      source: 'zones',
      paint: {
        'line-color': ['get', 'color'],
        'line-width': ['case', ['get', 'quiet'], 0.8, 1.2],
        'line-opacity': ['case', ['get', 'quiet'], 0.65, 0.8],
      },
    },
    above,
  );
}

/** Hover (or tap) shows the name, band, score and source of the zone under the pointer. */
export function zoneTooltip(map: MapLibre, busy: () => boolean): void {
  const popup = new maplibregl.Popup({ closeButton: false, className: 'zone-tip', offset: 8 });
  const show = (event: maplibregl.MapLayerMouseEvent) => {
    const found = event.features?.[0]?.properties;
    if (!found || busy()) {
      popup.remove();
      return;
    }
    const box = document.createElement('div');
    box.dataset.testid = 'zone-tip';
    const title = document.createElement('strong');
    title.textContent = String(found.title);
    const detail = document.createElement('span');
    detail.textContent = String(found.detail);
    box.append(title, detail);
    popup.setLngLat(event.lngLat).setDOMContent(box).addTo(map);
  };
  map.on('mousemove', 'zone-fill', show);
  map.on('click', 'zone-fill', show);
  map.on('mouseleave', 'zone-fill', () => popup.remove());
}
