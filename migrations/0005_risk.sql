-- Dynamic risk, driver detours, audited route requests and registered/one-off places.
ALTER TABLE `stores` ADD COLUMN `kind` text NOT NULL DEFAULT 'store';
--> statement-breakpoint
ALTER TABLE `stores` ADD COLUMN `origin` text NOT NULL DEFAULT 'user';
--> statement-breakpoint
CREATE TABLE `risk_zones` (
  `id` text PRIMARY KEY NOT NULL,
  `uf` text NOT NULL,
  `ibge_municipio` text,
  `external_ref` text NOT NULL,
  `provider` text NOT NULL,
  `kind` text NOT NULL CHECK (`kind` IN ('favela','bairro','cisp','setor','via','manual')),
  `name` text NOT NULL,
  `geom` text NOT NULL,
  `min_lng` real NOT NULL,
  `min_lat` real NOT NULL,
  `max_lng` real NOT NULL,
  `max_lat` real NOT NULL,
  `score_estrutural` real NOT NULL DEFAULT 0 CHECK (`score_estrutural` BETWEEN 0 AND 1),
  `score_historico` real NOT NULL DEFAULT 0 CHECK (`score_historico` BETWEEN 0 AND 1),
  `manual_block` integer NOT NULL DEFAULT 0,
  `business_id` text,
  `properties` text NOT NULL DEFAULT '{}',
  `valid_from` integer NOT NULL,
  `valid_to` integer,
  `created_at` integer NOT NULL,
  `updated_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `risk_zones_ref_uq` ON `risk_zones` (`provider`, `external_ref`);
--> statement-breakpoint
CREATE INDEX `risk_zones_bbox_idx` ON `risk_zones` (`min_lng`, `max_lng`, `min_lat`, `max_lat`);
--> statement-breakpoint
CREATE INDEX `risk_zones_business_idx` ON `risk_zones` (`business_id`);
--> statement-breakpoint
CREATE TABLE `risk_events` (
  `id` text PRIMARY KEY NOT NULL,
  `provider` text NOT NULL,
  `external_ref` text NOT NULL,
  `category` text NOT NULL,
  `severity` real NOT NULL CHECK (`severity` BETWEEN 0 AND 1),
  `lat` real NOT NULL,
  `lng` real NOT NULL,
  `radius_m` integer NOT NULL CHECK (`radius_m` BETWEEN 25 AND 2000),
  `occurred_at` integer NOT NULL,
  `expires_at` integer NOT NULL,
  `business_id` text,
  `confirmed` integer NOT NULL DEFAULT 0,
  `payload` text NOT NULL DEFAULT '{}',
  `created_at` integer NOT NULL,
  CHECK (`expires_at` > `occurred_at`)
);
--> statement-breakpoint
CREATE UNIQUE INDEX `risk_events_ref_uq` ON `risk_events` (`provider`, `external_ref`);
--> statement-breakpoint
CREATE INDEX `risk_events_exp_idx` ON `risk_events` (`expires_at`);
--> statement-breakpoint
CREATE TABLE `driver_detours` (
  `id` text PRIMARY KEY NOT NULL,
  `business_id` text NOT NULL,
  `courier_id` text NOT NULL,
  `order_id` text,
  `route_id` text,
  `category` text NOT NULL CHECK (`category` IN ('traffic','danger','restricted','other')),
  `reason` text NOT NULL,
  `note` text NOT NULL DEFAULT '',
  `lat` real NOT NULL,
  `lng` real NOT NULL,
  `accuracy_m` real,
  `reported_at` integer NOT NULL,
  `client_id` text NOT NULL,
  `risk_event_id` text,
  `created_at` integer NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `driver_detours_client_uq` ON `driver_detours` (`courier_id`, `client_id`);
--> statement-breakpoint
CREATE INDEX `driver_detours_business_idx` ON `driver_detours` (`business_id`, `reported_at`);
--> statement-breakpoint
CREATE TABLE `risk_audit` (
  `audit_key` text PRIMARY KEY NOT NULL,
  `business_id` text NOT NULL,
  `requested_by` text NOT NULL,
  `requested_at` integer NOT NULL,
  `request` text NOT NULL,
  `zones` text NOT NULL,
  `events` text NOT NULL,
  `engine` text NOT NULL,
  `engine_payload` text,
  `safe_route` text,
  `fast_route` text,
  `result` text NOT NULL,
  `destination_in_critical` integer NOT NULL DEFAULT 0,
  `approved_by` text,
  `approved_at` integer,
  `payload_sha256` text NOT NULL
);
--> statement-breakpoint
CREATE INDEX `risk_audit_business_idx` ON `risk_audit` (`business_id`, `requested_at`);
--> statement-breakpoint
CREATE TRIGGER `risk_audit_no_update` BEFORE UPDATE OF
  `audit_key`, `business_id`, `requested_by`, `requested_at`, `request`, `zones`, `events`, `engine`,
  `engine_payload`, `safe_route`, `fast_route`, `result`, `destination_in_critical`, `payload_sha256`
ON `risk_audit`
BEGIN
  SELECT RAISE(ABORT, 'risk_audit is immutable');
END;
--> statement-breakpoint
CREATE TRIGGER `risk_audit_approve_once` BEFORE UPDATE OF `approved_by`, `approved_at` ON `risk_audit`
WHEN OLD.`approved_at` IS NOT NULL
BEGIN
  SELECT RAISE(ABORT, 'risk_audit approval is immutable');
END;
--> statement-breakpoint
-- Rows can only leave with their business (account erasure).
CREATE TRIGGER `risk_audit_no_delete` BEFORE DELETE ON `risk_audit`
WHEN EXISTS (SELECT 1 FROM `businesses` WHERE `id` = OLD.`business_id`)
BEGIN
  SELECT RAISE(ABORT, 'risk_audit is immutable');
END;
--> statement-breakpoint
CREATE TABLE `risk_sync_state` (
  `provider` text PRIMARY KEY NOT NULL,
  `last_attempt_at` integer NOT NULL,
  `last_ok_at` integer,
  `items` integer NOT NULL DEFAULT 0,
  `error` text NOT NULL DEFAULT ''
);
