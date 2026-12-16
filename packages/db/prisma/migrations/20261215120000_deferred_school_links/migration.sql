-- Links between two rows of the same school that don't cascade (a student's
-- photo, a document's file, a certificate's year…) are checked at the end of
-- the transaction. Deleting a whole school removes both ends together, and
-- Postgres cascades table by table: checked at once, these links failed or
-- not depending on the order it happened to pick.
ALTER TABLE "files" ALTER CONSTRAINT "files_school_id_replaces_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "school_exports" ALTER CONSTRAINT "school_exports_school_id_file_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "students" ALTER CONSTRAINT "students_school_id_photo_file_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "student_documents" ALTER CONSTRAINT "student_documents_school_id_file_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "staff_profiles" ALTER CONSTRAINT "staff_profiles_school_id_photo_file_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "certificates" ALTER CONSTRAINT "certificates_school_id_file_id_fkey" DEFERRABLE INITIALLY DEFERRED;
ALTER TABLE "certificates" ALTER CONSTRAINT "certificates_school_id_session_id_fkey" DEFERRABLE INITIALLY DEFERRED;
