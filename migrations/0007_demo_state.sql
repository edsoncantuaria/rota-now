-- Single-row control of the optional demo seed (key/value; the public demo resets daily).
CREATE TABLE `demo_state` (
	`key` text PRIMARY KEY NOT NULL,
	`value` text NOT NULL
);
