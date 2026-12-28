-- Apply schema changes atomically. Rerunnable migrations retain existing booking records.
BEGIN;
-- Booking request snapshot: customer, service IDs, quoted whole KES amount, requested date and operational status. Payment attempts are stored separately.
CREATE TABLE IF NOT EXISTS booking_requests (
    id BIGINT GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    customer_name VARCHAR(100) NOT NULL,
    phone VARCHAR(12) NOT NULL,
    vehicle_id VARCHAR(20) NOT NULL,
    package_id VARCHAR(20),
    service_ids TEXT[] NOT NULL,
    estimated_total INTEGER NOT NULL CHECK (estimated_total > 0),
    requested_date DATE NOT NULL,
    preferred_time TIME,
    notes VARCHAR(500) NOT NULL DEFAULT '',
    status VARCHAR(20) NOT NULL DEFAULT 'pending',
    created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

-- Index requested date for scheduling and analytics.
CREATE INDEX IF NOT EXISTS booking_requests_requested_date_idx
    ON booking_requests (requested_date);

-- Upgrade the original three-state table without rewriting booking records.
-- Record update time for operational booking changes.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS booking_requests_status_check;
-- Allowed booking lifecycle statuses; active scheduling and completion use these stable IDs.
ALTER TABLE booking_requests ADD CONSTRAINT booking_requests_status_check
    CHECK (status IN ('pending','contacted','confirmed','in_progress','completed','cancelled'));
-- Unique request UUID prevents duplicate submissions; nullable for legacy records.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS request_key UUID;
CREATE UNIQUE INDEX IF NOT EXISTS booking_request_key_idx ON booking_requests(request_key);
-- Staff accounts contain usernames and salted password hashes, not plaintext credentials.
CREATE TABLE IF NOT EXISTS staff (
  username text PRIMARY KEY, password_hash text NOT NULL
);
-- Sessions refer to staff accounts; deleting an account cascades to its sessions.
CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash text PRIMARY KEY, username text NOT NULL REFERENCES staff ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
-- Current service rates by vehicle, or package discount rows; composite key prevents duplicates.
CREATE TABLE IF NOT EXISTS rates (
  item text NOT NULL, vehicle text NOT NULL, amount integer NOT NULL CHECK(amount BETWEEN 1 AND 10000000),
  PRIMARY KEY(item,vehicle)
);
ALTER TABLE rates DROP CONSTRAINT IF EXISTS valid_discount;
-- Discount rows use whole percentages below 100; service prices use the positive amount constraint.
ALTER TABLE rates ADD CONSTRAINT valid_discount CHECK(vehicle <> 'discount' OR amount < 100);
-- Physical washing bay identifiers; a booking may reference one configured bay.
CREATE TABLE IF NOT EXISTS bays (id integer PRIMARY KEY CHECK(id BETWEEN 1 AND 1000));
-- Optional active reservation assignment: bay, start and end times on requested_date.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS bay integer REFERENCES bays;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS starts time;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS ends time;
-- Keep consent and retired Cloud API columns so historical records survive the upgrade.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_updates_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_status text NOT NULL DEFAULT 'not_sent';
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_error text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_message_id text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notified_at timestamptz;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS booking_requests_whatsapp_completion_status_check;
-- Legacy provider states are retained for historical records only; no new API sends occur.
ALTER TABLE booking_requests ADD CONSTRAINT booking_requests_whatsapp_completion_status_check
  CHECK (whatsapp_completion_notification_status IN ('not_sent','pending','sending','accepted','failed'));
-- Staff-confirmed contact is separate from legacy provider acceptance and does not imply delivery/read tracking.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS completion_notified_at timestamptz;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS completion_notified_by text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS completion_notification_method text;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS completion_contact_record_check;
ALTER TABLE booking_requests ADD CONSTRAINT completion_contact_record_check CHECK (
  (completion_notified_at IS NULL AND completion_notified_by IS NULL AND completion_notification_method IS NULL)
  OR (completion_notified_at IS NOT NULL AND completion_notified_by IS NOT NULL
      AND completion_notification_method IS NOT NULL
      AND completion_notification_method IN ('whatsapp','call','other')));
-- The contact queue mainly reads completed bookings that are not recorded as notified.
CREATE INDEX IF NOT EXISTS booking_completion_contact_idx ON booking_requests (id DESC)
  WHERE status='completed' AND completion_notified_at IS NULL;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS valid_slot;
-- Confirmed or in-progress requests require a bay and valid 07:00–17:00 time interval.
ALTER TABLE booking_requests ADD CONSTRAINT valid_slot CHECK (
  status NOT IN ('confirmed','in_progress') OR
  (bay IS NOT NULL AND starts IS NOT NULL AND ends IS NOT NULL
   AND starts < ends)
);
-- Half-open intervals allow back-to-back appointments. GiST also checks concurrent writes.
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS bay_overlap;
-- Prevent concurrent overlapping assignments to the same physical bay and date; cancelled/completed requests release reservations.
ALTER TABLE booking_requests ADD CONSTRAINT bay_overlap EXCLUDE USING gist (
  int4range(bay,bay,'[]') WITH &&,
  tsrange(requested_date+starts,requested_date+ends,'[)') WITH &&
) WHERE (status IN ('confirmed','in_progress'));

-- Singleton business profile, initialized once; the merchant's secrets remain environment-only.
CREATE TABLE IF NOT EXISTS business_profile (
  id integer PRIMARY KEY CHECK(id=1), profile jsonb NOT NULL, revision integer NOT NULL DEFAULT 1
);
INSERT INTO business_profile(id,profile) VALUES(1,'{"name":"TariQ CarWash","phone":"254792750254","whatsapp":"254792750254","email":"","address":"","logo":"","primaryColor":"#c9242f","adminColor":"#007582","open":"07:00","close":"17:00","days":[1,2,3,4,5,6],"depositPercent":30}'::jsonb) ON CONFLICT DO NOTHING;
-- Replace the fixed-hours slot constraint with a shape check and a database-backed schedule guard.
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS valid_slot;
ALTER TABLE booking_requests ADD CONSTRAINT valid_slot CHECK (status NOT IN ('confirmed','in_progress') OR (bay IS NOT NULL AND starts IS NOT NULL AND ends IS NOT NULL AND starts < ends));
CREATE OR REPLACE FUNCTION enforce_business_hours() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE p jsonb;
BEGIN
  IF NEW.status IN ('confirmed','in_progress') THEN
    SELECT profile INTO p FROM business_profile WHERE id=1;
    IF NEW.starts < (p->>'open')::time OR NEW.ends > (p->>'close')::time OR NOT (p->'days' @> to_jsonb(ARRAY[extract(dow from NEW.requested_date)::integer])) THEN
      RAISE EXCEPTION 'Reservation outside business opening hours' USING ERRCODE='23514';
    END IF;
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS booking_hours_guard ON booking_requests;
CREATE TRIGGER booking_hours_guard BEFORE INSERT OR UPDATE OF status,bay,starts,ends,requested_date ON booking_requests FOR EACH ROW EXECUTE FUNCTION enforce_business_hours();
-- Quote and deposit policy are fixed when a booking is created; old requests remain unchanged.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS payment_preference text CHECK(payment_preference IN ('deposit','full'));
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS deposit_percent integer NOT NULL DEFAULT 30 CHECK(deposit_percent BETWEEN 1 AND 99);
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS payment_authorized_at timestamptz;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS payment_access_hash text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS payment_access_expires_at timestamptz;
UPDATE booking_requests SET payment_authorized_at=COALESCE(updated_at,created_at) WHERE status IN ('confirmed','in_progress') AND payment_authorized_at IS NULL;
CREATE UNIQUE INDEX IF NOT EXISTS booking_payment_access_idx ON booking_requests(payment_access_hash) WHERE payment_access_hash IS NOT NULL;
-- Immutable charge amounts and provider references distinguish sandbox from real receipts.
CREATE TABLE IF NOT EXISTS payment_attempts (
  id uuid PRIMARY KEY, booking_id bigint NOT NULL REFERENCES booking_requests(id),
  amount_kes integer NOT NULL CHECK(amount_kes>0), purpose text NOT NULL CHECK(purpose IN ('deposit','full','balance')),
  mode text NOT NULL CHECK(mode IN ('sandbox','live')), shortcode text NOT NULL,
  status text NOT NULL CHECK(status IN ('initiating','pending','uncertain','succeeded','failed')),
  checkout_id text UNIQUE, merchant_request_id text, callback_hash text NOT NULL UNIQUE,
  result_code text, created_at timestamptz NOT NULL DEFAULT now(), verified_at timestamptz, last_checked_at timestamptz
);
ALTER TABLE payment_attempts ADD COLUMN IF NOT EXISTS last_checked_at timestamptz;
-- An uncertain request blocks duplicate charges until reconciled; a failed or verified charge can be followed by another.
CREATE UNIQUE INDEX IF NOT EXISTS payment_one_active_per_booking ON payment_attempts(booking_id) WHERE status IN ('initiating','pending','uncertain');
CREATE INDEX IF NOT EXISTS payment_verified_date_idx ON payment_attempts(verified_at) WHERE status='succeeded';
-- Do not silently cancel a booking with money collected or a possible charge still in flight.
CREATE OR REPLACE FUNCTION guard_paid_cancellation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.status='cancelled' AND OLD.status IS DISTINCT FROM NEW.status AND EXISTS (
    SELECT 1 FROM payment_attempts WHERE booking_id=NEW.id AND status IN ('initiating','pending','uncertain','succeeded')
  ) THEN RAISE EXCEPTION 'Payment requires reconciliation before cancellation' USING ERRCODE='P0001'; END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS booking_payment_cancellation_guard ON booking_requests;
CREATE TRIGGER booking_payment_cancellation_guard BEFORE UPDATE OF status ON booking_requests FOR EACH ROW EXECUTE FUNCTION guard_paid_cancellation();
-- Commit only after every schema change succeeds.
COMMIT;
