-- ============================================================================
-- NgweSarYin Enterprise Ledger & Security Architecture Schema (PostgreSQL 17.6)
-- Target DB: db4me.cc.cd (Supabase PostgreSQL instance, postgres database)
-- Principles:
--   1. Strict ACID & SERIALIZABLE / Row-Locked Concurrency
--   2. Double-Entry Bookkeeping (journal_entries + ledger_lines, SUM(debit)=SUM(credit))
--   3. Exact Fixed-Point NUMERIC(19,4) + ISO 4217 currency_code (Zero FLOAT/DOUBLE)
--   4. Append-Only Immutable Ledger + Reversing/Adjusting Entries + Soft-Delete
--   5. Tiered Data Classification (Tier 1 Argon2id/Ed25519, Tier 2 AES-256-GCM DEK/KEK
--      + HMAC-SHA256 Blind Indexes, Tier 3 Unencrypted Partitioned Metrics, Tier 4 Metadata)
--   6. Least-Privilege ngwesaryin_app Role + FORCE ROW LEVEL SECURITY
--   7. Tamper-Evident Hash-Chained Audit Log + Daily Ed25519 Merkle Batches
--   8. Hot/Cold Encrypted Snapshot Archival & 90-day Pending-Deletion Purge via pg_cron
-- ============================================================================

BEGIN;

-- ----------------------------------------------------------------------------
-- 0. Schemas & Least-Privilege Application Role
-- ----------------------------------------------------------------------------
CREATE SCHEMA IF NOT EXISTS security;
CREATE SCHEMA IF NOT EXISTS archive;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'ngwesaryin_app') THEN
    CREATE ROLE ngwesaryin_app NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT;
  END IF;
END $$;

REVOKE ALL ON SCHEMA security FROM PUBLIC, anon, authenticated;
REVOKE ALL ON SCHEMA archive FROM PUBLIC, anon, authenticated;
GRANT USAGE ON SCHEMA public TO ngwesaryin_app;
GRANT USAGE ON SCHEMA security TO ngwesaryin_app;
GRANT USAGE ON SCHEMA archive TO ngwesaryin_app;

-- Lock down future tables created in public from PostgREST anon/authenticated by default
ALTER DEFAULT PRIVILEGES IN SCHEMA public REVOKE ALL ON TABLES FROM anon, authenticated;

