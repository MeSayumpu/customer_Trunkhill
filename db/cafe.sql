-- Cafe drinks shown as quick picks when taking an order (app/admin/cafe.jsx). Only the menu is kept: the orders of a
-- sales round stay in the browser that took them.
CREATE TABLE IF NOT EXISTS cafe_menu (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  name VARCHAR(80) NOT NULL,
  price INT UNSIGNED NOT NULL DEFAULT 0,
  sort_order INT NOT NULL DEFAULT 0,
  updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP ON UPDATE CURRENT_TIMESTAMP
);
