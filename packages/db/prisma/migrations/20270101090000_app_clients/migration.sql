-- The design's app_clients: each app build (the common app or a school's own,
-- by its brand slug) and the school it may reach. A platform table: the
-- platform team registers a school's app in the console. The school column is
-- only_school_id, not school_id, so the table stays readable before a school
-- is chosen (sign-in needs it).
CREATE TABLE "app_clients" (
    "id" UUID NOT NULL,
    "brand" TEXT NOT NULL,
    "name" TEXT NOT NULL,
    "only_school_id" UUID,
    "updated_by_id" UUID,
    "updated_by_name" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "app_clients_pkey" PRIMARY KEY ("id"),
    CONSTRAINT "app_clients_brand_check" CHECK ("brand" ~ '^[a-z0-9-]{1,40}$'),
    CONSTRAINT "app_clients_name_check" CHECK (length(btrim("name")) BETWEEN 1 AND 60),
    -- the common app reaches every school
    CONSTRAINT "app_clients_common_check" CHECK ("brand" <> 'common' OR "only_school_id" IS NULL)
);

CREATE UNIQUE INDEX "app_clients_brand_key" ON "app_clients"("brand");
CREATE INDEX "app_clients_only_school_id_idx" ON "app_clients"("only_school_id");

-- a school that is deleted takes its own app with it: that app then signs no one in
ALTER TABLE "app_clients" ADD CONSTRAINT "app_clients_only_school_id_fkey" FOREIGN KEY ("only_school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "app_clients" ADD CONSTRAINT "app_clients_updated_by_id_fkey" FOREIGN KEY ("updated_by_id") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- The common app is there from the start, for every school.
INSERT INTO "app_clients" ("id", "brand", "name", "only_school_id", "updated_at")
VALUES (gen_random_uuid(), 'common', 'School ERP', NULL, CURRENT_TIMESTAMP);

-- the app role reads and writes it like every table (grants are given per table)
SELECT erp_secure_school_tables();