-- ----------------------------------------------------------------------------
-- 1. Core Identity, Accounts, Envelope Keys & Ephemeral Auth Backup Tables
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.accounts (
  id TEXT PRIMARY KEY,
  account_uuid UUID NOT NULL UNIQUE DEFAULT gen_random_uuid(),
  -- Tier 2: Envelope-encrypted PII + Blind Index for O(1) lookup
  email_enc BYTEA,
  email_iv_tag BYTEA,
  email_blind_idx TEXT UNIQUE,
  display_name_enc BYTEA,
  display_name_iv_tag BYTEA,
  photo_url_enc BYTEA,
  photo_url_iv_tag BYTEA,
  -- Tier 1: OWASP Argon2id password & PIN hashes (never plaintext or PBKDF2)
  password_hash TEXT,
  pin_hash TEXT,
  pin_enabled BOOLEAN NOT NULL DEFAULT false,
  pin_require_on_start BOOLEAN NOT NULL DEFAULT true,
  email_verified BOOLEAN NOT NULL DEFAULT false,
  -- Tier 4: Plan, Preferences & Entitlements
  plan TEXT NOT NULL DEFAULT 'free' CHECK (plan IN ('free', 'premium')),
  premium_activated_at TIMESTAMPTZ,
  premium_months INTEGER CHECK (premium_months IS NULL OR premium_months >= 0),
  premium_expires_at TIMESTAMPTZ,
  premium_code_used TEXT,
  trial_claimed BOOLEAN NOT NULL DEFAULT false,
  trial_claimed_at TIMESTAMPTZ,
  daily_spending_limit NUMERIC(19, 4) NOT NULL DEFAULT 20000 CHECK (daily_spending_limit >= 0),
  monthly_savings_target NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (monthly_savings_target >= 0),
  preferred_lang TEXT NOT NULL DEFAULT 'my' CHECK (preferred_lang IN ('my', 'en', 'th', 'zh')),
  is_admin BOOLEAN NOT NULL DEFAULT false,
  -- Soft-delete & 90-day Retention Lifecycle
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_deletion', 'archived', 'purged')),
  deletion_requested_at TIMESTAMPTZ,
  deletion_scheduled_for TIMESTAMPTZ,
  retention_until TIMESTAMPTZ,
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE INDEX IF NOT EXISTS idx_accounts_status_deletion
  ON public.accounts (status, deletion_scheduled_for)
  WHERE status = 'pending_deletion';

CREATE TABLE IF NOT EXISTS public.user_identities (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  provider TEXT NOT NULL CHECK (provider IN ('google.com', 'password', 'passkey', 'firebase_migrated', 'supabase')),
  provider_subject TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (provider, provider_subject)
);
CREATE INDEX IF NOT EXISTS idx_user_identities_account_id ON public.user_identities(account_id);

CREATE TABLE IF NOT EXISTS public.admins (
  account_id TEXT PRIMARY KEY REFERENCES public.accounts(id) ON DELETE RESTRICT,
  email_blind_idx TEXT NOT NULL UNIQUE,
  role TEXT NOT NULL DEFAULT 'admin' CHECK (role IN ('admin', 'superadmin')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Envelope Encryption: Per-account/workspace DEK wrapped with KMS/Vault KEK
CREATE TABLE IF NOT EXISTS security.user_keys (
  owner_id TEXT PRIMARY KEY,
  key_version INTEGER NOT NULL DEFAULT 1,
  wrapped_dek BYTEA NOT NULL,
  dek_iv_tag BYTEA NOT NULL,
  rotated_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- Refresh Token Families (mirrors Redis active sessions & enables instant cross-node revocation)
CREATE TABLE IF NOT EXISTS security.refresh_token_families (
  family_id UUID PRIMARY KEY,
  account_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  current_jti UUID NOT NULL,
  user_agent_hash TEXT,
  revoked_at TIMESTAMPTZ,
  revoked_reason TEXT,
  expires_at TIMESTAMPTZ NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_refresh_families_account ON security.refresh_token_families(account_id) WHERE revoked_at IS NULL;

-- ----------------------------------------------------------------------------
-- 2. Wallets, Shared Workspaces & RBAC
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.wallets (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  shared_workspace_id TEXT,
  name TEXT NOT NULL,
  name_en TEXT,
  name_th TEXT,
  name_zh TEXT,
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  exchange_rate NUMERIC(19, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  initial_balance NUMERIC(19, 4) NOT NULL DEFAULT 0,
  cached_balance NUMERIC(19, 4) NOT NULL DEFAULT 0,
  include_in_totals BOOLEAN NOT NULL DEFAULT true,
  is_default BOOLEAN NOT NULL DEFAULT false,
  is_shared BOOLEAN NOT NULL DEFAULT false,
  color TEXT,
  icon TEXT,
  hidden_category_ids TEXT[] NOT NULL DEFAULT '{}',
  deleted_member_uids TEXT[] NOT NULL DEFAULT '{}',
  -- Tier 2: Optional bank/account number encrypted via owner's DEK
  account_number_enc BYTEA,
  account_number_iv_tag BYTEA,
  -- Lifecycle & Optimistic Locking
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_deletion', 'archived', 'deleted')),
  deleted_at TIMESTAMPTZ,
  retention_until TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_wallets_owner_active ON public.wallets(owner_id, status);
CREATE INDEX IF NOT EXISTS idx_wallets_shared_ws ON public.wallets(shared_workspace_id) WHERE shared_workspace_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.shared_workspaces (
  id TEXT PRIMARY KEY,
  wallet_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  owner_name TEXT,
  owner_email_enc BYTEA,
  owner_email_iv_tag BYTEA,
  owner_email_blind_idx TEXT,
  name TEXT NOT NULL,
  name_en TEXT,
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  exchange_rate NUMERIC(19, 6) NOT NULL DEFAULT 1 CHECK (exchange_rate > 0),
  color TEXT,
  icon TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'pending_deletion', 'archived', 'deleted')),
  deleted_at TIMESTAMPTZ,
  retention_until TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, wallet_id) REFERENCES public.wallets(owner_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_shared_ws_owner ON public.shared_workspaces(owner_id);
CREATE INDEX IF NOT EXISTS idx_shared_ws_wallet ON public.shared_workspaces(wallet_id);

CREATE TABLE IF NOT EXISTS public.shared_workspace_members (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  shared_workspace_id TEXT NOT NULL REFERENCES public.shared_workspaces(id) ON DELETE CASCADE,
  member_account_id TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  member_email_blind_idx TEXT NOT NULL,
  member_email_enc BYTEA,
  member_email_iv_tag BYTEA,
  role TEXT NOT NULL DEFAULT 'member' CHECK (role IN ('owner', 'editor', 'viewer', 'member')),
  permissions JSONB NOT NULL DEFAULT '{"canView":true,"canAddIncome":true,"canEditIncome":false,"canDeleteIncome":false,"canAddExpense":true,"canEditExpense":false,"canDeleteExpense":false}'::jsonb,
  include_in_member_totals BOOLEAN NOT NULL DEFAULT true,
  joined_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  UNIQUE (shared_workspace_id, member_email_blind_idx)
);
CREATE INDEX IF NOT EXISTS idx_shared_members_account ON public.shared_workspace_members(member_account_id);
CREATE INDEX IF NOT EXISTS idx_shared_members_blind ON public.shared_workspace_members(member_email_blind_idx);

-- ----------------------------------------------------------------------------
-- 3. Categories & Budgets
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.categories (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  type TEXT NOT NULL CHECK (type IN ('income', 'expense')),
  name TEXT NOT NULL,
  name_en TEXT,
  name_th TEXT,
  name_zh TEXT,
  icon TEXT NOT NULL,
  color TEXT NOT NULL,
  sub_categories JSONB NOT NULL DEFAULT '[]'::jsonb,
  is_custom BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);

CREATE TABLE IF NOT EXISTS public.budgets (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  category_id TEXT NOT NULL,
  category_ids TEXT[] NOT NULL DEFAULT '{}',
  calc_type TEXT NOT NULL CHECK (calc_type IN ('fixed', 'percentage')),
  value NUMERIC(19, 4) NOT NULL CHECK (value >= 0),
  wallet_id TEXT NOT NULL DEFAULT 'all',
  period TEXT NOT NULL DEFAULT 'monthly' CHECK (period IN ('monthly', 'weekly', 'yearly')),
  carry_over BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);

-- ----------------------------------------------------------------------------
-- 4. Double-Entry Ledger Core (Partitioned by entry_date, Immutable & Balanced)
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.journal_entries (
  id TEXT NOT NULL,
  entry_date DATE NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  shared_workspace_id TEXT,
  entry_type TEXT NOT NULL CHECK (
    entry_type IN ('income', 'expense', 'transfer', 'reconcile', 'reversing', 'adjusting', 'debt_repayment', 'savings_transfer')
  ),
  legacy_type TEXT NOT NULL CHECK (legacy_type IN ('income', 'expense')),
  category_id TEXT NOT NULL,
  sub_category_id TEXT,
  wallet_id TEXT NOT NULL,
  transfer_pair_id TEXT,
  transfer_direction TEXT CHECK (transfer_direction IS NULL OR transfer_direction IN ('out', 'in')),
  -- Tier 3: Unencrypted financial metrics & currency for fast native SQL indexing
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  amount NUMERIC(19, 4) NOT NULL CHECK (amount >= 0),
  quantity NUMERIC(19, 4) CHECK (quantity IS NULL OR quantity >= 0),
  unit TEXT,
  unit_price NUMERIC(19, 4) CHECK (unit_price IS NULL OR unit_price >= 0),
  splits JSONB NOT NULL DEFAULT '[]'::jsonb,
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  -- Tier 2: Encrypted notes & receipts + blind index
  note_enc BYTEA,
  note_iv_tag BYTEA,
  note_blind_idx TEXT,
  receipt_url_enc BYTEA,
  receipt_url_iv_tag BYTEA,
  -- Domain linkages
  debt_id TEXT,
  debt_repayment_id TEXT,
  savings_pot_id TEXT,
  vehicle_id TEXT,
  fuel_log_id TEXT,
  maintenance_id TEXT,
  tire_log_id TEXT,
  is_transfer BOOLEAN NOT NULL DEFAULT false,
  is_reconcile BOOLEAN NOT NULL DEFAULT false,
  reconcile_delta NUMERIC(19, 4),
  -- Reversing / Adjusting chain
  reverses_entry_id TEXT,
  reverses_entry_date DATE,
  supersedes_entry_id TEXT,
  -- Idempotency & Concurrency
  idempotency_key UUID NOT NULL,
  version INTEGER NOT NULL DEFAULT 1,
  created_by TEXT NOT NULL,
  last_edited_by TEXT,
  entry_timestamp_ms BIGINT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id, entry_date),
  UNIQUE (owner_id, idempotency_key, entry_date)
) PARTITION BY RANGE (entry_date);

CREATE INDEX IF NOT EXISTS idx_journal_entries_owner_date ON public.journal_entries(owner_id, entry_date DESC, entry_timestamp_ms DESC);
CREATE INDEX IF NOT EXISTS idx_journal_entries_wallet_date ON public.journal_entries(owner_id, wallet_id, entry_date DESC);
CREATE INDEX IF NOT EXISTS idx_journal_entries_shared_ws ON public.journal_entries(shared_workspace_id, entry_date DESC) WHERE shared_workspace_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_journal_entries_note_blind ON public.journal_entries(owner_id, note_blind_idx) WHERE note_blind_idx IS NOT NULL;

CREATE TABLE IF NOT EXISTS public.ledger_lines (
  id UUID NOT NULL DEFAULT gen_random_uuid(),
  journal_entry_id TEXT NOT NULL,
  entry_date DATE NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  line_no SMALLINT NOT NULL CHECK (line_no >= 1),
  account_code TEXT NOT NULL,
  wallet_id TEXT,
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  debit NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (debit >= 0),
  credit NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (credit >= 0),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  CHECK ((debit > 0 AND credit = 0) OR (credit > 0 AND debit = 0) OR (debit = 0 AND credit = 0)),
  PRIMARY KEY (owner_id, id, entry_date),
  FOREIGN KEY (owner_id, journal_entry_id, entry_date) REFERENCES public.journal_entries(owner_id, id, entry_date)
) PARTITION BY RANGE (entry_date);

CREATE INDEX IF NOT EXISTS idx_ledger_lines_entry ON public.ledger_lines(owner_id, journal_entry_id, entry_date);
CREATE INDEX IF NOT EXISTS idx_ledger_lines_wallet ON public.ledger_lines(owner_id, wallet_id, entry_date) WHERE wallet_id IS NOT NULL;
CREATE INDEX IF NOT EXISTS idx_ledger_lines_owner_acct ON public.ledger_lines(owner_id, account_code, entry_date);

-- Append-Only Void / Supersede Index (never modifies journal_entries rows!)
CREATE TABLE IF NOT EXISTS public.journal_entry_voids (
  void_id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  target_entry_id TEXT NOT NULL,
  target_entry_date DATE NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  reason TEXT NOT NULL CHECK (reason IN ('void', 'edit_superseded', 'account_reset', 'reconcile_void')),
  reversing_entry_id TEXT NOT NULL,
  reversing_entry_date DATE NOT NULL,
  replacement_entry_id TEXT,
  replacement_entry_date DATE,
  voided_by TEXT NOT NULL,
  voided_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  FOREIGN KEY (owner_id, target_entry_id, target_entry_date) REFERENCES public.journal_entries(owner_id, id, entry_date),
  UNIQUE (owner_id, target_entry_id, target_entry_date)
);

-- Cross-partition global idempotency table
CREATE TABLE IF NOT EXISTS public.idempotency_keys (
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  idempotency_key UUID NOT NULL,
  endpoint TEXT NOT NULL,
  request_hash TEXT NOT NULL,
  response_status INTEGER,
  response_body JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, idempotency_key)
);

-- Trigger functions for Append-Only Immutability, Double-Entry Balance Check & Wallet Cached Balance
CREATE OR REPLACE FUNCTION public.prevent_immutable_mutation()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'IMMUTABLE_RECORD: % rows in %.% cannot be updated or deleted; post a reversing or adjusting entry instead.',
    TG_OP, TG_TABLE_SCHEMA, TG_TABLE_NAME
    USING ERRCODE = 'check_violation';
END;
$$;

CREATE OR REPLACE FUNCTION public.verify_journal_entry_balanced()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
DECLARE
  v_debit NUMERIC(19, 4);
  v_credit NUMERIC(19, 4);
  v_lines INTEGER;
BEGIN
  SELECT COALESCE(SUM(debit), 0), COALESCE(SUM(credit), 0), COUNT(*)
    INTO v_debit, v_credit, v_lines
    FROM public.ledger_lines
   WHERE owner_id = NEW.owner_id
     AND journal_entry_id = NEW.journal_entry_id
     AND entry_date = NEW.entry_date;

  IF v_lines < 2 THEN
    RAISE EXCEPTION 'DOUBLE_ENTRY_VIOLATION: journal_entry % requires at least 2 ledger_lines, got %',
      NEW.journal_entry_id, v_lines
      USING ERRCODE = 'check_violation';
  END IF;

  IF v_debit <> v_credit THEN
    RAISE EXCEPTION 'DOUBLE_ENTRY_IMBALANCE: journal_entry % debit (%) <> credit (%)',
      NEW.journal_entry_id, v_debit, v_credit
      USING ERRCODE = 'check_violation';
  END IF;

  RETURN NULL;
END;
$$;

CREATE OR REPLACE FUNCTION public.sync_wallet_balance_on_ledger_insert()
RETURNS TRIGGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.wallet_id IS NOT NULL THEN
    UPDATE public.wallets
       SET cached_balance = cached_balance + (NEW.debit - NEW.credit),
           updated_at = now()
     WHERE owner_id = NEW.owner_id
       AND id = NEW.wallet_id;
  END IF;
  RETURN NEW;
END;
$$;

CREATE OR REPLACE FUNCTION public.adjust_wallet_cached_on_initial_change()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF NEW.initial_balance IS DISTINCT FROM OLD.initial_balance THEN
    NEW.cached_balance := OLD.cached_balance + (NEW.initial_balance - OLD.initial_balance);
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_wallet_initial_balance ON public.wallets;
CREATE TRIGGER trg_wallet_initial_balance
  BEFORE UPDATE OF initial_balance ON public.wallets
  FOR EACH ROW
  EXECUTE FUNCTION public.adjust_wallet_cached_on_initial_change();

-- Helper predicates for RLS policies (needed before partition creation)
CREATE OR REPLACE FUNCTION security.rls_bypass()
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT COALESCE(current_setting('app.service_bypass', true), '') = 'true'
      OR COALESCE(current_setting('app.is_admin', true), '') = 'true';
$$;

CREATE OR REPLACE FUNCTION security.rls_uid()
RETURNS TEXT
LANGUAGE sql
STABLE
AS $$
  SELECT NULLIF(current_setting('app.current_user_id', true), '');
$$;

CREATE OR REPLACE FUNCTION security.is_shared_member(p_shared_ws_id TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
AS $$
  SELECT p_shared_ws_id IS NOT NULL
     AND security.rls_uid() IS NOT NULL
     AND EXISTS (
       SELECT 1
         FROM public.shared_workspace_members swm
        WHERE swm.shared_workspace_id = p_shared_ws_id
          AND swm.member_account_id = security.rls_uid()
     );
$$;

-- Partition factory + immutability + constraint trigger attacher
CREATE OR REPLACE FUNCTION public.ensure_ledger_partition(p_month DATE)
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  v_start DATE := date_trunc('month', p_month)::date;
  v_end DATE := (date_trunc('month', p_month) + interval '1 month')::date;
  v_suffix TEXT := to_char(v_start, 'YYYY_MM');
  v_je_part TEXT := 'journal_entries_' || v_suffix;
  v_ll_part TEXT := 'ledger_lines_' || v_suffix;
BEGIN
  IF to_regclass('public.' || v_je_part) IS NULL THEN
    EXECUTE format(
      'CREATE TABLE public.%I PARTITION OF public.journal_entries FOR VALUES FROM (%L) TO (%L)',
      v_je_part, v_start, v_end
    );
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_je_part);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_je_part);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO ngwesaryin_app', v_je_part);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', v_je_part);
    EXECUTE format(
      'CREATE POLICY p_part_isolation ON public.%I FOR ALL TO ngwesaryin_app USING (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id)) WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id))',
      v_je_part
    );
    EXECUTE format(
      'CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation()',
      v_je_part
    );
  END IF;

  IF to_regclass('public.' || v_ll_part) IS NULL THEN
    EXECUTE format(
      'CREATE TABLE public.%I PARTITION OF public.ledger_lines FOR VALUES FROM (%L) TO (%L)',
      v_ll_part, v_start, v_end
    );
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', v_ll_part);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', v_ll_part);
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO ngwesaryin_app', v_ll_part);
    EXECUTE format('REVOKE ALL ON public.%I FROM anon, authenticated', v_ll_part);
    EXECUTE format(
      'CREATE POLICY p_part_isolation ON public.%I FOR ALL TO ngwesaryin_app USING (security.rls_bypass() OR owner_id = security.rls_uid() OR EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.owner_id = %I.owner_id AND je.id = %I.journal_entry_id AND je.entry_date = %I.entry_date AND security.is_shared_member(je.shared_workspace_id))) WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.owner_id = %I.owner_id AND je.id = %I.journal_entry_id AND je.entry_date = %I.entry_date AND security.is_shared_member(je.shared_workspace_id)))',
      v_ll_part, v_ll_part, v_ll_part, v_ll_part, v_ll_part, v_ll_part, v_ll_part
    );
    EXECUTE format(
      'CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.%I FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation()',
      v_ll_part
    );
    EXECUTE format(
      'CREATE CONSTRAINT TRIGGER trg_balance_check AFTER INSERT ON public.%I DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_journal_entry_balanced()',
      v_ll_part
    );
    EXECUTE format(
      'CREATE TRIGGER trg_sync_wallet_balance AFTER INSERT ON public.%I FOR EACH ROW EXECUTE FUNCTION public.sync_wallet_balance_on_ledger_insert()',
      v_ll_part
    );
  END IF;
END;
$$;

-- Create historical yearly/catch-all partitions + monthly 2026-01..2027-12 + DEFAULT
DO $$
DECLARE
  y INTEGER;
  m INTEGER;
  d DATE;
BEGIN
  -- Historic coarse partitions 2022..2025
  FOR y IN 2022..2025 LOOP
    IF to_regclass('public.journal_entries_' || y) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE public.journal_entries_%s PARTITION OF public.journal_entries FOR VALUES FROM (%L) TO (%L)',
        y, make_date(y, 1, 1), make_date(y + 1, 1, 1)
      );
      EXECUTE format('GRANT SELECT, INSERT ON public.journal_entries_%s TO ngwesaryin_app', y);
      EXECUTE format('REVOKE ALL ON public.journal_entries_%s FROM anon, authenticated', y);
      EXECUTE format('CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.journal_entries_%s FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation()', y);
    END IF;
    IF to_regclass('public.ledger_lines_' || y) IS NULL THEN
      EXECUTE format(
        'CREATE TABLE public.ledger_lines_%s PARTITION OF public.ledger_lines FOR VALUES FROM (%L) TO (%L)',
        y, make_date(y, 1, 1), make_date(y + 1, 1, 1)
      );
      EXECUTE format('GRANT SELECT, INSERT ON public.ledger_lines_%s TO ngwesaryin_app', y);
      EXECUTE format('REVOKE ALL ON public.ledger_lines_%s FROM anon, authenticated', y);
      EXECUTE format('CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.ledger_lines_%s FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation()', y);
      EXECUTE format('CREATE CONSTRAINT TRIGGER trg_balance_check AFTER INSERT ON public.ledger_lines_%s DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_journal_entry_balanced()', y);
      EXECUTE format('CREATE TRIGGER trg_sync_wallet_balance AFTER INSERT ON public.ledger_lines_%s FOR EACH ROW EXECUTE FUNCTION public.sync_wallet_balance_on_ledger_insert()', y);
    END IF;
  END LOOP;

  -- Monthly partitions 2026-01 through 2027-12
  FOR y IN 2026..2027 LOOP
    FOR m IN 1..12 LOOP
      d := make_date(y, m, 1);
      PERFORM public.ensure_ledger_partition(d);
    END LOOP;
  END LOOP;

  -- Default fallback partition so out-of-range dates never fail
  IF to_regclass('public.journal_entries_default') IS NULL THEN
    CREATE TABLE public.journal_entries_default PARTITION OF public.journal_entries DEFAULT;
    GRANT SELECT, INSERT ON public.journal_entries_default TO ngwesaryin_app;
    REVOKE ALL ON public.journal_entries_default FROM anon, authenticated;
    CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.journal_entries_default FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();
  END IF;
  IF to_regclass('public.ledger_lines_default') IS NULL THEN
    CREATE TABLE public.ledger_lines_default PARTITION OF public.ledger_lines DEFAULT;
    GRANT SELECT, INSERT ON public.ledger_lines_default TO ngwesaryin_app;
    REVOKE ALL ON public.ledger_lines_default FROM anon, authenticated;
    CREATE TRIGGER trg_immutable BEFORE UPDATE OR DELETE ON public.ledger_lines_default FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();
    CREATE CONSTRAINT TRIGGER trg_balance_check AFTER INSERT ON public.ledger_lines_default DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION public.verify_journal_entry_balanced();
    CREATE TRIGGER trg_sync_wallet_balance AFTER INSERT ON public.ledger_lines_default FOR EACH ROW EXECUTE FUNCTION public.sync_wallet_balance_on_ledger_insert();
  END IF;
