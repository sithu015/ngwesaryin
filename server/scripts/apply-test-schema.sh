#!/usr/bin/env bash
# Create the local test database and apply SQL migrations 001-005 and 014.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
SQL_DIR="$ROOT/sql"
DB_NAME="${PGDATABASE:-ngwe_authz}"
DB_USER="${PGUSER:-ngwe_test}"
DB_PASS="${PGPASSWORD:-ngwe_test}"

if ! command -v psql >/dev/null 2>&1; then
  echo "psql is required" >&2
  exit 1
fi

sudo -u postgres psql -v ON_ERROR_STOP=1 <<SQL
DO \$\$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = '${DB_USER}') THEN
    CREATE ROLE ${DB_USER} LOGIN PASSWORD '${DB_PASS}' SUPERUSER;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ngwe_api') THEN
    CREATE ROLE ngwe_api LOGIN PASSWORD 'ngwe_api' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ngwe_norole') THEN
    CREATE ROLE ngwe_norole LOGIN PASSWORD 'ngwe_norole' NOSUPERUSER NOCREATEDB NOCREATEROLE;
  END IF;
END
\$\$;
SELECT 'CREATE DATABASE ${DB_NAME} OWNER ${DB_USER}'
 WHERE NOT EXISTS (SELECT 1 FROM pg_database WHERE datname = '${DB_NAME}')\gexec
GRANT CONNECT ON DATABASE ${DB_NAME} TO ngwe_api, ngwe_norole;
SQL

export PGPASSWORD="$DB_PASS"
for file in \
  001_ngwesaryin_enterprise_schema.sql \
  002_supabase_identity_provider.sql \
  003_v772_parity.sql \
  004_debt_fields_parity.sql \
  005_least_privilege_rls.sql \
  014_ensure_partition_coverage.sql
do
  echo "Applying $file"
  psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 -f "$SQL_DIR/$file"
done

psql -h 127.0.0.1 -U "$DB_USER" -d "$DB_NAME" -v ON_ERROR_STOP=1 <<SQL
GRANT CONNECT ON DATABASE ${DB_NAME} TO ngwe_api, ngwe_norole;
GRANT USAGE ON SCHEMA public, security TO ngwe_api, ngwe_norole;
GRANT ngwesaryin_app TO ngwe_api;
REVOKE ngwesaryin_app FROM ngwe_norole;
SQL

echo "Schema applied to ${DB_NAME}"
