-- Integrity guards that Prisma's schema language cannot express.
-- See docs/DATABASE.md §4 and docs/FINANCIAL_ACCOUNTING.md §1.

-- ── Human-friendly tracking codes (DL-001000 …) ──────────────────────────
CREATE SEQUENCE order_tracking_seq START 1000;

-- ── Value checks ──────────────────────────────────────────────────────────
ALTER TABLE orders ADD CONSTRAINT orders_cod_non_negative CHECK ("codAmount" >= 0);
ALTER TABLE orders ADD CONSTRAINT orders_fee_non_negative CHECK ("deliveryFee" >= 0);
ALTER TABLE fee_rules ADD CONSTRAINT fee_rules_amount_non_negative CHECK (amount >= 0);
ALTER TABLE fee_rules ADD CONSTRAINT fee_rules_scope_targets CHECK (
  (scope = 'GLOBAL'        AND "merchantId" IS NULL     AND "zoneId" IS NULL) OR
  (scope = 'ZONE'          AND "merchantId" IS NULL     AND "zoneId" IS NOT NULL) OR
  (scope = 'MERCHANT'      AND "merchantId" IS NOT NULL AND "zoneId" IS NULL) OR
  (scope = 'MERCHANT_ZONE' AND "merchantId" IS NOT NULL AND "zoneId" IS NOT NULL)
);
-- Merchant users must belong to exactly one merchant; staff never do.
ALTER TABLE users ADD CONSTRAINT users_merchant_role CHECK ((role = 'MERCHANT') = ("merchantId" IS NOT NULL));
ALTER TABLE ledger_lines ADD CONSTRAINT ledger_lines_non_zero CHECK (amount <> 0);

-- ── Append-only tables ────────────────────────────────────────────────────
CREATE OR REPLACE FUNCTION forbid_mutation() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  RAISE EXCEPTION 'Table % is append-only: % is not allowed (post a reversal instead)', TG_TABLE_NAME, TG_OP
    USING ERRCODE = 'P0001';
END $$;

CREATE TRIGGER journal_entries_append_only BEFORE UPDATE OR DELETE ON journal_entries
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER ledger_lines_append_only BEFORE UPDATE OR DELETE ON ledger_lines
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER order_events_append_only BEFORE UPDATE OR DELETE ON order_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER scan_events_append_only BEFORE UPDATE OR DELETE ON scan_events
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();
CREATE TRIGGER audit_logs_append_only BEFORE UPDATE OR DELETE ON audit_logs
  FOR EACH ROW EXECUTE FUNCTION forbid_mutation();

-- ── Ledger line currency must match its account ───────────────────────────
CREATE OR REPLACE FUNCTION ledger_line_currency_check() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE acc_currency "Currency";
BEGIN
  SELECT currency INTO acc_currency FROM accounts WHERE id = NEW."accountId";
  IF acc_currency IS DISTINCT FROM NEW.currency THEN
    RAISE EXCEPTION 'Ledger line currency % does not match account currency %', NEW.currency, acc_currency
      USING ERRCODE = 'P0001';
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER ledger_lines_currency BEFORE INSERT ON ledger_lines
  FOR EACH ROW EXECUTE FUNCTION ledger_line_currency_check();

-- ── Journals must balance to zero per currency (checked at COMMIT) ────────
CREATE OR REPLACE FUNCTION assert_journal_balanced(jid text) RETURNS void LANGUAGE plpgsql AS $$
DECLARE n int; bad record;
BEGIN
  SELECT count(*) INTO n FROM ledger_lines WHERE "journalId" = jid;
  IF n < 2 THEN
    RAISE EXCEPTION 'Journal % must have at least two lines', jid USING ERRCODE = 'P0001';
  END IF;
  SELECT currency, sum(amount) AS total INTO bad
    FROM ledger_lines WHERE "journalId" = jid
    GROUP BY currency HAVING sum(amount) <> 0 LIMIT 1;
  IF FOUND THEN
    RAISE EXCEPTION 'Journal % is unbalanced in % by %', jid, bad.currency, bad.total USING ERRCODE = 'P0001';
  END IF;
END $$;

CREATE OR REPLACE FUNCTION journal_entries_balanced_trg() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW.id); RETURN NULL; END $$;

CREATE OR REPLACE FUNCTION ledger_lines_balanced_trg() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN PERFORM assert_journal_balanced(NEW."journalId"); RETURN NULL; END $$;

CREATE CONSTRAINT TRIGGER journal_entries_balanced AFTER INSERT ON journal_entries
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION journal_entries_balanced_trg();
CREATE CONSTRAINT TRIGGER ledger_lines_balanced AFTER INSERT ON ledger_lines
  DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION ledger_lines_balanced_trg();