END $$;

DROP TRIGGER IF EXISTS trg_immutable_voids ON public.journal_entry_voids;
CREATE TRIGGER trg_immutable_voids
  BEFORE UPDATE OR DELETE ON public.journal_entry_voids
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();

-- Active (non-voided, non-reversing) transactions view + double-entry trial balance view
CREATE OR REPLACE VIEW public.v_active_journal_entries
WITH (security_invoker = true) AS
SELECT je.*
  FROM public.journal_entries je
 WHERE je.entry_type <> 'reversing'
   AND NOT EXISTS (
     SELECT 1
       FROM public.journal_entry_voids v
      WHERE v.owner_id = je.owner_id
        AND v.target_entry_id = je.id
        AND v.target_entry_date = je.entry_date
   );

CREATE OR REPLACE VIEW public.v_trial_balance_by_wallet
WITH (security_invoker = true) AS
SELECT w.id AS wallet_id,
       w.owner_id,
       w.currency_code,
       w.initial_balance,
       w.cached_balance,
       w.initial_balance + COALESCE(SUM(ll.debit - ll.credit), 0) AS ledger_computed_balance,
       COALESCE(SUM(ll.debit), 0) AS total_debits,
       COALESCE(SUM(ll.credit), 0) AS total_credits
  FROM public.wallets w
  LEFT JOIN public.ledger_lines ll ON ll.owner_id = w.owner_id AND ll.wallet_id = w.id
 GROUP BY w.id, w.owner_id, w.currency_code, w.initial_balance, w.cached_balance;

