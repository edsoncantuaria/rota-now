import type { Env } from '../../env';
import type { RouteEngine } from './engine';
import { graphhopper } from './graphhopper';
import { osrm } from './osrm';
import { valhalla } from './valhalla';

/** Preference order: weighted polygons, hard exclusions, alternatives only. */
export const engineChain = (env: Env): RouteEngine[] =>
  [graphhopper, valhalla, osrm].filter((engine) => engine.configured(env));
