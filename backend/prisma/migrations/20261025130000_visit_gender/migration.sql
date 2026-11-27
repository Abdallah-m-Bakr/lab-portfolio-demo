-- Gender brief (new-visit page): patient gender per visit, stable machine
-- codes 'male' | 'female'. ADDITIVE nullable column — legacy rows keep NULL
-- (displayed as "not recorded"), nothing is rewritten or dropped.

ALTER TABLE "Visit" ADD COLUMN "gender" VARCHAR(16);
