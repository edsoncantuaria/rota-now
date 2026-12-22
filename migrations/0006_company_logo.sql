-- Company branding printed on shipping labels: preview image and ready-to-print 1-bit graphics.
CREATE TABLE `company_settings` (
  `business_id` text PRIMARY KEY NOT NULL REFERENCES `businesses`(`id`),
  `company_name` text NOT NULL DEFAULT '',
  `include_logo` integer NOT NULL DEFAULT 1,
  `logo_data_url` text,
  `logo_zpl_100x150` text,
  `logo_zpl_100x50` text,
  `logo_width_dots_100x150` integer,
  `logo_height_dots_100x150` integer,
  `logo_width_dots_100x50` integer,
  `logo_height_dots_100x50` integer,
  `updated_at` integer NOT NULL
);
