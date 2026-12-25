-- The admin panel signs staff out after this many minutes without use (the
-- design document's "Login methods": a browser session with auto-logout when
-- idle). Each school chooses in Team access; 30 minutes until it does.

-- AlterTable
ALTER TABLE "schools" ADD COLUMN     "idle_minutes" INTEGER NOT NULL DEFAULT 30;

-- the choices the panel offers, and nothing else
ALTER TABLE "schools" ADD CONSTRAINT "schools_idle_minutes_check" CHECK ("idle_minutes" IN (15, 30, 60, 120, 240));
