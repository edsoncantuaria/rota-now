-- Optional load capacity of a driver's vehicle and size of a load. NULL means not declared.
ALTER TABLE `couriers` ADD `capacity_kg` real;--> statement-breakpoint
ALTER TABLE `couriers` ADD `capacity_m3` real;--> statement-breakpoint
ALTER TABLE `orders` ADD `weight_kg` real;--> statement-breakpoint
ALTER TABLE `orders` ADD `volume_m3` real;
