-- The admin panel's second sign-in step (the design document's "Login
-- methods": username or email and password, with an OTP as the second step;
-- and "Admin panel: second login step"). Each school turns it on in Team
-- access; schools set up in the console start with it on.

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "sign_in_code" BOOLEAN NOT NULL DEFAULT false;

-- A computer trusted for the code is forgotten when its person signs out
-- everywhere: trust given before this time no longer counts.
ALTER TABLE "users" ADD COLUMN     "trust_reset_at" TIMESTAMPTZ(3);
