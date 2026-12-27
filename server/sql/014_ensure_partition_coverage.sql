-- ============================================================================
-- Partition coverage, API role membership, and key/session isolation.
-- Apply after 001 through 005. The API login role must be a member of
-- ngwesaryin_app before SET LOCAL ROLE can succeed.
-- Optional: SET ngwesaryin.api_login_role = 'the_api_login' before applying.
-- ============================================================================

BEGIN;

-- Yearly partitions already cover 2022-2025. Creating a monthly child for
-- those dates overlaps the yearly partition and fails the write.
CREATE OR REPLACE FUNCTION public.ensure_ledger_partition(p_month DATE)
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, security
AS $$
DECLARE
  v_start DATE := date_trunc('month', p_month)::date;
  v_end DATE := (date_trunc('month', p_month) + interval '1 month')::date;
  v_year TEXT := to_char(v_start, 'YYYY');
  v_suffix TEXT := to_char(v_start, 'YYYY_MM');
  v_je_part TEXT := 'journal_entries_' || v_suffix;
  v_ll_part TEXT := 'ledger_lines_' || v_suffix;
  v_je_year TEXT := 'journal_entries_' || v_year;
  v_ll_year TEXT := 'ledger_lines_' || v_year;
BEGIN
  IF to_regclass('public.' || v_je_year) IS NOT NULL
     AND to_regclass('public.' || v_ll_year) IS NOT NULL THEN
    RETURN;
  END IF;

  IF to_regclass('public.' || v_je_part) IS NOT NULL
     AND to_regclass('public.' || v_ll_part) IS NOT NULL THEN
    RETURN;
  END IF;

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
  EXCEPTION WHEN OTHERS THEN
    -- DEFAULT (or another existing partition) can already accept the row.
    -- A maintenance failure must not abort the caller's write transaction.
    IF to_regclass('public.journal_entries_default') IS NOT NULL
       AND to_regclass('public.ledger_lines_default') IS NOT NULL THEN
      RETURN;
    END IF;
    IF to_regclass('public.' || v_je_year) IS NOT NULL
       AND to_regclass('public.' || v_ll_year) IS NOT NULL THEN
      RETURN;
    END IF;
    RAISE;
  END;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_ledger_partition(DATE) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_ledger_partition(DATE) TO ngwesaryin_app;

CREATE OR REPLACE FUNCTION public.ensure_future_ledger_partitions()
RETURNS VOID
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, security
AS $$
DECLARE
  i INTEGER;
BEGIN
  FOR i IN 0..6 LOOP
    PERFORM public.ensure_ledger_partition((date_trunc('month', current_date) + (i || ' months')::interval)::date);
  END LOOP;
END;
$$;

REVOKE ALL ON FUNCTION public.ensure_future_ledger_partitions() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.ensure_future_ledger_partitions() TO ngwesaryin_app;

-- Grant the app role to the migrator and to the real API login when known.
DO $$
DECLARE
  api_role TEXT := NULLIF(btrim(current_setting('ngwesaryin.api_login_role', true)), '');
  extra TEXT;
BEGIN
  EXECUTE format('GRANT ngwesaryin_app TO %I', CURRENT_USER);

  IF api_role IS NOT NULL THEN
    IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = api_role) THEN
      RAISE EXCEPTION 'API login role % does not exist', api_role;
    END IF;
    EXECUTE format('GRANT ngwesaryin_app TO %I', api_role);
  END IF;

  FOREACH extra IN ARRAY ARRAY['ngwesaryin_api', 'ngwe_api'] LOOP
    IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = extra) THEN
      EXECUTE format('GRANT ngwesaryin_app TO %I', extra);
    END IF;
  END LOOP;
END $$;

-- Shared members must read the owner's wrapped DEK to decrypt shared notes.
-- They must not insert, rotate, or delete that key.
CREATE OR REPLACE FUNCTION security.can_read_owner_key(p_owner TEXT)
RETURNS BOOLEAN
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public, security
AS $$
  SELECT security.rls_bypass()
      OR (p_owner IS NOT NULL AND p_owner = security.rls_uid())
      OR EXISTS (
        SELECT 1
          FROM public.shared_workspaces sw
          JOIN public.shared_workspace_members m
            ON m.shared_workspace_id = sw.id
         WHERE sw.owner_id = p_owner
           AND m.member_account_id = security.rls_uid()
           AND sw.status = 'active'
      );
$$;

REVOKE ALL ON FUNCTION security.can_read_owner_key(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security.can_read_owner_key(TEXT) TO ngwesaryin_app;

ALTER TABLE security.user_keys ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.user_keys FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_user_keys_select ON security.user_keys;
CREATE POLICY p_user_keys_select ON security.user_keys
  FOR SELECT TO ngwesaryin_app
  USING (security.can_read_owner_key(owner_id));

DROP POLICY IF EXISTS p_user_keys_insert ON security.user_keys;
CREATE POLICY p_user_keys_insert ON security.user_keys
  FOR INSERT TO ngwesaryin_app
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid());