-- ----------------------------------------------------------------------------
-- 5. Debts, Debt Repayments & Savings Pots
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.debts (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  shared_workspace_id TEXT,
  type TEXT NOT NULL CHECK (type IN ('borrowed', 'lent')),
  person_name_enc BYTEA,
  person_name_iv_tag BYTEA,
  person_blind_idx TEXT,
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  total_amount NUMERIC(19, 4) NOT NULL CHECK (total_amount >= 0),
  paid_amount NUMERIC(19, 4) NOT NULL DEFAULT 0 CHECK (paid_amount >= 0),
  start_date DATE NOT NULL,
  due_date DATE,
  note_enc BYTEA,
  note_iv_tag BYTEA,
  wallet_id TEXT,
  ledger_entry_id TEXT,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'settled', 'deleted')),
  deleted_at TIMESTAMPTZ,
  retention_until TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_debts_owner_status ON public.debts(owner_id, status);

CREATE TABLE IF NOT EXISTS public.debt_repayments (
  id TEXT NOT NULL,
  debt_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  repayment_date DATE NOT NULL,
  wallet_id TEXT,
  transaction_id TEXT,
  note_enc BYTEA,
  note_iv_tag BYTEA,
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, debt_id) REFERENCES public.debts(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_debt_repayments_debt ON public.debt_repayments(owner_id, debt_id);

CREATE TABLE IF NOT EXISTS public.savings_pots (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  target_amount NUMERIC(19, 4) NOT NULL CHECK (target_amount > 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK' CHECK (currency_code ~ '^[A-Z]{3}$'),
  is_locked BOOLEAN NOT NULL DEFAULT false,
  lock_until DATE,
  archived BOOLEAN NOT NULL DEFAULT false,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'archived', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_savings_pots_owner ON public.savings_pots(owner_id, status);

CREATE TABLE IF NOT EXISTS public.savings_contributions (
  id TEXT NOT NULL,
  pot_id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  amount NUMERIC(19, 4) NOT NULL CHECK (amount > 0),
  direction TEXT NOT NULL CHECK (direction IN ('in', 'out')),
  contrib_date DATE NOT NULL,
  note_enc BYTEA,
  note_iv_tag BYTEA,
  wallet_id TEXT,
  transaction_id TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, pot_id) REFERENCES public.savings_pots(owner_id, id) ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS idx_savings_contrib_pot ON public.savings_contributions(owner_id, pot_id, contrib_date);
DROP TRIGGER IF EXISTS trg_immutable_savings_contrib ON public.savings_contributions;
CREATE TRIGGER trg_immutable_savings_contrib
  BEFORE UPDATE OR DELETE ON public.savings_contributions
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();

-- ----------------------------------------------------------------------------
-- 6. Shops, Directory & Vehicles Telemetry
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.shops (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  name_en TEXT,
  name_th TEXT,
  name_zh TEXT,
  phone_enc BYTEA,
  phone_iv_tag BYTEA,
  phones_enc BYTEA,
  phones_iv_tag BYTEA,
  address_enc BYTEA,
  address_iv_tag BYTEA,
  addresses_enc BYTEA,
  addresses_iv_tag BYTEA,
  kpay_enc BYTEA,
  kpay_iv_tag BYTEA,
  general_notes_enc BYTEA,
  general_notes_iv_tag BYTEA,
  state_region TEXT,
  township TEXT,
  city TEXT,
  ward TEXT,
  note TEXT,
  shop_category TEXT,
  custom_category TEXT,
  sub_category TEXT,
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_shops_owner ON public.shops(owner_id, status);

CREATE TABLE IF NOT EXISTS public.public_shops (
  id TEXT PRIMARY KEY,
  name TEXT NOT NULL,
  phone TEXT,
  phones TEXT[] NOT NULL DEFAULT '{}',
  city TEXT NOT NULL DEFAULT '',
  state_region TEXT,
  township TEXT,
  ward TEXT,
  address TEXT,
  addresses TEXT[] NOT NULL DEFAULT '{}',
  note TEXT,
  shop_category TEXT,
  custom_category TEXT,
  sub_category TEXT,
  added_by TEXT,
  added_by_uid TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  kpay_number TEXT,
  general_notes TEXT,
  latitude NUMERIC(10, 7),
  longitude NUMERIC(10, 7),
  items JSONB NOT NULL DEFAULT '[]'::jsonb,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.public_units (
  id TEXT PRIMARY KEY,
  value TEXT NOT NULL UNIQUE,
  added_by TEXT,
  added_by_uid TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.shop_reports (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  reporter_uid TEXT,
  reason TEXT NOT NULL,
  details TEXT,
  status TEXT NOT NULL DEFAULT 'open' CHECK (status IN ('open', 'resolved', 'dismissed')),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.shop_price_alerts (
  id TEXT PRIMARY KEY,
  shop_id TEXT NOT NULL,
  item_name TEXT NOT NULL,
  reported_price NUMERIC(19, 4) NOT NULL,
  reporter_uid TEXT,
  status TEXT NOT NULL DEFAULT 'open',
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.vehicles (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  name TEXT NOT NULL,
  plate_number TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('car', 'motorcycle', 'truck', 'van', 'other')),
  fuel_type TEXT NOT NULL,
  current_odometer NUMERIC(14, 2) NOT NULL DEFAULT 0,
  odometer_unit TEXT NOT NULL DEFAULT 'km' CHECK (odometer_unit IN ('km', 'mi')),
  initial_odometer NUMERIC(14, 2),
  tank_capacity NUMERIC(10, 2),
  recommended_psi_front NUMERIC(6, 2),
  recommended_psi_rear NUMERIC(6, 2),
  wallet_id TEXT,
  color TEXT,
  notes_enc BYTEA,
  notes_iv_tag BYTEA,
  insurance_company TEXT,
  insurance_policy_enc BYTEA,
  insurance_policy_iv_tag BYTEA,
  insurance_expiry_date DATE,
  is_active BOOLEAN NOT NULL DEFAULT true,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id)
);
CREATE INDEX IF NOT EXISTS idx_vehicles_owner ON public.vehicles(owner_id, status);

CREATE TABLE IF NOT EXISTS public.fuel_logs (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  vehicle_id TEXT NOT NULL,
  vehicle_name TEXT,
  log_date DATE NOT NULL,
  odometer NUMERIC(14, 2) NOT NULL,
  liters NUMERIC(12, 4) NOT NULL,
  price_per_liter NUMERIC(19, 4) NOT NULL,
  total_cost NUMERIC(19, 4) NOT NULL CHECK (total_cost >= 0),
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK',
  is_full_tank BOOLEAN NOT NULL DEFAULT true,
  fuel_type TEXT NOT NULL,
  gas_station TEXT,
  sync_to_expense BOOLEAN NOT NULL DEFAULT false,
  transaction_id TEXT,
  wallet_id TEXT,
  note TEXT,
  distance_since_last NUMERIC(14, 2),
  fuel_efficiency NUMERIC(12, 4),
  cost_per_distance NUMERIC(19, 4),
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, vehicle_id) REFERENCES public.vehicles(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_fuel_logs_owner_date ON public.fuel_logs(owner_id, log_date DESC);

CREATE TABLE IF NOT EXISTS public.vehicle_maintenance (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  vehicle_id TEXT NOT NULL,
  vehicle_name TEXT,
  log_date DATE NOT NULL,
  odometer NUMERIC(14, 2) NOT NULL,
  service_type TEXT NOT NULL,
  title TEXT NOT NULL,
  cost NUMERIC(19, 4) NOT NULL CHECK (cost >= 0),
  labor_cost NUMERIC(19, 4),
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK',
  spare_part_brand TEXT,
  workshop_name TEXT,
  expected_lifespan_km NUMERIC(14, 2),
  expected_lifespan_days INTEGER,
  last_replaced_date DATE,
  last_replaced_odometer NUMERIC(14, 2),
  sync_to_expense BOOLEAN NOT NULL DEFAULT false,
  transaction_id TEXT,
  wallet_id TEXT,
  note TEXT,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, vehicle_id) REFERENCES public.vehicles(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_veh_maint_owner_date ON public.vehicle_maintenance(owner_id, log_date DESC);

CREATE TABLE IF NOT EXISTS public.tire_pressure_logs (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE RESTRICT,
  vehicle_id TEXT NOT NULL,
  vehicle_name TEXT,
  log_date DATE NOT NULL,
  odometer NUMERIC(14, 2),
  front_left_psi NUMERIC(6, 2),
  front_right_psi NUMERIC(6, 2),
  rear_left_psi NUMERIC(6, 2),
  rear_right_psi NUMERIC(6, 2),
  front_psi NUMERIC(6, 2),
  rear_psi NUMERIC(6, 2),
  tire_condition TEXT,
  service_place TEXT,
  cost NUMERIC(19, 4),
  currency_code CHAR(3) NOT NULL DEFAULT 'MMK',
  sync_to_expense BOOLEAN DEFAULT false,
  transaction_id TEXT,
  wallet_id TEXT,
  note TEXT,
  next_check_date DATE,
  status TEXT NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'deleted')),
  deleted_at TIMESTAMPTZ,
  version INTEGER NOT NULL DEFAULT 1,
  last_edited_by TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, id),
  FOREIGN KEY (owner_id, vehicle_id) REFERENCES public.vehicles(owner_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS idx_tire_logs_owner_date ON public.tire_pressure_logs(owner_id, log_date DESC);

-- ----------------------------------------------------------------------------
-- 7. Security Auth Factors, Web Push, Admin, Broadcasts, Feedbacks, Tombstones
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.passkey_credentials (
  cred_id_hash TEXT PRIMARY KEY,
  cred_id TEXT NOT NULL UNIQUE,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  public_key_base64 TEXT NOT NULL,
  counter BIGINT NOT NULL DEFAULT 0 CHECK (counter >= 0),
  rp_id TEXT NOT NULL,
  device_label TEXT NOT NULL DEFAULT 'Passkey Device',
  credential_device_type TEXT,
  credential_backed_up BOOLEAN DEFAULT false,
  transports TEXT[] NOT NULL DEFAULT '{}',
  last_used_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_passkeys_owner ON public.passkey_credentials(owner_id);

CREATE TABLE IF NOT EXISTS public.push_subscriptions (
  id TEXT PRIMARY KEY,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  endpoint TEXT NOT NULL UNIQUE,
  p256dh TEXT NOT NULL,
  auth TEXT NOT NULL,
  lang TEXT NOT NULL DEFAULT 'my',
  device_label TEXT,
  utc_offset_minutes INTEGER NOT NULL DEFAULT 390,
  daily_reminder_enabled BOOLEAN NOT NULL DEFAULT true,
  daily_reminder_hour SMALLINT NOT NULL DEFAULT 21,
  daily_reminder_minute SMALLINT NOT NULL DEFAULT 0,
  skip_if_logged_today BOOLEAN NOT NULL DEFAULT true,
  last_daily_push_date DATE,
  last_digest_push_date DATE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_push_owner ON public.push_subscriptions(owner_id);

CREATE TABLE IF NOT EXISTS public.activation_codes (
  code TEXT PRIMARY KEY,
  months INTEGER NOT NULL CHECK (months >= 1),
  is_used BOOLEAN NOT NULL DEFAULT false,
  used_by TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  used_email TEXT,
  used_at TIMESTAMPTZ,
  created_by TEXT NOT NULL,
  expires_at TIMESTAMPTZ,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.system_messages (
  id TEXT PRIMARY KEY,
  title TEXT NOT NULL,
  content TEXT NOT NULL,
  type TEXT NOT NULL CHECK (type IN ('announcement', 'notice', 'note')),
  is_marquee BOOLEAN NOT NULL DEFAULT false,
  is_active BOOLEAN NOT NULL DEFAULT true,
  author_email TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.system_settings (
  key TEXT PRIMARY KEY,
  value JSONB NOT NULL,
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.feedbacks (
  id TEXT PRIMARY KEY,
  owner_id TEXT REFERENCES public.accounts(id) ON DELETE SET NULL,
  user_name TEXT NOT NULL,
  user_email_enc BYTEA,
  user_email_iv_tag BYTEA,
  user_plan TEXT,
  rating SMALLINT NOT NULL CHECK (rating BETWEEN 1 AND 5),
  category TEXT NOT NULL CHECK (category IN ('general', 'feature_request', 'bug_report', 'app_review')),
  comment TEXT NOT NULL,
  admin_reply TEXT,
  admin_replied_at TIMESTAMPTZ,
  status TEXT NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'reviewed', 'resolved')),
  is_public BOOLEAN NOT NULL DEFAULT true,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.visitors (
  id TEXT PRIMARY KEY,
  is_guest BOOLEAN NOT NULL DEFAULT true,
  owner_id TEXT,
  user_name TEXT,
  country TEXT,
  country_code TEXT,
  city TEXT,
  device TEXT,
  browser TEXT,
  geo_inferred BOOLEAN NOT NULL DEFAULT true,
  visit_count INTEGER NOT NULL DEFAULT 1,
  first_seen_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  last_active_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.tombstones (
  id TEXT NOT NULL,
  owner_id TEXT NOT NULL REFERENCES public.accounts(id) ON DELETE CASCADE,
  entity_type TEXT NOT NULL,
  deleted_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  PRIMARY KEY (owner_id, entity_type, id)
);

-- ----------------------------------------------------------------------------
-- 8. Tamper-Evident Merkle Batches, Hash-Chained Audit Log & Cold Archive
-- ----------------------------------------------------------------------------
CREATE TABLE IF NOT EXISTS public.merkle_batches (
  id BIGSERIAL PRIMARY KEY,
  batch_date DATE NOT NULL,
  owner_scope TEXT NOT NULL DEFAULT 'global',
  entry_count INTEGER NOT NULL CHECK (entry_count >= 0),
  first_entry_created_at TIMESTAMPTZ,
  last_entry_created_at TIMESTAMPTZ,
  merkle_root TEXT NOT NULL,
  ed25519_signature TEXT NOT NULL,
  key_id TEXT NOT NULL,
  leaf_hashes JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
DROP TRIGGER IF EXISTS trg_immutable_merkle ON public.merkle_batches;
CREATE TRIGGER trg_immutable_merkle
  BEFORE UPDATE OR DELETE ON public.merkle_batches
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();

CREATE TABLE IF NOT EXISTS public.audit_logs (
  id BIGSERIAL PRIMARY KEY,
  actor_id TEXT,
  actor_email_blind_idx TEXT,
  action TEXT NOT NULL,
  target_id TEXT,
  detail_enc BYTEA,
  detail_iv_tag BYTEA,
  detail_summary TEXT,
  result TEXT NOT NULL CHECK (result IN ('success', 'failed', 'blocked')),
  ip_hash TEXT,
  prev_hash TEXT NOT NULL,
  entry_hash TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_audit_logs_created ON public.audit_logs(created_at DESC);
DROP TRIGGER IF EXISTS trg_immutable_audit ON public.audit_logs;
CREATE TRIGGER trg_immutable_audit
  BEFORE UPDATE OR DELETE ON public.audit_logs
  FOR EACH ROW EXECUTE FUNCTION public.prevent_immutable_mutation();

CREATE TABLE IF NOT EXISTS archive.cold_snapshots (
  id UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  account_id TEXT NOT NULL,
  snapshot_kind TEXT NOT NULL CHECK (snapshot_kind IN ('annual_cold_archive', 'pending_deletion_backup')),
  period_end DATE,
  encrypted_payload BYTEA NOT NULL,
  iv_tag BYTEA NOT NULL,
  sha256_checksum TEXT NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);

-- ----------------------------------------------------------------------------
-- 9. Grants & FORCE ROW LEVEL SECURITY (Zero Cross-Tenant Leaks & Least Privilege)
-- ----------------------------------------------------------------------------
-- App role permissions
GRANT SELECT, INSERT, UPDATE ON
  public.accounts,
  public.user_identities,
  public.admins,
  public.wallets,
  public.shared_workspaces,
  public.shared_workspace_members,
  public.categories,
  public.budgets,
  public.debts,
  public.debt_repayments,
  public.savings_pots,
  public.shops,
  public.public_shops,
  public.public_units,
  public.shop_reports,
  public.shop_price_alerts,
  public.vehicles,
  public.fuel_logs,
  public.vehicle_maintenance,
  public.tire_pressure_logs,
  public.passkey_credentials,
  public.push_subscriptions,
  public.activation_codes,
  public.system_messages,
  public.system_settings,
  public.feedbacks,
  public.visitors,
  public.tombstones,
  public.idempotency_keys
TO ngwesaryin_app;

-- Controlled hard deletes only for ephemeral tokens/revocations/sessions/members/tombstones
GRANT DELETE ON
  public.shared_workspace_members,
  public.passkey_credentials,
  public.push_subscriptions,
  public.tombstones,
  public.idempotency_keys,
  public.activation_codes,
  public.system_messages,
  public.visitors
TO ngwesaryin_app;

-- Append-Only Ledger & Audit tables: STRICT SELECT + INSERT ONLY (never UPDATE/DELETE/TRUNCATE)
GRANT SELECT, INSERT ON
  public.journal_entries,
  public.ledger_lines,
  public.journal_entry_voids,
  public.savings_contributions,
  public.merkle_batches,
  public.audit_logs
TO ngwesaryin_app;

GRANT SELECT ON public.v_active_journal_entries, public.v_trial_balance_by_wallet TO ngwesaryin_app;

GRANT USAGE, SELECT ON SEQUENCE public.merkle_batches_id_seq, public.audit_logs_id_seq TO ngwesaryin_app;

GRANT SELECT, INSERT, UPDATE, DELETE ON security.user_keys, security.refresh_token_families TO ngwesaryin_app;
GRANT SELECT, INSERT ON archive.cold_snapshots TO ngwesaryin_app;

-- Revoke PostgREST anon/authenticated access on every table (preserve untouched public.notes)
REVOKE ALL ON
  public.accounts, public.user_identities, public.admins,
  public.wallets, public.shared_workspaces, public.shared_workspace_members,
  public.categories, public.budgets,
  public.journal_entries, public.ledger_lines, public.journal_entry_voids, public.idempotency_keys,
  public.debts, public.debt_repayments, public.savings_pots, public.savings_contributions,
  public.shops, public.public_shops, public.public_units, public.shop_reports, public.shop_price_alerts,
  public.vehicles, public.fuel_logs, public.vehicle_maintenance, public.tire_pressure_logs,
  public.passkey_credentials, public.push_subscriptions, public.activation_codes,
  public.system_messages, public.system_settings, public.feedbacks, public.visitors, public.tombstones,
  public.merkle_batches, public.audit_logs,
  public.v_active_journal_entries, public.v_trial_balance_by_wallet
FROM anon, authenticated;

-- Enable & FORCE RLS across all tenant-scoped tables
DO $$
DECLARE
  t TEXT;
  owned_tables TEXT[] := ARRAY[
    'categories', 'budgets', 'debts', 'debt_repayments',
    'savings_pots', 'savings_contributions', 'shops',
    'vehicles', 'fuel_logs', 'vehicle_maintenance', 'tire_pressure_logs',
    'passkey_credentials', 'push_subscriptions', 'tombstones', 'idempotency_keys'
  ];
BEGIN
  FOREACH t IN ARRAY owned_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS p_tenant_isolation ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY p_tenant_isolation ON public.%I FOR ALL TO ngwesaryin_app USING (security.rls_bypass() OR owner_id = security.rls_uid()) WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid())',
      t
    );
  END LOOP;
END $$;

-- Accounts RLS
ALTER TABLE public.accounts ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.accounts FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_accounts_isolation ON public.accounts;
CREATE POLICY p_accounts_isolation ON public.accounts FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR id = security.rls_uid())
  WITH CHECK (security.rls_bypass() OR id = security.rls_uid());

-- Wallets & Shared Ledger RLS (owner OR shared workspace member)
ALTER TABLE public.wallets ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.wallets FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_wallets_isolation ON public.wallets;
CREATE POLICY p_wallets_isolation ON public.wallets FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id))
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid());

ALTER TABLE public.shared_workspaces ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_workspaces FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_shared_ws_isolation ON public.shared_workspaces;
CREATE POLICY p_shared_ws_isolation ON public.shared_workspaces FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(id))
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid());

ALTER TABLE public.shared_workspace_members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.shared_workspace_members FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_shared_members_isolation ON public.shared_workspace_members;
CREATE POLICY p_shared_members_isolation ON public.shared_workspace_members FOR ALL TO ngwesaryin_app
  USING (
    security.rls_bypass()
    OR member_account_id = security.rls_uid()
    OR EXISTS (
      SELECT 1 FROM public.shared_workspaces sw
       WHERE sw.id = shared_workspace_members.shared_workspace_id
         AND sw.owner_id = security.rls_uid()
    )
  )
  WITH CHECK (
    security.rls_bypass()
    OR EXISTS (
      SELECT 1 FROM public.shared_workspaces sw
       WHERE sw.id = shared_workspace_members.shared_workspace_id
         AND sw.owner_id = security.rls_uid()
    )
  );

-- Journal entries, Ledger lines & Voids RLS (owner OR shared workspace member)
ALTER TABLE public.journal_entries ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entries FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_journal_isolation ON public.journal_entries;
CREATE POLICY p_journal_isolation ON public.journal_entries FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id))
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id));

ALTER TABLE public.ledger_lines ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.ledger_lines FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_ledger_lines_isolation ON public.ledger_lines;
CREATE POLICY p_ledger_lines_isolation ON public.ledger_lines FOR ALL TO ngwesaryin_app
  USING (
    security.rls_bypass()
    OR owner_id = security.rls_uid()
    OR EXISTS (
      SELECT 1 FROM public.journal_entries je
       WHERE je.owner_id = ledger_lines.owner_id
         AND je.id = ledger_lines.journal_entry_id
         AND je.entry_date = ledger_lines.entry_date
         AND security.is_shared_member(je.shared_workspace_id)
    )
  )
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR wallet_id IS NOT NULL);

ALTER TABLE public.journal_entry_voids ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.journal_entry_voids FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_voids_isolation ON public.journal_entry_voids;
CREATE POLICY p_voids_isolation ON public.journal_entry_voids FOR ALL TO ngwesaryin_app
  USING (
    security.rls_bypass()
    OR owner_id = security.rls_uid()
    OR EXISTS (
      SELECT 1 FROM public.journal_entries je
       WHERE je.owner_id = journal_entry_voids.owner_id
         AND je.id = journal_entry_voids.target_entry_id
         AND je.entry_date = journal_entry_voids.target_entry_date
         AND security.is_shared_member(je.shared_workspace_id)
    )
  )
  WITH CHECK (
    security.rls_bypass()
    OR owner_id = security.rls_uid()
    OR EXISTS (
      SELECT 1 FROM public.journal_entries je
       WHERE je.owner_id = journal_entry_voids.owner_id
         AND je.id = journal_entry_voids.target_entry_id
         AND je.entry_date = journal_entry_voids.target_entry_date
         AND security.is_shared_member(je.shared_workspace_id)
    )
  );

-- Also apply partition policy directly to all child partitions created above
DO $$
DECLARE
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT c.relname
      FROM pg_inherits i
      JOIN pg_class c ON c.oid = i.inhrelid
      JOIN pg_class p ON p.oid = i.inhparent
      JOIN pg_namespace n ON n.oid = c.relnamespace
     WHERE n.nspname = 'public' AND p.relname IN ('journal_entries', 'ledger_lines')
  LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', rec.relname);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', rec.relname);
    IF rec.relname LIKE 'journal_entries_%' THEN
      EXECUTE format('DROP POLICY IF EXISTS p_part_isolation ON public.%I', rec.relname);
      EXECUTE format(
        'CREATE POLICY p_part_isolation ON public.%I FOR ALL TO ngwesaryin_app USING (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id)) WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR security.is_shared_member(shared_workspace_id))',
        rec.relname
      );
    ELSE
      EXECUTE format('DROP POLICY IF EXISTS p_part_isolation ON public.%I', rec.relname);
      EXECUTE format(
        'CREATE POLICY p_part_isolation ON public.%I FOR ALL TO ngwesaryin_app USING (security.rls_bypass() OR owner_id = security.rls_uid() OR EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.owner_id = %I.owner_id AND je.id = %I.journal_entry_id AND je.entry_date = %I.entry_date AND security.is_shared_member(je.shared_workspace_id))) WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid() OR EXISTS (SELECT 1 FROM public.journal_entries je WHERE je.owner_id = %I.owner_id AND je.id = %I.journal_entry_id AND je.entry_date = %I.entry_date AND security.is_shared_member(je.shared_workspace_id)))',
        rec.relname, rec.relname, rec.relname, rec.relname, rec.relname, rec.relname, rec.relname
      );
    END IF;
  END LOOP;
