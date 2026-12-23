-- Answers of the address search, by normalized address; rows older than 30 days are purged.
CREATE TABLE `geocode_cache` (
	`key` text PRIMARY KEY NOT NULL,
	`results` text NOT NULL,
	`created_at` integer NOT NULL
);--> statement-breakpoint
CREATE INDEX `geocode_cache_created_idx` ON `geocode_cache` (`created_at`);
