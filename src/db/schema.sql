BEGIN;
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

CREATE INDEX IF NOT EXISTS booking_requests_requested_date_idx
    ON booking_requests (requested_date);

-- Upgrade the original three-state table without rewriting booking records.
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS updated_at TIMESTAMPTZ;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS booking_requests_status_check;
ALTER TABLE booking_requests ADD CONSTRAINT booking_requests_status_check
    CHECK (status IN ('pending','contacted','confirmed','in_progress','completed','cancelled'));
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS request_key UUID;
CREATE UNIQUE INDEX IF NOT EXISTS booking_request_key_idx ON booking_requests(request_key);
CREATE TABLE IF NOT EXISTS staff (
  username text PRIMARY KEY, password_hash text NOT NULL
);
CREATE TABLE IF NOT EXISTS staff_sessions (
  token_hash text PRIMARY KEY, username text NOT NULL REFERENCES staff ON DELETE CASCADE,
  expires_at timestamptz NOT NULL
);
CREATE TABLE IF NOT EXISTS rates (
  item text NOT NULL, vehicle text NOT NULL, amount integer NOT NULL CHECK(amount BETWEEN 1 AND 10000000),
  PRIMARY KEY(item,vehicle)
);
ALTER TABLE rates DROP CONSTRAINT IF EXISTS valid_discount;
ALTER TABLE rates ADD CONSTRAINT valid_discount CHECK(vehicle <> 'discount' OR amount < 100);
CREATE TABLE IF NOT EXISTS bays (id integer PRIMARY KEY CHECK(id BETWEEN 1 AND 1000));
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS bay integer REFERENCES bays;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS starts time;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS ends time;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_updates_opt_in boolean NOT NULL DEFAULT false;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_status text NOT NULL DEFAULT 'not_sent';
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notification_error text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_message_id text;
ALTER TABLE booking_requests ADD COLUMN IF NOT EXISTS whatsapp_completion_notified_at timestamptz;
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS booking_requests_whatsapp_completion_status_check;
ALTER TABLE booking_requests ADD CONSTRAINT booking_requests_whatsapp_completion_status_check
  CHECK (whatsapp_completion_notification_status IN ('not_sent','pending','sending','accepted','failed'));
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS valid_slot;
ALTER TABLE booking_requests ADD CONSTRAINT valid_slot CHECK (
  status NOT IN ('confirmed','in_progress') OR
  (bay IS NOT NULL AND starts IS NOT NULL AND ends IS NOT NULL
   AND starts >= '07:00' AND ends <= '17:00' AND starts < ends)
);
-- Half-open intervals allow back-to-back appointments. GiST also checks concurrent writes.
ALTER TABLE booking_requests DROP CONSTRAINT IF EXISTS bay_overlap;
ALTER TABLE booking_requests ADD CONSTRAINT bay_overlap EXCLUDE USING gist (
  int4range(bay,bay,'[]') WITH &&,
  tsrange(requested_date+starts,requested_date+ends,'[)') WITH &&
) WHERE (status IN ('confirmed','in_progress'));
COMMIT;
