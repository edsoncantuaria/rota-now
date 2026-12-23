-- Report of each sync run, plus cache and daily spend of the web mentions search.
ALTER TABLE `risk_sync_state` ADD `meta` text DEFAULT '{}' NOT NULL;--> statement-breakpoint
CREATE TABLE `risk_buzz_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`payload` text NOT NULL,
	`checked_at` integer NOT NULL
);--> statement-breakpoint
CREATE TABLE `risk_buzz_spend` (
	`day` text PRIMARY KEY NOT NULL,
	`micro_usd` integer DEFAULT 0 NOT NULL
);
