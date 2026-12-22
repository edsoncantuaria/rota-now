-- GPS anti-fraud: open signals per courier and the device evidence of each track point.
CREATE TABLE `gps_signals` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`courier_id` text NOT NULL,
	`signal` text NOT NULL,
	`source` text DEFAULT 'position' NOT NULL,
	`first_at` integer NOT NULL,
	`last_at` integer NOT NULL,
	`hits` integer DEFAULT 1 NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`resolved_at` integer
);
--> statement-breakpoint
CREATE INDEX `gps_signals_courier_idx` ON `gps_signals` (`business_id`,`courier_id`,`resolved_at`);
--> statement-breakpoint
ALTER TABLE `courier_track_points` ADD `is_mocked` integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE `courier_track_points` ADD `provider` text DEFAULT '' NOT NULL;
