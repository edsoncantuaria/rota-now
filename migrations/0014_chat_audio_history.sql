-- Voice messages live next to their chat row (same storage as photos), so expiry removes both.
ALTER TABLE `chat_messages` ADD `kind` text DEFAULT 'text' NOT NULL;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD `audio_data` text;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD `audio_type` text;--> statement-breakpoint
ALTER TABLE `chat_messages` ADD `duration_ms` integer;--> statement-breakpoint
CREATE INDEX `chat_messages_at_idx` ON `chat_messages` (`at`);--> statement-breakpoint
CREATE INDEX `order_events_courier_idx` ON `order_events` (`courier_id`,`at`);--> statement-breakpoint
CREATE INDEX `order_events_type_idx` ON `order_events` (`type`,`at`);
