-- ============================================================================
-- Authorization isolation for the live v7.8.9 schema.
-- Apply after 001 through 014, before deploying the API that SET LOCAL ROLE
-- ngwesaryin_app. The API login role must be a member of ngwesaryin_app.
-- Optional: SET ngwesaryin.api_login_role = 'the_api_login' before applying.
-- ============================================================================

BEGIN;

GRANT ngwesaryin_app TO CURRENT_USER;

DO $$
DECLARE
  api_role TEXT := NULLIF(btrim(current_setting('ngwesaryin.api_login_role', true)), '');
  extra TEXT;
BEGIN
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

GRANT EXECUTE ON FUNCTION security.rls_bypass() TO ngwesaryin_app;
GRANT EXECUTE ON FUNCTION security.rls_uid() TO ngwesaryin_app;
GRANT EXECUTE ON FUNCTION security.is_shared_member(TEXT) TO ngwesaryin_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA public TO ngwesaryin_app;
GRANT EXECUTE ON ALL FUNCTIONS IN SCHEMA security TO ngwesaryin_app;

-- Shared-member posts include a category leg with a null wallet_id.
-- The previous WITH CHECK rejected that leg.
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
  WITH CHECK (
    security.rls_bypass()
    OR owner_id = security.rls_uid()
    OR EXISTS (
      SELECT 1 FROM public.journal_entries je
       WHERE je.owner_id = ledger_lines.owner_id
         AND je.id = ledger_lines.journal_entry_id
         AND je.entry_date = ledger_lines.entry_date
         AND security.is_shared_member(je.shared_workspace_id)
    )
  );

-- A member may update their own membership row, for example totals scope.
-- Role, permission, and identity changes stay owner-only.
DROP POLICY IF EXISTS p_shared_members_self_update ON public.shared_workspace_members;
CREATE POLICY p_shared_members_self_update ON public.shared_workspace_members
  FOR UPDATE TO ngwesaryin_app
  USING (member_account_id = security.rls_uid())
  WITH CHECK (member_account_id = security.rls_uid());

CREATE OR REPLACE FUNCTION public.guard_shared_member_self_update()
RETURNS TRIGGER
LANGUAGE plpgsql
AS $$
BEGIN
  IF security.rls_bypass() THEN
    RETURN NEW;
  END IF;
  IF EXISTS (
    SELECT 1
      FROM public.shared_workspaces sw
     WHERE sw.id = NEW.shared_workspace_id
       AND sw.owner_id = security.rls_uid()
  ) THEN
    RETURN NEW;
  END IF;
  IF NEW.member_account_id IS DISTINCT FROM OLD.member_account_id
     OR NEW.shared_workspace_id IS DISTINCT FROM OLD.shared_workspace_id
     OR NEW.member_email_blind_idx IS DISTINCT FROM OLD.member_email_blind_idx
     OR NEW.role IS DISTINCT FROM OLD.role
     OR NEW.permissions IS DISTINCT FROM OLD.permissions THEN
    RAISE EXCEPTION 'SHARED_MEMBER_UPDATE_FORBIDDEN'
      USING ERRCODE = 'insufficient_privilege';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS trg_guard_shared_member_self_update ON public.shared_workspace_members;
CREATE TRIGGER trg_guard_shared_member_self_update
  BEFORE UPDATE ON public.shared_workspace_members
  FOR EACH ROW
  EXECUTE FUNCTION public.guard_shared_member_self_update();

-- Shared members lock the owner's wallet row before posting.
DROP POLICY IF EXISTS p_wallets_member_lock ON public.wallets;
CREATE POLICY p_wallets_member_lock ON public.wallets
  FOR UPDATE TO ngwesaryin_app
  USING (security.is_shared_member(shared_workspace_id))
  WITH CHECK (owner_id = security.rls_uid());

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

COMMIT;
