-- =============================================================================
-- 0001  Booking integrity: date-ranged inventory, server-side pricing,
--       idempotent payments, commission ledger, generalised booking items.
--
-- Safe to re-run (every statement is guarded). Rollback: 0001-booking-integrity.down.sql
--
-- Background: availability was a single `room.available_inventory` counter with
-- no dates attached, and `processExpiredCheckouts()` credited it back on every
-- call with no idempotency marker. Those counters are therefore untrustworthy
-- and are reset from `total_inventory` at the end of this migration.
-- =============================================================================

BEGIN;

-- ---------------------------------------------------------------------------
-- 1. Enums
-- ---------------------------------------------------------------------------
DO $$ BEGIN
  CREATE TYPE booking_status AS ENUM (
    'pending_payment', 'confirmed', 'cancelled', 'expired', 'completed'
  );
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

DO $$ BEGIN
  CREATE TYPE booking_item_type AS ENUM ('room', 'tourism_entry');
EXCEPTION WHEN duplicate_object THEN NULL; END $$;

-- ---------------------------------------------------------------------------
-- 2. Hotels: per-property commission
-- ---------------------------------------------------------------------------
ALTER TABLE hotels ADD COLUMN IF NOT EXISTS commission_rate NUMERIC(5,2);

-- ---------------------------------------------------------------------------
-- 3. Bookings: lifecycle, hold expiry, server-computed money breakdown
-- ---------------------------------------------------------------------------
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS status                 booking_status NOT NULL DEFAULT 'pending_payment';
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS hold_expires_at        TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS inventory_released_at  TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS confirmed_at           TIMESTAMP;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS itinerary_id           UUID;
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS subtotal               NUMERIC(12,2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS tax_total              NUMERIC(12,2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS service_fee_total      NUMERIC(12,2);
ALTER TABLE bookings ADD COLUMN IF NOT EXISTS commission_total       NUMERIC(12,2);

-- Widen money columns: 10,2 caps out at ~99.9M, which overflows in RWF
-- (a single luxury booking can exceed that at ~1,450 RWF/USD).
ALTER TABLE bookings ALTER COLUMN total_price TYPE NUMERIC(12,2);

-- An itinerary basket may contain no hotel stay at all (permits only).
ALTER TABLE bookings ALTER COLUMN hotel_id DROP NOT NULL;

-- ---------------------------------------------------------------------------
-- 4. New tables
-- ---------------------------------------------------------------------------

-- Per-room, per-night reservation counts. Replaces the global counter.
CREATE TABLE IF NOT EXISTS room_date_inventory (
  room_id        UUID NOT NULL REFERENCES room(id) ON DELETE CASCADE,
  date           DATE NOT NULL,
  units_reserved INTEGER NOT NULL DEFAULT 0,
  updated_at     TIMESTAMP NOT NULL DEFAULT NOW(),
  PRIMARY KEY (room_id, date),
  CONSTRAINT room_date_inventory_non_negative CHECK (units_reserved >= 0)
);
CREATE INDEX IF NOT EXISTS room_date_inventory_date_idx ON room_date_inventory(date);

-- One line per purchased thing: a room-night block, or a permit/activity/transfer.
CREATE TABLE IF NOT EXISTS booking_items (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        UUID NOT NULL REFERENCES bookings(id) ON DELETE CASCADE,
  item_type         booking_item_type NOT NULL,
  room_id           UUID REFERENCES room(id),
  tourism_entry_id  UUID REFERENCES tourism_entries(id),
  description       VARCHAR(255) NOT NULL,
  supplier_hotel_id UUID REFERENCES hotels(id),
  start_date        TIMESTAMP NOT NULL,
  end_date          TIMESTAMP NOT NULL,
  quantity          INTEGER NOT NULL,
  num_guests        INTEGER NOT NULL,
  units             INTEGER NOT NULL,
  unit_price        NUMERIC(12,2) NOT NULL,
  subtotal          NUMERIC(12,2) NOT NULL,
  service_fee       NUMERIC(12,2) NOT NULL DEFAULT 0,
  tax               NUMERIC(12,2) NOT NULL DEFAULT 0,
  discount          NUMERIC(12,2) NOT NULL DEFAULT 0,
  total             NUMERIC(12,2) NOT NULL,
  commission        NUMERIC(12,2) NOT NULL DEFAULT 0,
  currency          VARCHAR(3) NOT NULL,
  created_at        TIMESTAMP NOT NULL DEFAULT NOW(),
  -- Exactly one target, matching item_type.
  CONSTRAINT booking_items_target_matches_type CHECK (
    (item_type = 'room'          AND room_id IS NOT NULL AND tourism_entry_id IS NULL) OR
    (item_type = 'tourism_entry' AND tourism_entry_id IS NOT NULL AND room_id IS NULL)
  ),
  CONSTRAINT booking_items_positive_quantity CHECK (quantity > 0 AND units > 0)
);
CREATE INDEX IF NOT EXISTS booking_items_booking_idx ON booking_items(booking_id);
CREATE INDEX IF NOT EXISTS booking_items_room_idx    ON booking_items(room_id);

-- Webhook/verification idempotency. Flutterwave retries deliveries.
CREATE TABLE IF NOT EXISTS payment_events (
  id               UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  event_key        VARCHAR(255) NOT NULL,
  provider         VARCHAR(30) NOT NULL DEFAULT 'flutterwave',
  event_type       VARCHAR(60),
  tx_ref           VARCHAR(255),
  booking_id       UUID REFERENCES bookings(id),
  amount           NUMERIC(12,2),
  currency         VARCHAR(3),
  status           VARCHAR(40),
  payload          JSONB,
  processed_at     TIMESTAMP,
  processing_error TEXT,
  created_at       TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS payment_events_event_key_idx ON payment_events(event_key);
CREATE INDEX        IF NOT EXISTS payment_events_tx_ref_idx    ON payment_events(tx_ref);

-- What Via earned and what each supplier is owed.
CREATE TABLE IF NOT EXISTS commission_ledger (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  booking_id        UUID NOT NULL REFERENCES bookings(id),
  booking_item_id   UUID REFERENCES booking_items(id) ON DELETE CASCADE,
  hotel_id          UUID REFERENCES hotels(id),
  gross_amount      NUMERIC(12,2) NOT NULL,
  commission_rate   NUMERIC(5,2)  NOT NULL,
  commission_amount NUMERIC(12,2) NOT NULL,
  supplier_payout   NUMERIC(12,2) NOT NULL,
  currency          VARCHAR(3) NOT NULL,
  state             VARCHAR(20) NOT NULL DEFAULT 'accrued',
  settled_at        TIMESTAMP,
  created_at        TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE INDEX IF NOT EXISTS commission_ledger_booking_idx ON commission_ledger(booking_id);
CREATE INDEX IF NOT EXISTS commission_ledger_hotel_idx   ON commission_ledger(hotel_id);

-- Single source of FX truth (was hardcoded as 1470 in the app, 1300 in the API).
CREATE TABLE IF NOT EXISTS fx_rates (
  id             UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  base_currency  VARCHAR(3) NOT NULL,
  quote_currency VARCHAR(3) NOT NULL,
  rate           NUMERIC(18,8) NOT NULL,
  source         VARCHAR(40) NOT NULL DEFAULT 'manual',
  fetched_at     TIMESTAMP NOT NULL DEFAULT NOW()
);
CREATE UNIQUE INDEX IF NOT EXISTS fx_rates_pair_idx ON fx_rates(base_currency, quote_currency);

-- ---------------------------------------------------------------------------
-- 5. Booking indexes (tx_ref must be unique so webhook lookups are unambiguous)
-- ---------------------------------------------------------------------------
CREATE INDEX IF NOT EXISTS bookings_user_idx        ON bookings(user_id);
CREATE INDEX IF NOT EXISTS bookings_hold_expiry_idx ON bookings(status, hold_expires_at);

-- Null out duplicate tx_refs on older rows before enforcing uniqueness; keep
-- the earliest booking for each reference.
UPDATE bookings b SET tx_ref = NULL
WHERE tx_ref IS NOT NULL
  AND EXISTS (
    SELECT 1 FROM bookings o
    WHERE o.tx_ref = b.tx_ref
      AND (o.created_at, o.id) < (b.created_at, b.id)
  );

CREATE UNIQUE INDEX IF NOT EXISTS bookings_tx_ref_idx
  ON bookings(tx_ref) WHERE tx_ref IS NOT NULL;

-- ---------------------------------------------------------------------------
-- 6. Backfill: booking lifecycle status from the old flags
-- ---------------------------------------------------------------------------
UPDATE bookings SET status = CASE
  WHEN cancelled_booking IS TRUE AND payment_status = 'failed' THEN 'expired'::booking_status
  WHEN cancelled_booking IS TRUE                               THEN 'cancelled'::booking_status
  WHEN payment_status = 'completed' AND check_out_date < NOW() THEN 'completed'::booking_status
  WHEN payment_status = 'completed'                            THEN 'confirmed'::booking_status
  ELSE 'pending_payment'::booking_status
END;

UPDATE bookings SET confirmed_at = updated_at
WHERE status IN ('confirmed', 'completed') AND confirmed_at IS NULL;

-- Anything already terminal has, by definition, no live inventory hold.
UPDATE bookings SET inventory_released_at = COALESCE(cancellation_timestamp, updated_at)
WHERE status IN ('cancelled', 'expired', 'completed') AND inventory_released_at IS NULL;

-- Give live pending bookings a concrete deadline instead of an implicit one.
UPDATE bookings SET hold_expires_at = created_at + INTERVAL '30 minutes'
WHERE status = 'pending_payment' AND hold_expires_at IS NULL;

-- ---------------------------------------------------------------------------
-- 7. Backfill: booking_room_types -> booking_items
--    Prices are reconstructed from current room_pricing; where a booking has a
--    stored total we apportion it instead, so historical receipts stay truthful.
--    Lines for rooms that have since been deleted are skipped: there is no room
--    left to point at. Those bookings keep their rows in booking_room_types.
-- ---------------------------------------------------------------------------
INSERT INTO booking_items (
  booking_id, item_type, room_id, description, supplier_hotel_id,
  start_date, end_date, quantity, num_guests, units,
  unit_price, subtotal, service_fee, tax, total, commission, currency
)
SELECT
  brt.booking_id,
  'room'::booking_item_type,
  brt."roomTypeId",
  COALESCE(r.type, 'Room'),
  h.id,
  b.check_in_date,
  b.check_out_date,
  GREATEST(1, brt.num_rooms),
  GREATEST(1, COALESCE(brt.num_guests, 1)),
  GREATEST(1, DATE_PART('day', b.check_out_date - b.check_in_date)::int) AS units,
  COALESCE(rp.room_fee, 0),
  COALESCE(rp.room_fee, 0) * brt.num_rooms
    * GREATEST(1, DATE_PART('day', b.check_out_date - b.check_in_date)::int),
  0, 0,
  -- Apportion the recorded booking total across its room-type lines.
  COALESCE(b.total_price, 0) / NULLIF(
    (SELECT COUNT(*) FROM booking_room_types x WHERE x.booking_id = brt.booking_id), 0),
  0,
  COALESCE(b.currency, 'USD')
FROM booking_room_types brt
JOIN bookings b   ON b.id = brt.booking_id
JOIN room r       ON r.id = brt."roomTypeId"
LEFT JOIN hotels h ON h.id = r.hotel_id
-- One price only: a room with two price rows must not be counted twice.
LEFT JOIN LATERAL (
  SELECT room_fee FROM room_pricing p WHERE p."roomTypeId" = brt."roomTypeId" LIMIT 1
) rp ON TRUE
WHERE NOT EXISTS (
  SELECT 1 FROM booking_items bi WHERE bi.booking_id = brt.booking_id
);

-- ---------------------------------------------------------------------------
-- 8. Backfill: rebuild per-night inventory from bookings that still hold rooms
-- ---------------------------------------------------------------------------
INSERT INTO room_date_inventory (room_id, date, units_reserved)
SELECT
  bi.room_id,
  night::date,
  SUM(bi.quantity)::int
FROM booking_items bi
JOIN bookings b ON b.id = bi.booking_id
CROSS JOIN LATERAL generate_series(
  bi.start_date::date,
  (bi.end_date::date - INTERVAL '1 day')::date,
  INTERVAL '1 day'
) AS night
WHERE bi.item_type = 'room'
  AND bi.room_id IS NOT NULL
  AND b.status IN ('pending_payment', 'confirmed')
  AND b.inventory_released_at IS NULL
  AND b.check_out_date >= NOW()
GROUP BY bi.room_id, night::date
ON CONFLICT (room_id, date) DO UPDATE
  SET units_reserved = EXCLUDED.units_reserved,
      updated_at     = NOW();

-- ---------------------------------------------------------------------------
-- 9. Repair the corrupted global counter
--    It was inflated without bound by the non-idempotent release path. Nothing
--    reads it any more; reset it so legacy readers see something sane.
-- ---------------------------------------------------------------------------
UPDATE room SET available_inventory = total_inventory
WHERE available_inventory IS DISTINCT FROM total_inventory;

-- ---------------------------------------------------------------------------
-- 10. Seed FX. Replace with a live feed; these are launch defaults only.
-- ---------------------------------------------------------------------------
INSERT INTO fx_rates (base_currency, quote_currency, rate, source) VALUES
  ('USD', 'RWF', 1450.00000000, 'seed'),
  ('USD', 'EUR', 0.92000000,    'seed'),
  ('USD', 'GBP', 0.79000000,    'seed'),
  ('USD', 'USD', 1.00000000,    'seed')
ON CONFLICT (base_currency, quote_currency) DO NOTHING;

COMMIT;
