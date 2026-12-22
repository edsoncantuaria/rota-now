export interface Env {
  DB: D1Database;
  ASSETS: Fetcher;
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
