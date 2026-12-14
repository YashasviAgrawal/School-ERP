-- Who or what an audit entry is about, in words at the time it was written
-- (a person's or a role's name). The before/after hold only what changed, so
-- without this an entry about an unchanged name couldn't say whose it was.
ALTER TABLE "audit_log" ADD COLUMN "subject" TEXT;
