-- Smoke test for schema.sql. Run on an empty, disposable database: psql -v ON_ERROR_STOP=1 -f check.sql
\pset footer off
INSERT INTO risk_zones (uf, ibge_municipio, external_ref, provider, kind, name, geom, score_estrutural, score_historico)
VALUES ('RJ','3304557','check-1','check','setor','Check square',
  ST_Multi(ST_GeomFromText('POLYGON((-43.20 -22.91,-43.19 -22.91,-43.19 -22.90,-43.20 -22.90,-43.20 -22.91))',4326)), 0.6, 0.5);
INSERT INTO risk_events (provider, external_ref, category, severity, location, radius_m, area, occurred_at, expires_at)
VALUES
  ('check','live','barricade',0.9, ST_SetSRID(ST_MakePoint(-43.185,-22.905),4326), 120,
    ST_GeomFromText('POLYGON((0 0,1 0,1 1,0 0))',4326), now() - interval '1 hour', now() + interval '5 hour'),
  ('check','old','flooding',0.7, ST_SetSRID(ST_MakePoint(-43.170,-22.905),4326), 200,
    ST_GeomFromText('POLYGON((0 0,1 0,1 1,0 0))',4326), now() - interval '10 day', now() - interval '9 day');

\echo == zones and events crossed by a west-east line
WITH line AS (SELECT ST_GeomFromText('LINESTRING(-43.21 -22.905,-43.18 -22.905)',4326) AS g)
SELECT 'zone' AS what, name AS label FROM risk_zones, line WHERE ST_Intersects(geom, line.g)
UNION ALL
SELECT 'event', category FROM risk_events_active, line WHERE ST_Intersects(area, line.g);

\echo == event area was derived from point and radius (expected about pi*r^2 m2)
SELECT external_ref, radius_m, round(ST_Area(area::geography)) AS area_m2 FROM risk_events ORDER BY external_ref;

\echo == index used by an intersection query
SET enable_seqscan = off;
EXPLAIN (COSTS OFF) SELECT 1 FROM risk_zones
  WHERE ST_Intersects(geom, ST_MakeEnvelope(-43.21,-22.92,-43.18,-22.89,4326));
RESET enable_seqscan;

\echo == purge keeps active events
SELECT purge_expired_events(interval '7 days') AS purged;
SELECT count(*) AS remaining FROM risk_events;

INSERT INTO risk_snapshots_audit (audit_key, business_id, request, zones, events, engine, result, payload_sha256, safe_route)
VALUES ('ra_check','biz','{}','[]','[]','osrm','{}','0', ST_GeomFromText('LINESTRING(-43.21 -22.905,-43.18 -22.905)',4326));
\echo == changing a recorded column must fail
\set ON_ERROR_STOP off
UPDATE risk_snapshots_audit SET result = '{"x":1}' WHERE audit_key = 'ra_check';
\set ON_ERROR_STOP on
\echo == first approval is accepted
UPDATE risk_snapshots_audit SET approved_by = 'dispatcher', approved_at = now() WHERE audit_key = 'ra_check';

\echo == the next three statements must fail
\set ON_ERROR_STOP off
UPDATE risk_snapshots_audit SET approved_by = 'other' WHERE audit_key = 'ra_check';
DELETE FROM risk_snapshots_audit WHERE audit_key = 'ra_check';
TRUNCATE risk_snapshots_audit;
\echo == row survived
SELECT audit_key, approved_by, result::text FROM risk_snapshots_audit;
