ALTER TABLE `businesses` ADD `geofence_radius_m` integer DEFAULT 80 NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `timezone` text DEFAULT 'America/Sao_Paulo' NOT NULL;--> statement-breakpoint
ALTER TABLE `users` ADD `role` text DEFAULT 'admin' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `address` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `active` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `version` integer DEFAULT 1 NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `public_token` text;--> statement-breakpoint
ALTER TABLE `orders` ADD `en_route_pickup_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `en_route_dropoff_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `arrived_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `failed_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `failure_reason` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `eta_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `eta_updated_at` integer;--> statement-breakpoint
ALTER TABLE `orders` ADD `sla_state` text DEFAULT '' NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX `orders_public_token_uq` ON `orders` (`public_token`);--> statement-breakpoint
CREATE TABLE `delivery_windows` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`store_id` text NOT NULL,
	`weekday` integer NOT NULL,
	`start_minute` integer NOT NULL,
	`end_minute` integer NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`store_id`) REFERENCES `stores`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `delivery_windows_store_idx` ON `delivery_windows` (`store_id`,`weekday`);--> statement-breakpoint
CREATE TABLE `pods` (
	`order_id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`courier_id` text NOT NULL,
	`received_by` text NOT NULL,
	`photo_data` text,
	`photo_type` text,
	`photo_key` text,
	`signature_data` text,
	`signature_type` text,
	`signature_key` text,
	`lat` real,
	`lng` real,
	`captured_at` integer,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE TABLE `chat_messages` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`order_id` text,
	`courier_id` text NOT NULL,
	`sender` text NOT NULL,
	`sender_user_id` text,
	`body` text NOT NULL,
	`at` integer NOT NULL,
	`read_at` integer,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `chat_messages_order_idx` ON `chat_messages` (`order_id`,`at`);--> statement-breakpoint
CREATE INDEX `chat_messages_courier_idx` ON `chat_messages` (`business_id`,`courier_id`,`at`);--> statement-breakpoint
CREATE TABLE `occurrences` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`order_id` text NOT NULL,
	`courier_id` text,
	`reason` text NOT NULL,
	`note` text DEFAULT '' NOT NULL,
	`photo_data` text,
	`photo_type` text,
	`photo_key` text,
	`lat` real,
	`lng` real,
	`at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `occurrences_order_idx` ON `occurrences` (`order_id`,`at`);--> statement-breakpoint
CREATE TABLE `idempotency_mutations` (
	`scope` text NOT NULL,
	`mutation_id` text NOT NULL,
	`business_id` text NOT NULL,
	`status` integer NOT NULL,
	`body` text NOT NULL,
	`created_at` integer NOT NULL,
	PRIMARY KEY(`scope`, `mutation_id`)
);
--> statement-breakpoint
CREATE TABLE `alerts` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`order_id` text,
	`courier_id` text,
	`type` text NOT NULL,
	`severity` text DEFAULT 'warning' NOT NULL,
	`message` text DEFAULT '' NOT NULL,
	`data` text DEFAULT '{}' NOT NULL,
	`status` text DEFAULT 'open' NOT NULL,
	`dedupe_key` text DEFAULT '' NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`acknowledged_at` integer,
	`acknowledged_by` text,
	`resolved_at` integer,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `alerts_business_status_idx` ON `alerts` (`business_id`,`status`,`created_at`);--> statement-breakpoint
CREATE INDEX `alerts_dedupe_idx` ON `alerts` (`business_id`,`dedupe_key`,`status`);--> statement-breakpoint
CREATE TABLE `route_plans` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`name` text DEFAULT '' NOT NULL,
	`request_json` text NOT NULL,
	`result_json` text NOT NULL,
	`geometry_json` text,
	`distance_m` integer,
	`duration_s` integer,
	`source` text,
	`departure_at` integer,
	`created_by` text,
	`assigned_courier_id` text,
	`assigned_at` integer,
	`acknowledged_at` integer,
	`status` text DEFAULT 'draft' NOT NULL,
	`created_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`assigned_courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `route_plans_business_idx` ON `route_plans` (`business_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `route_plans_courier_idx` ON `route_plans` (`assigned_courier_id`,`assigned_at`);--> statement-breakpoint
CREATE TABLE `route_plan_stops` (
	`id` text PRIMARY KEY NOT NULL,
	`plan_id` text NOT NULL,
	`business_id` text NOT NULL,
	`seq` integer NOT NULL,
	`type` text NOT NULL,
	`label` text DEFAULT '' NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`order_id` text,
	`pair_id` text,
	`ready_from` integer,
	`due_by` integer,
	`service_minutes` integer DEFAULT 3 NOT NULL,
	`eta` integer,
	`service_start` integer,
	`wait_ms` integer,
	`margin_min` integer,
	`feasible` integer DEFAULT 1 NOT NULL,
	`infeasible_reason` text DEFAULT '' NOT NULL,
	`leg_geometry_json` text,
	`leg_distance_m` integer,
	`leg_duration_s` integer,
	FOREIGN KEY (`plan_id`) REFERENCES `route_plans`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `route_plan_stops_plan_idx` ON `route_plan_stops` (`plan_id`,`seq`);--> statement-breakpoint
CREATE TABLE `courier_track_points` (
	`courier_id` text NOT NULL,
	`point_id` text NOT NULL,
	`business_id` text NOT NULL,
	`lat` real NOT NULL,
	`lng` real NOT NULL,
	`accuracy` real,
	`at` integer NOT NULL,
	`received_at` integer NOT NULL,
	PRIMARY KEY(`courier_id`, `point_id`),
	FOREIGN KEY (`courier_id`) REFERENCES `couriers`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `courier_track_points_idx` ON `courier_track_points` (`courier_id`,`at`);
