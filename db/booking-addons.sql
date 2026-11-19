-- Equipment added to a booking after it was made, by the customer (paid with a slip, like a new booking) or by the admin
-- before check-in (collected at check-out, or already paid). The items themselves go onto the booking's own lines,
-- rentals and stock allocations, so availability, reschedules and check-out count them like equipment booked at the start;
-- this table says what was added, by whom, what it cost and how it is paid, so an addition can be approved or undone.
-- items: JSON [{host,code,name,quantity,amount}] — host is the lock or room the item was added to.
-- amount: baht the addition adds to the booking total (its lines minus discount_change).
-- discount_change: baht the tent discount of the booking changed by (an added tent can earn a discount or take one away).
-- revision: the booking's reschedule_count when the items were added; an addition is only undone on the same dates.
-- status: pending (customer: waiting for the slip, then for the admin), confirmed, cancelled (expired, rejected or undone).
-- No foreign keys, like booking_checkins: scripts/init-db.mjs gives this table the collation of bookings.id.
CREATE TABLE IF NOT EXISTS booking_addons (
  id INT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
  booking CHAR(20) NOT NULL,
  source VARCHAR(10) NOT NULL,
  pay VARCHAR(10) NOT NULL,
  status VARCHAR(10) NOT NULL,
  revision TINYINT UNSIGNED NOT NULL,
  items TEXT NOT NULL,
  amount INT UNSIGNED NOT NULL,
  discount_change INT NOT NULL DEFAULT 0,
  request_key CHAR(36) NULL,
  expires_at DATETIME NULL,
  submitted_at DATETIME NULL,
  mime VARCHAR(32) NULL,
  slip MEDIUMBLOB NULL,
  note VARCHAR(500) NOT NULL DEFAULT '',
  created_at DATETIME NOT NULL,
  closed_at DATETIME NULL,
  UNIQUE KEY booking_addons_request (request_key),
  INDEX booking_addons_booking (booking,status),
  INDEX booking_addons_open (status,submitted_at,expires_at)
) ENGINE=InnoDB;
