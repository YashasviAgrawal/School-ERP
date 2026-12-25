-- Module 4: export one school's data (a ZIP made by the worker).

-- CreateTable
CREATE TABLE "school_exports" (
    "id" UUID NOT NULL,
    "school_id" UUID NOT NULL,
    "requested_by_platform" UUID,
    "reason" TEXT NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'queued',
    "file_id" UUID,
    "size" INTEGER,
    "error" TEXT,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finished_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),

    CONSTRAINT "school_exports_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "school_exports_school_id_created_at_idx" ON "school_exports"("school_id", "created_at" DESC);

-- CreateIndex
CREATE UNIQUE INDEX "school_exports_school_id_id_key" ON "school_exports"("school_id", "id");

-- AddForeignKey
ALTER TABLE "school_exports" ADD CONSTRAINT "school_exports_school_id_fkey" FOREIGN KEY ("school_id") REFERENCES "schools"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_exports" ADD CONSTRAINT "school_exports_requested_by_platform_fkey" FOREIGN KEY ("requested_by_platform") REFERENCES "platform_users"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "school_exports" ADD CONSTRAINT "school_exports_school_id_file_id_fkey" FOREIGN KEY ("school_id", "file_id") REFERENCES "files"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION;


-- a school table: row-level security and grants like every other
SELECT erp_secure_school_tables();
