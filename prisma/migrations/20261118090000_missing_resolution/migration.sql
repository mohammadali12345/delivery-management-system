-- Supervisor corrections:
--  * a missing package can be declared LOST (terminal). Found packages return to
--    the warehouse through the existing MISSING -> AT_WAREHOUSE transition;
--  * a delivery recorded by mistake (before its cash is settled) goes back to the
--    driver: DELIVERED_TO_RECIPIENT -> WITH_DRIVER.
ALTER TYPE "OrderStatus" ADD VALUE IF NOT EXISTS 'LOST';
ALTER TYPE "Custody" ADD VALUE IF NOT EXISTS 'LOST';

-- The custody state machine (mirrors src/domain/state/order-states.ts).
CREATE OR REPLACE FUNCTION custody_transition_allowed(f "Custody", t "Custody") RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
  SELECT (f::text, t::text) IN (
    ('AT_MERCHANT',       'WITH_PICKUP_AGENT'),
    ('WITH_PICKUP_AGENT', 'AT_WAREHOUSE'),
    ('WITH_PICKUP_AGENT', 'MISSING'),
    ('WITH_PICKUP_AGENT', 'AT_MERCHANT'),
    ('AT_WAREHOUSE',      'WITH_DRIVER'),
    ('AT_WAREHOUSE',      'RETURNED_TO_MERCHANT'),
    ('AT_WAREHOUSE',      'MISSING'),
    ('WITH_DRIVER',       'DELIVERED_TO_RECIPIENT'),
    ('DELIVERED_TO_RECIPIENT', 'WITH_DRIVER'),
    ('WITH_DRIVER',       'AT_WAREHOUSE'),
    ('WITH_DRIVER',       'MISSING'),
    ('MISSING',           'AT_WAREHOUSE'),
    ('MISSING',           'WITH_PICKUP_AGENT'),
    ('MISSING',           'WITH_DRIVER'),
    ('MISSING',           'LOST')
  )
$$;
