-- ============================================================================
-- Least-privilege API role helpers.
-- Tenant transactions SET LOCAL ROLE ngwesaryin_app so FORCE RLS applies even
-- when DATABASE_URL connects as a superuser or table owner.
-- The login role must be a superuser or a member of ngwesaryin_app.
-- ============================================================================

BEGIN;

GRANT ngwesaryin_app TO CURRENT_USER;

GRANT SELECT, INSERT ON public.journal_entries, public.ledger_lines, public.journal_entry_voids TO ngwesaryin_app;
GRANT SELECT ON public.v_active_journal_entries, public.v_trial_balance_by_wallet TO ngwesaryin_app;

GRANT EXECUTE ON FUNCTION security.rls_bypass() TO ngwesaryin_app;
GRANT EXECUTE ON FUNCTION security.rls_uid() TO ngwesaryin_app;
GRANT EXECUTE ON FUNCTION security.is_shared_member(TEXT) TO ngwesaryin_app;

-- Parent ledger_lines WITH CHECK previously required wallet_id, which rejected
-- the category leg of a shared-member entry (that leg has a null wallet_id).
-- Match the partition policy: the caller must own the entry or be a shared member.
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

-- Returns only the account id for a blind email index. Used by share and
-- ownership transfer so those routes do not need service_bypass.
CREATE OR REPLACE FUNCTION security.account_id_for_email_blind(p_blind TEXT)
RETURNS TEXT
LANGUAGE sql
SECURITY DEFINER
SET search_path = public, security
AS $$
  SELECT id
    FROM public.accounts
   WHERE email_blind_idx = p_blind
     AND status <> 'purged'
   LIMIT 1;
$$;

REVOKE ALL ON FUNCTION security.account_id_for_email_blind(TEXT) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION security.account_id_for_email_blind(TEXT) TO ngwesaryin_app;

-- A member may update their own membership row (for example totals scope).
-- The trigger below blocks role, permission, and identity changes unless the
-- caller owns the workspace.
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

-- Ownership transfer changes wallet and workspace owner_id, which RLS WITH CHECK
-- forbids for the current owner. The function verifies the caller still owns
-- the workspace, then performs the swap.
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

COMMIT;
