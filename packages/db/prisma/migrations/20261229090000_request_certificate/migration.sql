-- A certificate request ends with the certificate the office issued for it.
ALTER TABLE "requests" ADD COLUMN "certificate_id" UUID;

CREATE UNIQUE INDEX "requests_school_id_certificate_id_key" ON "requests"("school_id", "certificate_id");

-- checked at commit, like the other "in use" links: deleting a school or a
-- student removes both the request and the certificate, in either order
ALTER TABLE "requests" ADD CONSTRAINT "requests_school_id_certificate_id_fkey" FOREIGN KEY ("school_id", "certificate_id") REFERENCES "certificates"("school_id", "id") ON DELETE NO ACTION ON UPDATE NO ACTION DEFERRABLE INITIALLY DEFERRED;

-- only a certificate request carries one
ALTER TABLE "requests" ADD CONSTRAINT "requests_certificate_id_kind_check" CHECK ("certificate_id" IS NULL OR "kind" = 'certificate');

SELECT erp_secure_school_tables();