END $$;

-- ----------------------------------------------------------------------------
-- 10. Automated Lifecycle: Partition Rolling + Pending-Deletion Purge (pg_cron)
-- ----------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.ensure_future_ledger_partitions()
RETURNS VOID
LANGUAGE plpgsql
AS $$
DECLARE
  i INTEGER;
BEGIN
  FOR i IN 0..6 LOOP
    PERFORM public.ensure_ledger_partition((date_trunc('month', current_date) + (i || ' months')::interval)::date);
  END LOOP;
END;
$$;

CREATE OR REPLACE FUNCTION security.purge_expired_pending_deletions()
RETURNS INTEGER
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, security, archive
AS $$
DECLARE
  v_count INTEGER := 0;
  rec RECORD;
BEGIN
  FOR rec IN
    SELECT id, account_uuid, deletion_scheduled_for
      FROM public.accounts
     WHERE status = 'pending_deletion'
       AND deletion_scheduled_for IS NOT NULL
       AND deletion_scheduled_for <= now()
  LOOP
    -- Tombstone & anonymize PII while preserving anonymous aggregate/audit integrity
    UPDATE public.accounts
       SET email_enc = NULL,
           email_iv_tag = NULL,
           email_blind_idx = 'purged_' || id,
           display_name_enc = NULL,
           display_name_iv_tag = NULL,
           photo_url_enc = NULL,
           photo_url_iv_tag = NULL,
           password_hash = NULL,
           pin_hash = NULL,
           status = 'purged',
           deleted_at = COALESCE(deleted_at, now()),
           updated_at = now()
     WHERE id = rec.id;

    DELETE FROM public.passkey_credentials WHERE owner_id = rec.id;
    DELETE FROM public.push_subscriptions WHERE owner_id = rec.id;
    DELETE FROM security.refresh_token_families WHERE account_id = rec.id;

    v_count := v_count + 1;
  END LOOP;

  -- Clean expired idempotency keys > 30 days
  DELETE FROM public.idempotency_keys WHERE created_at < now() - interval '30 days';
  DELETE FROM security.refresh_token_families WHERE expires_at < now() - interval '7 days';

  RETURN v_count;
