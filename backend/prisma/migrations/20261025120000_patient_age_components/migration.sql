-- Operator age-components brief (new-visit page): the visit age is recorded
-- as normalized years/months/days. Years continue to ride the legacy
-- "patientAge" column; months/days are ADDITIVE nullable columns so every
-- legacy row keeps its exact meaning (years, NULL sub-units). Additive only —
-- no column is dropped, retyped, or rewritten (NFR-DATA-002: migrations-only
-- schema changes, backward compatible with all existing rows/clients).

ALTER TABLE "Visit" ADD COLUMN "patientAgeMonths" INTEGER,
                     ADD COLUMN "patientAgeDays" INTEGER;
