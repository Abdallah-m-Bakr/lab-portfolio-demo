-- Wave UX/financial round (DR-51..DR-53) — ADDITIVE ONLY, no data rewrite.
-- 1) per-visit operational fields (age/doctor stay OUT of the customer file);
-- 2) optional line-item prices + operator-approved manual visit total;
-- 3) idempotency key for visit creation;
-- 4) settlements ledger (VisitAdjustment — never a cash payment);
-- 5) trigram search indexes for the real contains-patterns + money lookup.

ALTER TABLE "Visit" ADD COLUMN "doctorName" VARCHAR(255);
ALTER TABLE "Visit" ADD COLUMN "patientAge" INTEGER;
ALTER TABLE "Visit" ADD COLUMN "manualTotal" DECIMAL(12,2);
ALTER TABLE "Visit" ADD COLUMN "clientRequestId" VARCHAR(64);
CREATE UNIQUE INDEX "Visit_clientRequestId_key" ON "Visit"("clientRequestId");

ALTER TABLE "AnalysisLineItem" ALTER COLUMN "price" DROP NOT NULL;

CREATE TABLE "VisitAdjustment" (
    "id" BIGSERIAL NOT NULL,
    "visitId" BIGINT NOT NULL,
    "amount" DECIMAL(12,2) NOT NULL,
    "note" VARCHAR(255),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "VisitAdjustment_pkey" PRIMARY KEY ("id")
);
ALTER TABLE "VisitAdjustment" ADD CONSTRAINT "VisitAdjustment_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
CREATE INDEX "VisitAdjustment_visitId_idx" ON "VisitAdjustment"("visitId");

-- contains-pattern search support (pg_trgm ships with stock PostgreSQL contrib).
CREATE EXTENSION IF NOT EXISTS pg_trgm;
CREATE INDEX "Customer_name_trgm_idx" ON "Customer" USING gin ("name" gin_trgm_ops);
CREATE INDEX "Customer_phone_trgm_idx" ON "Customer" USING gin ("phone" gin_trgm_ops);
CREATE INDEX "Visit_doctorName_trgm_idx" ON "Visit" USING gin ("doctorName" gin_trgm_ops);
CREATE INDEX "AnalysisLineItem_name_trgm_idx" ON "AnalysisLineItem" USING gin ("name" gin_trgm_ops);

-- exact-money lookup for the global search (amount = query).
CREATE INDEX "Payment_amount_idx" ON "Payment"("amount");
CREATE INDEX "AnalysisLineItem_price_idx" ON "AnalysisLineItem"("price");
