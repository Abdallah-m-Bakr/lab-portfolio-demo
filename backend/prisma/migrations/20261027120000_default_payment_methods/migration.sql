-- DR-07 default payment-method reference rows for EVERY environment.
--
-- Why: the dev seed (prisma/seed.ts) is deliberately dev-only (TASK §4.3), so a
-- freshly provisioned production database — Neon + Railway in the hosted
-- topology — had an EMPTY PaymentMethod table: `GET /api/v1/payment-methods`
-- returned {"data":[]} and no payment method could ever be chosen on the
-- published site. The true DR-07 v1 reference set is product data, not dev
-- convenience, so it now ships with the migration trail (the same
-- "payment-method safety net" INSERT this repo already uses in
-- scripts/seed-prod-volume.sql).
--
-- Idempotent by the stable `code` unique key: rows an operator RENAMED or
-- added afterwards are never rewritten (upsert `update: {}` semantics, exactly
-- like seed.ts). Safe to re-run; `prisma migrate deploy` applies it once.
--
-- The three DR-07 v1 defaults (operator-approved OQ-02, 2026-10-18):
--   CASH          → نقدًا
--   INSTAPAY      → إنستاباي
--   VODAFONE_CASH → فودافون كاش

INSERT INTO "PaymentMethod" ("code", "name", "createdAt", "updatedAt")
VALUES
  ('CASH', 'نقدًا', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('INSTAPAY', 'إنستاباي', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP),
  ('VODAFONE_CASH', 'فودافون كاش', CURRENT_TIMESTAMP, CURRENT_TIMESTAMP)
ON CONFLICT ("code") DO NOTHING;
