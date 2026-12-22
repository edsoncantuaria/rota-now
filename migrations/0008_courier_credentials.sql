-- Courier credentialing: device binding, last access and the per-company audit trail.
ALTER TABLE `couriers` ADD `device_hash` text;
--> statement-breakpoint
ALTER TABLE `couriers` ADD `device_name` text DEFAULT '' NOT NULL;
--> statement-breakpoint
ALTER TABLE `couriers` ADD `last_access_at` integer;
--> statement-breakpoint
CREATE TABLE `courier_audit` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`courier_id` text NOT NULL,
	`action` text NOT NULL,
	`actor_user_id` text,
	`actor_name` text DEFAULT '' NOT NULL,
	`at` integer NOT NULL,
	`detail` text DEFAULT '' NOT NULL,
	`code_hash` text
);
--> statement-breakpoint
CREATE INDEX `courier_audit_courier_idx` ON `courier_audit` (`business_id`,`courier_id`,`at`);
--> statement-breakpoint
CREATE INDEX `courier_audit_code_idx` ON `courier_audit` (`code_hash`);
