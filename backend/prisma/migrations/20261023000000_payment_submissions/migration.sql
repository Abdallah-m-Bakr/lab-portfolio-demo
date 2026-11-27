-- Completion wave (DR-68/DR-69) — ADDITIVE ONLY, no data rewrite.
-- Payment idempotency ledger: one PaymentSubmission row per logical payment
-- submission (single OR mixed split) carrying a clientRequestId; Payment gains
-- a nullable link to its submission. Existing and keyless rows are untouched.

CREATE TABLE "PaymentSubmission" (
    "id" BIGSERIAL NOT NULL,
    "clientRequestId" VARCHAR(64) NOT NULL,
    "visitId" BIGINT NOT NULL,
    "portionCount" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "PaymentSubmission_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "PaymentSubmission_clientRequestId_key" ON "PaymentSubmission"("clientRequestId");
CREATE INDEX "PaymentSubmission_visitId_idx" ON "PaymentSubmission"("visitId");

ALTER TABLE "PaymentSubmission" ADD CONSTRAINT "PaymentSubmission_visitId_fkey" FOREIGN KEY ("visitId") REFERENCES "Visit"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "Payment" ADD COLUMN "submissionId" BIGINT;
CREATE INDEX "Payment_submissionId_idx" ON "Payment"("submissionId");
ALTER TABLE "Payment" ADD CONSTRAINT "Payment_submissionId_fkey" FOREIGN KEY ("submissionId") REFERENCES "PaymentSubmission"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
