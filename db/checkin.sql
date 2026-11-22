-- Check-in at the camp: confirmed booking → check-in → check-out.
-- No foreign keys here: on an upgraded site the database default collation differs from the older bookings table, which
-- makes MariaDB refuse them. scripts/init-db.mjs converts these tables to the collation of bookings.id after creating them.
-- booking_checkins keeps when the guests arrived, the guest counts the booking had before the admin entered the actual
-- ones, a short note, and added_amount: the baht of equipment added at (or after) check-in, which is not paid yet and is
-- collected with the check-out bill. Times are UTC, like the other times in this database.
CREATE TABLE IF NOT EXISTS booking_checkins (
  booking CHAR(20) PRIMARY KEY,
  booked_adults SMALLINT UNSIGNED NOT NULL,
  booked_children SMALLINT UNSIGNED NOT NULL,
  booked_seniors SMALLINT UNSIGNED NOT NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  added_amount INT UNSIGNED NOT NULL DEFAULT 0,
  checked_in_at DATETIME NOT NULL
) ENGINE=InnoDB;

-- One row per piece of equipment added at check-in. The same quantities are also on the booking's own lines and stock
-- allocations, so availability and the customer's booking page count them; this table says what was added and when.
CREATE TABLE IF NOT EXISTS booking_checkin_items (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking CHAR(20) NOT NULL,
  code VARCHAR(24) NOT NULL,
  name VARCHAR(120) NOT NULL,
  quantity INT UNSIGNED NOT NULL,
  unit_price INT UNSIGNED NOT NULL,
  nights SMALLINT UNSIGNED NOT NULL,
  amount INT UNSIGNED NOT NULL,
  created_at DATETIME NOT NULL,
  INDEX booking_checkin_items_booking (booking)
) ENGINE=InnoDB;

-- Plots moved by the admin or manager from the check-in day on (the customer's plot had a problem, or they asked for
-- another one). The booking line takes the new plot at the same price; the nights from from_night on are held on the
-- new plot, earlier nights stay on the old one. who = 'admin' or 'manager'.
CREATE TABLE IF NOT EXISTS booking_plot_moves (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking CHAR(20) NOT NULL,
  from_code VARCHAR(24) NOT NULL,
  from_name VARCHAR(120) NOT NULL,
  to_code VARCHAR(24) NOT NULL,
  to_name VARCHAR(120) NOT NULL,
  from_night DATE NOT NULL,
  who VARCHAR(10) NOT NULL,
  moved_at DATETIME NOT NULL,
  INDEX booking_plot_moves_booking (booking)
) ENGINE=InnoDB;

-- Bookings the admin or manager made at the camp for guests who walked in (app/admin/walk-in.jsx, lib/walk-in.js).
-- They are confirmed at once, with no payment window. pay: 'cash' (taken at the desk), 'transfer' (a slip may be kept in
-- booking_payments), 'checkout' (the booking total is collected with the check-out bill: amount_due).
CREATE TABLE IF NOT EXISTS booking_walkins (
  booking CHAR(20) PRIMARY KEY,
  who VARCHAR(10) NOT NULL,
  pay VARCHAR(10) NOT NULL,
  amount_due INT UNSIGNED NOT NULL DEFAULT 0,
  created_at DATETIME NOT NULL
) ENGINE=InnoDB;
