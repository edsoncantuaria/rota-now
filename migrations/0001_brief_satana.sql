CREATE TABLE `payments` (
	`id` text PRIMARY KEY NOT NULL,
	`business_id` text NOT NULL,
	`order_id` text,
	`kind` text DEFAULT 'delivery' NOT NULL,
	`provider` text NOT NULL,
	`provider_ref` text DEFAULT '' NOT NULL,
	`status` text DEFAULT 'pending' NOT NULL,
	`method` text DEFAULT 'unknown' NOT NULL,
	`installments` integer DEFAULT 1 NOT NULL,
	`amount_cents` integer NOT NULL,
	`currency` text DEFAULT 'BRL' NOT NULL,
	`checkout_url` text,
	`pix_code` text,
	`provider_payment_id` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`business_id`) REFERENCES `businesses`(`id`) ON UPDATE no action ON DELETE no action,
	FOREIGN KEY (`order_id`) REFERENCES `orders`(`id`) ON UPDATE no action ON DELETE no action
);
--> statement-breakpoint
CREATE INDEX `payments_business_idx` ON `payments` (`business_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `payments_order_idx` ON `payments` (`order_id`);--> statement-breakpoint
CREATE INDEX `payments_provider_ref_idx` ON `payments` (`provider`,`provider_ref`);--> statement-breakpoint
ALTER TABLE `businesses` ADD `subscription_state` text DEFAULT 'inactive' NOT NULL;--> statement-breakpoint
ALTER TABLE `businesses` ADD `subscription_paid_until` integer;