-- Structured address behind the display text of places, loads and planned stops.
ALTER TABLE `stores` ADD `cep` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `street` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `house_number` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `complement` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `district` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `city` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `uf` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `stores` ADD `reference` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `cep` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `street` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `house_number` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `complement` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `district` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `city` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `uf` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `orders` ADD `reference` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `cep` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `street` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `house_number` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `complement` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `district` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `city` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `uf` text DEFAULT '' NOT NULL;--> statement-breakpoint
ALTER TABLE `route_plan_stops` ADD `reference` text DEFAULT '' NOT NULL;
