-- The academic calendar's own entries (the design's calendar_events): events and parent-teacher meetings.

-- CreateTable
CREATE TABLE "calendar_events" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "session_id" UUID NOT NULL,
    "kind" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "starts_on" DATE NOT NULL,
    "ends_on" DATE NOT NULL,
    "start_min" INTEGER,
    "end_min" INTEGER,
    "place" TEXT,
    "details" TEXT,
    "audience" TEXT NOT NULL DEFAULT 'school',
    "class_ids" UUID[] DEFAULT ARRAY[]::UUID[],
    "created_by" UUID,
    "created_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "calendar_events_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "calendar_events_school_id_starts_on_idx" ON "calendar_events"("school_id", "starts_on");

-- CreateIndex
CREATE UNIQUE INDEX "calendar_events_school_id_id_key" ON "calendar_events"("school_id", "id");

-- AddForeignKey
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_school_id_session_id_fkey" FOREIGN KEY ("school_id", "session_id") REFERENCES "academic_sessions"("school_id", "id") ON DELETE CASCADE ON UPDATE NO ACTION;


-- an event or a meeting, for the whole school, some classes or staff; a time is a start (and maybe an end) in the day
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_kind" CHECK ("kind" IN ('event', 'ptm'));
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_audience" CHECK (
  "audience" IN ('school', 'classes', 'staff')
  AND ("audience" = 'classes') = (cardinality("class_ids") > 0)
  AND NOT ("kind" = 'ptm' AND "audience" = 'staff')
);
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_days" CHECK ("ends_on" >= "starts_on");
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_times" CHECK (
  ("start_min" IS NULL OR "start_min" BETWEEN 0 AND 1439)
  AND ("end_min" IS NULL OR ("start_min" IS NOT NULL AND "end_min" > "start_min" AND "end_min" <= 1439))
);

-- the new table is a school table: row-level security like every other
SELECT erp_secure_school_tables();

-- Who sees the calendar: every staff role (a teacher for their own classes and the school's events);
-- who adds events and meetings: the school admin and the principal
DO $$
DECLARE s record;
BEGIN
  FOR s IN SELECT id FROM schools LOOP
    PERFORM set_config('app.school_id', s.id::text, true);
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'calendar.view',
           (CASE WHEN r.key = 'teacher' THEN 'assigned' ELSE 'all' END)::grant_scope
    FROM roles r WHERE r.school_id = s.id AND r.audience = 'staff'
    ON CONFLICT DO NOTHING;
    INSERT INTO role_permissions (id, school_id, role_id, permission, scope)
    SELECT gen_random_uuid(), r.school_id, r.id, 'calendar.manage', 'all'::grant_scope
    FROM roles r WHERE r.school_id = s.id AND r.key IN ('school_admin', 'principal')
    ON CONFLICT DO NOTHING;
  END LOOP;
  PERFORM set_config('app.school_id', '', true);
END
$$;
