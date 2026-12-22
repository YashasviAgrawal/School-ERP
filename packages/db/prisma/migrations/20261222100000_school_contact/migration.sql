-- The school's own contact details (office phone, email, website), kept up
-- to date by the school in Settings > School profile and printed under the
-- address on letterheads.
ALTER TABLE "schools" ADD COLUMN "contact" JSONB;
