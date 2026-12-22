-- Delivery code kept readable so the recipient's tracking page can show it while the order is open.
ALTER TABLE `orders` ADD `recipient_code` text;
