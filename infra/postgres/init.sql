-- Runs once when the Postgres container is first created (and by hand on a
-- dev machine: psql -U postgres -f infra/postgres/init.sql).
-- Three roles, as the tech plan asks:
--   erp_owner  owns the schema and runs migrations
--   erp_app    what the API and worker use; NO BYPASSRLS, so row-level security always applies
--   erp_report read-only, for the platform console's all-schools reports
--   erp_backup reads everything and writes nothing, for the nightly pg_dump
-- The passwords here are for local development only; production sets its own.
DO $$
BEGIN
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_owner') THEN
    CREATE ROLE erp_owner LOGIN PASSWORD 'erp_owner_dev';
  END IF;
  -- prisma migrate dev makes a throwaway "shadow" database to check migrations
  ALTER ROLE erp_owner CREATEDB;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_app') THEN
    CREATE ROLE erp_app LOGIN PASSWORD 'erp_app_dev' NOBYPASSRLS;
  END IF;
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_report') THEN
    CREATE ROLE erp_report LOGIN PASSWORD 'erp_report_dev' NOBYPASSRLS;
  END IF;
  -- reads every table (pg_read_all_data) and every school's rows through its
  -- own read-only policy (the backup_role migration); still NO BYPASSRLS
  IF NOT EXISTS (SELECT FROM pg_roles WHERE rolname = 'erp_backup') THEN
    CREATE ROLE erp_backup LOGIN PASSWORD 'erp_backup_dev' NOBYPASSRLS;
  END IF;
  GRANT pg_read_all_data TO erp_backup;
END
$$;

SELECT 'CREATE DATABASE erp OWNER erp_owner'
WHERE NOT EXISTS (SELECT FROM pg_database WHERE datname = 'erp')\gexec

\connect erp
GRANT CONNECT ON DATABASE erp TO erp_app, erp_report, erp_backup;
GRANT USAGE ON SCHEMA public TO erp_app, erp_report;
