-- Breach response: the platform can sign everyone at one school out at once.
-- An access token issued before this moment is refused on its next request,
-- and the school's refresh tokens are revoked in the same step.
ALTER TABLE "schools" ADD COLUMN "signed_out_at" TIMESTAMPTZ(3);