DROP POLICY IF EXISTS p_user_keys_update ON security.user_keys;
CREATE POLICY p_user_keys_update ON security.user_keys
  FOR UPDATE TO ngwesaryin_app
  USING (security.rls_bypass() OR owner_id = security.rls_uid())
  WITH CHECK (security.rls_bypass() OR owner_id = security.rls_uid());

DROP POLICY IF EXISTS p_user_keys_delete ON security.user_keys;
CREATE POLICY p_user_keys_delete ON security.user_keys
  FOR DELETE TO ngwesaryin_app
  USING (security.rls_bypass() OR owner_id = security.rls_uid());

ALTER TABLE security.refresh_token_families ENABLE ROW LEVEL SECURITY;
ALTER TABLE security.refresh_token_families FORCE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS p_refresh_families_isolation ON security.refresh_token_families;
CREATE POLICY p_refresh_families_isolation ON security.refresh_token_families
  FOR ALL TO ngwesaryin_app
  USING (security.rls_bypass() OR account_id = security.rls_uid())
  WITH CHECK (security.rls_bypass() OR account_id = security.rls_uid());

-- Ownership transfer rewrites wallets.owner_id and shared_workspaces.owner_id.
-- The composite FK cannot be satisfied between those two updates unless it
-- is deferred to commit.
ALTER TABLE public.shared_workspaces
  DROP CONSTRAINT IF EXISTS shared_workspaces_owner_id_wallet_id_fkey;
ALTER TABLE public.shared_workspaces
  ADD CONSTRAINT shared_workspaces_owner_id_wallet_id_fkey
  FOREIGN KEY (owner_id, wallet_id) REFERENCES public.wallets(owner_id, id)
  ON DELETE RESTRICT
  DEFERRABLE INITIALLY IMMEDIATE;

CREATE OR REPLACE FUNCTION security.transfer_shared_wallet_ownership(
  p_shared_id TEXT,
  p_new_owner TEXT,
  p_former_email_blind TEXT,
  p_former_email_enc BYTEA,
  p_former_email_iv_tag BYTEA
)
RETURNS BOOLEAN
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public, security
AS $$
DECLARE
  v_actor TEXT := security.rls_uid();
  v_wallet TEXT;
BEGIN
  IF v_actor IS NULL OR p_shared_id IS NULL OR p_new_owner IS NULL OR p_new_owner = v_actor THEN
    RETURN FALSE;
  END IF;

  SELECT wallet_id
    INTO v_wallet
    FROM public.shared_workspaces
   WHERE id = p_shared_id
     AND owner_id = v_actor
   FOR UPDATE;
  IF v_wallet IS NULL THEN
    RETURN FALSE;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.accounts WHERE id = p_new_owner AND status <> 'purged') THEN
    RETURN FALSE;
  END IF;
  IF EXISTS (SELECT 1 FROM public.wallets WHERE owner_id = p_new_owner AND id = v_wallet) THEN
    RETURN FALSE;
  END IF;

  SET CONSTRAINTS shared_workspaces_owner_id_wallet_id_fkey DEFERRED;

  UPDATE public.shared_workspace_members
     SET role = 'owner', updated_at = now()
   WHERE shared_workspace_id = p_shared_id
     AND member_account_id = p_new_owner;

  IF p_former_email_blind IS NOT NULL AND p_former_email_blind <> '' THEN
    INSERT INTO public.shared_workspace_members (
      shared_workspace_id, member_account_id, member_email_blind_idx,
      member_email_enc, member_email_iv_tag, role, permissions, joined_at
    ) VALUES (
      p_shared_id, v_actor, p_former_email_blind, p_former_email_enc, p_former_email_iv_tag,
      'editor',
      '{"canView":true,"canAddIncome":true,"canEditIncome":true,"canDeleteIncome":true,"canAddExpense":true,"canEditExpense":true,"canDeleteExpense":true}'::jsonb,
      now()
    )
    ON CONFLICT (shared_workspace_id, member_email_blind_idx) DO UPDATE
      SET role = 'editor',
          member_account_id = EXCLUDED.member_account_id,
          updated_at = now();
  END IF;

  UPDATE public.wallets
     SET owner_id = p_new_owner, updated_at = now()
   WHERE owner_id = v_actor
     AND id = v_wallet;

  UPDATE public.shared_workspaces
     SET owner_id = p_new_owner, updated_at = now()
   WHERE id = p_shared_id
     AND owner_id = v_actor;

  RETURN TRUE;
END;
$$;

REVOKE ALL ON FUNCTION security.transfer_shared_wallet_ownership(TEXT, TEXT, TEXT, BYTEA, BYTEA) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security.transfer_shared_wallet_ownership(TEXT, TEXT, TEXT, BYTEA, BYTEA) TO ngwesaryin_app;

-- Shared-member posts lock the owner's wallet row. SELECT already allows the
-- member to see that wallet; UPDATE USING must also allow the lock.
DROP POLICY IF EXISTS p_wallets_member_lock ON public.wallets;
CREATE POLICY p_wallets_member_lock ON public.wallets
  FOR UPDATE TO ngwesaryin_app
  USING (security.is_shared_member(shared_workspace_id))
  WITH CHECK (owner_id = security.rls_uid());

COMMIT;
