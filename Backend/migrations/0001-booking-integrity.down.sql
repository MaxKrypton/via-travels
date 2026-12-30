-- =============================================================================
-- Rollback for 0001-booking-integrity.up.sql
--
-- Drops everything the forward migration added. `booking_room_types` was never
-- modified, so the pre-migration booking data is still intact underneath.
--
-- NOTE: this discards per-night inventory, the commission ledger and the
-- payment-event log. Take a dump first if any of it has production value.
-- =============================================================================

BEGIN;

DROP TABLE IF EXISTS commission_ledger;
DROP TABLE IF EXISTS payment_events;
DROP TABLE IF EXISTS room_date_inventory;
DROP TABLE IF EXISTS booking_items;
DROP TABLE IF EXISTS fx_rates;

DROP INDEX IF EXISTS bookings_tx_ref_idx;
DROP INDEX IF EXISTS bookings_hold_expiry_idx;
DROP INDEX IF EXISTS bookings_user_idx;

ALTER TABLE bookings DROP COLUMN IF EXISTS commission_total;
ALTER TABLE bookings DROP COLUMN IF EXISTS service_fee_total;
ALTER TABLE bookings DROP COLUMN IF EXISTS tax_total;
ALTER TABLE bookings DROP COLUMN IF EXISTS subtotal;
ALTER TABLE bookings DROP COLUMN IF EXISTS itinerary_id;
ALTER TABLE bookings DROP COLUMN IF EXISTS confirmed_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS inventory_released_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS hold_expires_at;
ALTER TABLE bookings DROP COLUMN IF EXISTS status;

ALTER TABLE bookings ALTER COLUMN total_price TYPE NUMERIC(10,2);

-- Only restore the NOT NULL if no basket-style bookings were created.
DO $$ BEGIN
  IF NOT EXISTS (SELECT 1 FROM bookings WHERE hotel_id IS NULL) THEN
    ALTER TABLE bookings ALTER COLUMN hotel_id SET NOT NULL;
  END IF;
END $$;

ALTER TABLE hotels DROP COLUMN IF EXISTS commission_rate;

DROP TYPE IF EXISTS booking_item_type;
DROP TYPE IF EXISTS booking_status;

COMMIT;
