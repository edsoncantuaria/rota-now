-- Driver consent for changes to a route already in execution.
ALTER TABLE `route_plans` ADD `updated_at` integer;
--> statement-breakpoint
CREATE TABLE `route_proposals` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`courier_id` text NOT NULL,
	`order_id` text,
	`kind` text NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`payload_json` text NOT NULL,
	`base_json` text NOT NULL,
	`summary_json` text NOT NULL,
	`proposed_by` text NOT NULL,
	`proposed_by_name` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`expires_at` integer NOT NULL,
	`responded_at` integer,
	`responded_by` text,
	`decline_reason` text DEFAULT '' NOT NULL,
	`decline_note` text DEFAULT '' NOT NULL
);
--> statement-breakpoint
CREATE INDEX `route_proposals_business_idx` ON `route_proposals` (`business_id`,`created_at`);
--> statement-breakpoint
CREATE UNIQUE INDEX `route_proposals_pending_uq` ON `route_proposals` (`courier_id`) WHERE `status` = 'pending';
