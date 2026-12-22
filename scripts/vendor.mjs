/* Copies the MapLibre GL build from node_modules into public/vendor (served locally, no CDN). */
import { copyFileSync, mkdirSync } from 'node:fs';

mkdirSync('public/vendor', { recursive: true });
for (const file of ['maplibre-gl.js', 'maplibre-gl.css'])
  copyFileSync(`node_modules/maplibre-gl/dist/${file}`, `public/vendor/${file}`);