END;
$$;

-- Remaining public catalog/security tables RLS policies (Supabase Security Advisor zero-gap)
ALTER TABLE public.user_identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.user_identities FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_user_identities ON public.user_identities;
CREATE POLICY p_user_identities ON public.user_identities FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR account_id = security.rls_uid())
  WITH CHECK (security.rls_bypass() OR account_id = security.rls_uid());

ALTER TABLE public.admins ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.admins FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_admins ON public.admins;
CREATE POLICY p_admins ON public.admins FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR account_id = security.rls_uid())
  WITH CHECK (security.rls_bypass());

ALTER TABLE public.feedbacks ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.feedbacks FORCE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS p_feedbacks ON public.feedbacks;
CREATE POLICY p_feedbacks ON public.feedbacks FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR is_public = true OR owner_id = security.rls_uid())
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid());

DO $$
DECLARE
  t TEXT;
  admin_or_public_tables TEXT[] := ARRAY[
    'public_shops', 'public_units', 'shop_reports', 'shop_price_alerts',
    'activation_codes', 'system_messages', 'system_settings', 'visitors',
    'merkle_batches', 'audit_logs'
  ];
BEGIN
  FOREACH t IN ARRAY admin_or_public_tables LOOP
    EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE public.%I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('DROP POLICY IF EXISTS p_app_access ON public.%I', t);
    EXECUTE format(
      'CREATE POLICY p_app_access ON public.%I FOR ALL TO ngwesaryin_app USING (true) WITH CHECK (true)',
      t
    );
  END LOOP;
END $$;

-- Schedule pg_cron jobs idempotently
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_namespace WHERE nspname = 'cron') THEN
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ngwesaryin_future_partitions') THEN
      PERFORM cron.schedule('ngwesaryin_future_partitions', '0 1 1 * *', 'SELECT public.ensure_future_ledger_partitions();');
    END IF;
    IF NOT EXISTS (SELECT 1 FROM cron.job WHERE jobname = 'ngwesaryin_purge_expired_accounts') THEN
      PERFORM cron.schedule('ngwesaryin_purge_expired_accounts', '15 */6 * * *', 'SELECT security.purge_expired_pending_deletions();');
    END IF;
  END IF;
END $$;

COMMIT;
