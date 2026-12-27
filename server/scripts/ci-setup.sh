#!/usr/bin/env bash
# Create the roles the schema grants to, then apply every migration.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
DB_URL="${DATABASE_URL:?DATABASE_URL is required}"

psql "$DB_URL" -v ON_ERROR_STOP=1 <<'SQL'
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'anon') THEN
    CREATE ROLE anon NOLOGIN;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'authenticated') THEN
    CREATE ROLE authenticated NOLOGIN;
  END IF;
END
$$;
SQL

for migration in \
  "$ROOT/sql/001_ngwesaryin_enterprise_schema.sql" \
  "$ROOT/sql/002_supabase_identity_provider.sql" \
  "$ROOT/sql/003_v772_parity.sql" \
  "$ROOT/sql/004_debt_fields_parity.sql" \
  "$ROOT/sql/005_least_privilege_rls.sql"
do
  psql "$DB_URL" -v ON_ERROR_STOP=1 -f "$migration"
done
