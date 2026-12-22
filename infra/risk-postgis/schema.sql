-- Risk store for PostgreSQL 16 + PostGIS 3.4. Optional external database: the application
-- itself runs on D1; this schema is for operators that keep the risk layer in PostGIS.
-- Safe to run more than once.
CREATE EXTENSION IF NOT EXISTS postgis;
CREATE EXTENSION IF NOT EXISTS pgcrypto;

CREATE TABLE IF NOT EXISTS risk_zones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uf char(2) NOT NULL,
  ibge_municipio char(7),
  external_ref text,
  provider text NOT NULL,
  kind text NOT NULL CHECK (kind IN ('favela','bairro','cisp','setor','via','manual')),
  name text NOT NULL,
  geom geometry(MultiPolygon,4326) NOT NULL CHECK (ST_IsValid(geom)),
  score_estrutural numeric(4,3) NOT NULL DEFAULT 0 CHECK (score_estrutural BETWEEN 0 AND 1),
  score_historico numeric(4,3) NOT NULL DEFAULT 0 CHECK (score_historico BETWEEN 0 AND 1),
  recurrence_boost numeric(4,3) NOT NULL DEFAULT 0 CHECK (recurrence_boost BETWEEN 0 AND 1),
  manual_block boolean NOT NULL DEFAULT false,
  business_id text,
  properties jsonb NOT NULL DEFAULT '{}',
  valid_from timestamptz NOT NULL DEFAULT now(),
  valid_to timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_ref)
);
CREATE INDEX IF NOT EXISTS risk_zones_geom_gix ON risk_zones USING GIST (geom);
CREATE INDEX IF NOT EXISTS risk_zones_uf_idx ON risk_zones (uf, ibge_municipio, kind);

CREATE TABLE IF NOT EXISTS risk_events (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  uf char(2),
  ibge_municipio char(7),
  provider text NOT NULL,
  external_ref text,
  category text NOT NULL,
  severity numeric(4,3) NOT NULL CHECK (severity BETWEEN 0 AND 1),
  location geometry(Point,4326) NOT NULL,
  radius_m integer NOT NULL CHECK (radius_m BETWEEN 25 AND 2000),
  area geometry(Polygon,4326) NOT NULL,
  occurred_at timestamptz NOT NULL,
  expires_at timestamptz NOT NULL CHECK (expires_at > occurred_at),
  business_id text,
  payload jsonb NOT NULL DEFAULT '{}',
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (provider, external_ref)
);
CREATE INDEX IF NOT EXISTS risk_events_area_gix ON risk_events USING GIST (area);
CREATE INDEX IF NOT EXISTS risk_events_loc_gix ON risk_events USING GIST (location);
CREATE INDEX IF NOT EXISTS risk_events_exp_idx ON risk_events (expires_at);

CREATE TABLE IF NOT EXISTS driver_detours (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  business_id text NOT NULL,
  courier_id text NOT NULL,
  order_id text,
  route_id text,
  category text NOT NULL CHECK (category IN ('traffic','danger','restricted','other')),
  reason text NOT NULL,
  note text,
  location geometry(Point,4326) NOT NULL,
  accuracy_m numeric,
  reported_at timestamptz NOT NULL,
  client_id text NOT NULL,
  risk_event_id uuid REFERENCES risk_events(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (courier_id, client_id)
);
CREATE INDEX IF NOT EXISTS driver_detours_loc_gix ON driver_detours USING GIST (location);
CREATE INDEX IF NOT EXISTS driver_detours_business_idx ON driver_detours (business_id, reported_at);

CREATE TABLE IF NOT EXISTS risk_snapshots_audit (
  audit_key text PRIMARY KEY,
  business_id text NOT NULL,
  requested_by text,
  requested_at timestamptz NOT NULL DEFAULT now(),
  request jsonb NOT NULL,
  zones jsonb NOT NULL,
  events jsonb NOT NULL,
  engine text NOT NULL,
  engine_payload jsonb,
  safe_route geometry(LineString,4326),
  fast_route geometry(LineString,4326),
  result jsonb NOT NULL,
  destination_in_critical boolean NOT NULL DEFAULT false,
  approved_by text,
  approved_at timestamptz,
  payload_sha256 text NOT NULL
);
CREATE INDEX IF NOT EXISTS risk_audit_safe_gix ON risk_snapshots_audit USING GIST (safe_route);
CREATE INDEX IF NOT EXISTS risk_audit_business_idx ON risk_snapshots_audit (business_id, requested_at);

-- The event area is always derived from the point and radius, in metres.
CREATE OR REPLACE FUNCTION risk_events_fill_area() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.area := ST_Buffer(NEW.location::geography, NEW.radius_m)::geometry;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS risk_events_area ON risk_events;
CREATE TRIGGER risk_events_area BEFORE INSERT OR UPDATE ON risk_events
  FOR EACH ROW EXECUTE FUNCTION risk_events_fill_area();

CREATE OR REPLACE FUNCTION risk_touch_updated_at() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS risk_zones_touch ON risk_zones;
CREATE TRIGGER risk_zones_touch BEFORE UPDATE ON risk_zones
  FOR EACH ROW EXECUTE FUNCTION risk_touch_updated_at();

CREATE OR REPLACE VIEW risk_events_active AS
  SELECT * FROM risk_events WHERE expires_at > now();

CREATE OR REPLACE FUNCTION purge_expired_events(keep interval) RETURNS integer LANGUAGE plpgsql AS $$
DECLARE removed integer;
BEGIN
  DELETE FROM risk_events WHERE expires_at < now() - keep;
  GET DIAGNOSTICS removed = ROW_COUNT;
  RETURN removed;
END $$;

-- Audit rows never change. The only permitted update is the first approval.
CREATE OR REPLACE FUNCTION risk_audit_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF TG_OP <> 'UPDATE' THEN
    RAISE EXCEPTION 'risk_snapshots_audit is immutable';
  END IF;
  IF OLD.approved_at IS NOT NULL THEN
    RAISE EXCEPTION 'risk_snapshots_audit approval is already recorded';
  END IF;
  IF to_jsonb(NEW) - 'approved_by' - 'approved_at'
     IS DISTINCT FROM to_jsonb(OLD) - 'approved_by' - 'approved_at' THEN
    RAISE EXCEPTION 'risk_snapshots_audit is immutable';
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS risk_audit_rows ON risk_snapshots_audit;
CREATE TRIGGER risk_audit_rows BEFORE UPDATE OR DELETE ON risk_snapshots_audit
  FOR EACH ROW EXECUTE FUNCTION risk_audit_guard();
DROP TRIGGER IF EXISTS risk_audit_truncate ON risk_snapshots_audit;
CREATE TRIGGER risk_audit_truncate BEFORE TRUNCATE ON risk_snapshots_audit
  FOR EACH STATEMENT EXECUTE FUNCTION risk_audit_guard();
