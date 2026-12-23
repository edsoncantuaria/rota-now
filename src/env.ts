export interface Env {
  /** D1 database for normal deployments; absent on the SQLite Durable Object demo. */
  DB?: D1Database;
  /** SQLite Durable Object used as the database when DB is absent. */
  DEMO_DB?: DurableObjectNamespace;
  /** "1" enables the public demo: automatic seed, demo sign-in, lazy daily reset, no mail or charges. */
  SEED_DEMO?: string;
  ASSETS: Fetcher;
  /** "1" lets local tests inject IP geolocation headers; ignored on demo and non-local hosts. */
  GEO_TEST_HEADERS?: string;
  /** "1" lets local tests register http webhooks on loopback addresses. */
  WEBHOOK_ALLOW_LOCAL?: string;
  /** "1" on installations that share a network (LAN, VPN) with their label printers. */
  PRINTER_ALLOW_PRIVATE?: string;
  /** "1" lets local tests print to a fake printer on loopback. */
  PRINTER_TEST_LOOPBACK?: string;
  /** Second geocoder used when the first one finds nothing (Photon by default). */
  GEOCODE_FALLBACK_URL?: string;
  /** Brazilian postal code lookup (ViaCEP by default). */
  VIACEP_URL?: string;
  LIVE: DurableObjectNamespace;
  /** Optional object storage for POD photos and signatures; D1 base64 is used when absent. */
  PODS?: R2Bucket;
  APP_URL: string;
  /** Days a recorded route is kept (default 90). */
  POSITION_RETENTION_DAYS?: string;
  /** Map tiles (raster) drawn under the pins; must honor the provider's usage policy. */
  MAP_TILE_URL?: string;
  MAP_TILE_ATTRIBUTION?: string;
  /** Vector map styles (MapLibre style JSON); OpenFreeMap when absent. May reference pmtiles:// sources. */
  MAP_STYLE_URL?: string;
  MAP_STYLE_URL_DARK?: string;
  /** Download address of the courier app shown on the landing page. */
  COURIER_APP_URL?: string;
  /** Where the map's grid is anchored (defaults to the demo city's origin). */
  MAP_ORIGIN_LAT?: string;
  MAP_ORIGIN_LNG?: string;
  /** Address search: nominatim (default) | photon | mapbox, plus the provider endpoint. */
  GEOCODE_PROVIDER?: string;
  GEOCODE_URL?: string;
  GEOCODE_TOKEN?: string;
  /** Identifies the deployment to the geocoding provider (OSM policy asks for a contact). */
  GEOCODE_CONTACT?: string;
  /** Server-side key; with it Google answers first. Never sent to the browser or the app. */
  GOOGLE_MAPS_API_KEY?: string;
  GOOGLE_GEOCODE_URL?: string;
  /** Esri World Geocoder, the house-number fallback; on by default with the public providers. */
  ARCGIS_URL?: string;
  ARCGIS_API_KEY?: string;
  /** OSRM routing base URL (default https://router.project-osrm.org). */
  OSRM_BASE_URL?: string;
  /** Optional VROOM base URL for PDPTW delegation; the internal solver is the fallback. */
  VROOM_BASE_URL?: string;
  /** Milliseconds without a new courier position before the stopped alert opens (default 10). */
  COURIER_STOPPED_MINUTES?: string;
  /** Password-reset e-mail goes straight through SMTP. Without it the failure is visible (503). */
  SMTP_HOST?: string;
  SMTP_PORT?: string;
  SMTP_USER?: string;
  SMTP_PASS?: string;
  SMTP_FROM?: string;
  /** Attempts per window on the auth routes (login, register, forgot). Default 5. */
  AUTH_LIMITS_MAX?: string;
  /** Payments: mercadopago | stripe (disabled when absent). */
  PAYMENT_PROVIDER?: string;
  DELIVERY_FEE_CENTS?: string;
  SUBSCRIPTION_PRICE_CENTS?: string;
  CURRENCY?: string;
  MERCADOPAGO_ACCESS_TOKEN?: string;
  MERCADOPAGO_API_URL?: string;
  MERCADOPAGO_WEBHOOK_SECRET?: string;
  STRIPE_SECRET_KEY?: string;
  STRIPE_API_URL?: string;
  STRIPE_WEBHOOK_SECRET?: string;
  STRIPE_SUBSCRIPTION_PRICE_ID?: string;
  /** Route engines, tried in this order; without them OSRM alternatives are scored (degraded). */
  GRAPHHOPPER_URL?: string;
  GRAPHHOPPER_PROFILE?: string;
  GRAPHHOPPER_API_KEY?: string;
  VALHALLA_BASE_URL?: string;
  /** Fogo Cruzado account; the adapter stays off without it. */
  FOGO_CRUZADO_EMAIL?: string;
  FOGO_CRUZADO_PASSWORD?: string;
  FOGOCRUZADO_BASE_URL?: string;
  /** State codes to read, comma separated (default RJ,PE,BA,PA). */
  FOGOCRUZADO_STATES?: string;
  /** Older single-state setting, a name or a code. */
  FOGOCRUZADO_STATE?: string;
  /** Time limit of each call to a risk source (default 10000). */
  RISK_FETCH_TIMEOUT_MS?: string;
  /** Enables the web search of recent mentions of an area; server side only. */
  OPENROUTER_API_KEY?: string;
  OPENROUTER_BUZZ_MODEL?: string;
  /** Ceiling of that search per day (default 0.80). */
  OPENROUTER_DAILY_BUDGET_USD?: string;
  OPENROUTER_BASE_URL?: string;
  ISP_CSV_URL?: string;
  DATARIO_FAVELAS_URL?: string;
  /** "off" stops the scheduled download of public data / the loading of the bundled snapshot. */
  RISK_SYNC?: string;
  RISK_BASELINE?: string;
  /** Structural score of a favela limit, 0..1 (default 0.6): an operating parameter. */
  RISK_STRUCTURAL_FAVELA?: string;
  TRAFFIC_PROVIDER?: string;
  TRAFFIC_API_KEY?: string;
}

export interface SessionUser {
  userId: string;
  businessId: string;
  name: string;
  email: string;
  role: string;
}

export interface CourierAuth {
  courierId: string;
  businessId: string;
}

export type AppBindings = { Bindings: Env; Variables: { user: SessionUser; courier: CourierAuth } };
