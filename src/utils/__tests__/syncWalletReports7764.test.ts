// [v7.7.64] Sync identity/serialize fix + app-wide wallet pick +
// Reports compaction. Server access rules run against a fake
// client (the real server/src modules, no pg); wallet scope is the
// real helper; surfaces are source pins (no test renderer here).
import { describe, it, expect, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { normalizeWorkspaceOwnerId, resolveWalletScopeAndPermission } from '../../../server/src/ledgerAccess';
import { runWithTxRetry, isRetryableTxError } from '../../../server/src/txRetry';
import { scopeBudgetsToPick, scopeByWalletId } from '../walletScope';
import { resolvePgWorkspaceOwner } from '../pgIdentity';
import { planDeadLetterRecovery } from '../ledgerDateRecovery';

const read = (rel: string) => readFileSync(new URL(rel, import.meta.url), 'utf8');
const APP = read('../../App.tsx');
const DASH = read('../../components/Dashboard.tsx');
const AN = read('../../components/AnalyticsView.tsx');
const BUD = read('../../components/BudgetAnalyticsView.tsx');
const LEDGER = read('../../../server/src/routes/ledger.ts');

// Fake pg client: identities fb_me->me, fb_owner->owner; shared
// workspace sw1 owned by owner, wallet w_school; member me canAdd.
function fakeClient(opts: { member?: boolean; perm?: boolean; ownWallet?: boolean } = {}) {
  const { member = true, perm = true, ownWallet = false } = opts;
  return {
    async query(text: string, params: unknown[] = []) {
      if (text.includes('user_identities')) {
        const m: Record<string, string> = { fb_me: 'me', fb_owner: 'owner' };
        const id = m[String(params[0])];
        return { rows: id ? [{ account_id: id }] : [] };
      }
      if (text.includes('FROM public.wallets')) {
        const mine = ownWallet || (params[0] === 'me' && params[1] === 'w1');
        return { rows: mine ? [{ id: params[1], shared_workspace_id: null }] : [] };
      }
      if (text.includes('FROM public.shared_workspaces WHERE id = $1')) {
        return { rows: params[0] === 'sw1' ? [{ owner_id: 'owner', wallet_id: 'w_school' }] : params[0] === 'sw_mine' ? [{ owner_id: 'me', wallet_id: 'w1' }] : [] };
      }
      if (text.includes('shared_workspace_members')) {
        const [actor, walletId, sharedId, ownerConstraint] = params as (string | null)[];
        const ok = member && actor === 'me'
          && (ownerConstraint === null || ownerConstraint === 'owner')
          && (sharedId ? sharedId === 'sw1' : walletId === 'w_school' || walletId === 'sw1');
        return { rows: ok ? [{ shared_workspace_id: 'sw1', owner_id: 'owner', permissions: { canAddExpense: perm }, role: 'member' }] : [] };
      }
      return { rows: [] };
    },
  } as any;
}

describe('server identity normalisation (v7.7.64)', () => {
  it('own Firebase uid becomes the Postgres account; unknown unchanged', async () => {
    expect(await normalizeWorkspaceOwnerId(fakeClient(), 'me', 'fb_me')).toBe('me');
    expect(await normalizeWorkspaceOwnerId(fakeClient(), 'me', 'fb_owner')).toBe('owner');
    expect(await normalizeWorkspaceOwnerId(fakeClient(), 'me', 'nobody')).toBe('nobody');
    expect(await normalizeWorkspaceOwnerId(fakeClient(), 'me', null)).toBe('me');
  });
  it('own records named by Firebase uid are allowed (the 403)', async () => {
    const r = await resolveWalletScopeAndPermission(fakeClient({ ownWallet: true }), 'me', 'fb_me', 'w1', 'canAddExpense');
    expect(r).toEqual({ ok: true, ownerId: 'me', sharedWorkspaceId: null });
  });
  it('foreign/unknown walletId is refused; own + shared member allowed', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    // Unknown wallet (no row) and foreign wallet (row hidden by RLS)
    // look identical to the resolver: both denied, nothing created.
    expect(await resolveWalletScopeAndPermission(fakeClient(), 'me', 'me', 'w_unknown', 'canAddExpense'))
      .toEqual({ ok: false, code: 'WALLET_ACCESS_DENIED' });
    expect(await resolveWalletScopeAndPermission(fakeClient(), 'me', undefined, 'w_foreign', 'canAddIncome'))
      .toEqual({ ok: false, code: 'WALLET_ACCESS_DENIED' });
    // Own wallet row: allowed.
    expect((await resolveWalletScopeAndPermission(fakeClient({ ownWallet: true }), 'me', 'me', 'w1', 'canAddExpense')).ok).toBe(true);
    // Shared member with permission: allowed under the owner.
    expect(await resolveWalletScopeAndPermission(fakeClient(), 'me', 'owner', 'w_school', 'canAddExpense'))
      .toEqual({ ok: true, ownerId: 'owner', sharedWorkspaceId: 'sw1' });
    // Existing entry under its unchanged (now orphan) wallet: allowed
    // so edit/delete can still clean it up; switching to a foreign
    // wallet on edit is not.
    expect((await resolveWalletScopeAndPermission(fakeClient(), 'me', 'me', 'w_orphan', 'canDeleteExpense', { existingWalletId: 'w_orphan' })).ok).toBe(true);
    expect((await resolveWalletScopeAndPermission(fakeClient(), 'me', 'me', 'w_foreign', 'canEditExpense', { existingWalletId: 'w_orphan' })).ok).toBe(false);
    warn.mockRestore();
  });
  it('stranger is still refused, and logged', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const r = await resolveWalletScopeAndPermission(fakeClient({ member: false }), 'me', 'owner', 'w_school', 'canAddExpense', { sharedWorkspaceId: 'sw1', transactionId: 'tx9' });
    expect(r).toEqual({ ok: false, code: 'WORKSPACE_ACCESS_DENIED' });
    expect(String(warn.mock.calls[0][1])).toContain('tx9');
    warn.mockRestore();
    expect((await resolveWalletScopeAndPermission(fakeClient(), 'me', 'nobody', 'w1', 'canAddExpense')).ok).toBe(false);
  });
  it('shared: sharedWorkspaceId honoured, owner constrained, permission kept', async () => {
    // Member, owner named by Firebase uid, shared id given.
    expect(await resolveWalletScopeAndPermission(fakeClient(), 'me', 'fb_owner', 'anything', 'canAddExpense', { sharedWorkspaceId: 'sw1' }))
      .toEqual({ ok: true, ownerId: 'owner', sharedWorkspaceId: 'sw1' });
    // Member, no ownerUid carried (real client case).
    expect((await resolveWalletScopeAndPermission(fakeClient(), 'me', undefined, 'anything', 'canAddExpense', { sharedWorkspaceId: 'sw1' })).ok).toBe(true);
    // Wrong explicit owner does not match the workspace.
    expect((await resolveWalletScopeAndPermission(fakeClient(), 'me', 'nobody', 'anything', 'canAddExpense', { sharedWorkspaceId: 'sw1' })).ok).toBe(false);
    // Membership without the permission is still denied.
    expect(await resolveWalletScopeAndPermission(fakeClient({ perm: false }), 'me', 'owner', 'w_school', 'canAddExpense'))
      .toEqual({ ok: false, code: 'SHARED_WALLET_PERMISSION_DENIED' });
    // Owner of a named shared workspace needs no membership row.
    expect((await resolveWalletScopeAndPermission(fakeClient({ member: false }), 'me', 'me', 'w1', 'canAddExpense', { sharedWorkspaceId: 'sw_mine' })).ok).toBe(true);
  });
  it('every ledger path normalises before lookup and passes shared id', () => {
    expect(LEDGER.match(/normalizeWorkspaceOwnerId\(client/g)?.length).toBe(3); // PUT, upsert, DELETE
    expect(LEDGER.match(/sharedWorkspaceId: /g)?.length).toBeGreaterThanOrEqual(5);
    expect(LEDGER).not.toContain("return { ok: false, code: 'WORKSPACE_ACCESS_DENIED' };\n}\n\nfunction hydrate");
  });
});

describe('serialize retry (v7.7.64)', () => {
  it('retries 40001/40P01 whole, bounded, other errors at once', async () => {
    let n = 0;
    const out = await runWithTxRetry(async () => { n++; if (n < 3) throw { code: '40001' }; return 'ok'; }, { sleep: async () => {} });
    expect(out).toBe('ok'); expect(n).toBe(3);
    let m = 0;
    await expect(runWithTxRetry(async () => { m++; throw { code: '40P01' }; }, { sleep: async () => {} })).rejects.toEqual({ code: '40P01' });
    expect(m).toBe(5);
    let k = 0;
    await expect(runWithTxRetry(async () => { k++; throw { code: '23505' }; }, { sleep: async () => {} })).rejects.toEqual({ code: '23505' });
    expect(k).toBe(1);
    expect(isRetryableTxError(new Error('x'))).toBe(false);
  });
  it('withTenantTx retries SERIALIZABLE only', () => {
    const db = read('../../../server/src/db.ts');
    expect(db).toContain("if (ctx.isolationLevel === 'SERIALIZABLE')");
    expect(db).toContain('runWithTxRetry(() => withTenantTxOnce(ctx, fn))');
  });
  it('dead-letter recovery: access + serialize + date, bounded, others kept', () => {
    const dead = [
      { id: 'a', lastError: 'WORKSPACE_ACCESS_DENIED' },
      { id: 'b', lastError: 'could not serialize access due to concurrent update' },
      { id: 'c', lastError: 'invalid input syntax for type date: "1"' },
      { id: 'd', lastError: 'ZERO_AMOUNT_TRANSACTION_REFUSED' },
      { id: 'e', lastError: 'WORKSPACE_ACCESS_DENIED' },
    ];
    const plan = planDeadLetterRecovery(dead, new Set(['e']), 10_000_000, 0);
    expect(plan.requeue.map((x) => x.id)).toEqual(['a', 'b', 'c']);
    expect(plan.keep.map((x) => x.id)).toEqual(['d', 'e']);
    // Not due again inside the interval: no loop.
    expect(planDeadLetterRecovery(dead, new Set(), 10_000_100, 10_000_000).requeue).toEqual([]);
  });
  it('client translates only my own uid', () => {
    expect(resolvePgWorkspaceOwner('fb_me', 'fb_me', 'me')).toBe('me');
    expect(resolvePgWorkspaceOwner('fb_owner', 'fb_me', 'me')).toBe('fb_owner');
    expect(resolvePgWorkspaceOwner('fb_me', null, null)).toBe('fb_me');
  });
});

const wallets = [
  { id: 'cash', name: 'Cash' },
  { id: 'school', name: 'School', sharedDocId: 'sw1' },
  { id: 'bank', name: 'Bank' },
] as any[];
const txs = [
  { id: '1', walletId: 'cash' }, { id: '2', walletId: 'school' },
  { id: '3', walletId: 'sw1' }, { id: '4', walletId: 'bank' },
];
describe('app-wide wallet pick (v7.7.64)', () => {
  it('explicit subset narrows (shared ids match); default/all unchanged', () => {
    expect(scopeByWalletId(txs, wallets, ['school'], 'all').map((t) => t.id)).toEqual(['2', '3']);
    expect(scopeByWalletId(txs, wallets, [], 'all')).toBe(txs);
    expect(scopeByWalletId(txs, wallets, ['cash', 'school', 'bank'], 'all')).toBe(txs);
    expect(scopeByWalletId([{ id: 'd', walletId: '' }, ...txs], wallets, ['cash'], 'all', { keepUnlinked: true }).map((t) => t.id)).toEqual(['d', '1']);
  });
  it('budgets: explicit = that wallet only, all-wallets budget excluded, empty possible', () => {
    const budgets = [
      { id: 'b1', walletId: 'cash' }, { id: 'b2', walletId: 'school' },
      { id: 'b3', walletId: 'all' }, { id: 'b4', walletId: undefined },
    ];
    expect(scopeBudgetsToPick(budgets, wallets, ['cash'], 'all').map((b) => b.id)).toEqual(['b1']);
    expect(scopeBudgetsToPick(budgets, wallets, ['bank'], 'all')).toEqual([]);
    expect(scopeBudgetsToPick(budgets, wallets, [], 'all')).toBe(budgets);
  });
  it('surfaces fed scoped; backup/sync/wallet list complete; Journal untouched', () => {
    for (const pin of [
      'transactions={pickScopedTransactions}', 'fuelLogs={pickScopedFuelLogs}',
      'allFuelLogs={fuelLogs}', 'budgetsCount={pickScopedBudgets.length}',
      'const debts = pickScopedDebts;',
    ]) expect(APP).toContain(pin);
    const dm = APP.slice(APP.indexOf('<DataManagementView'), APP.indexOf('<DataManagementView') + 300);
    expect(dm).toContain('transactions={transactions}');
    expect(APP).toContain('journalEntries={journal.entries}');
    expect(DASH).toContain('scopeBudgetsToPick(budgets ?? []');
    expect(AN).toContain('scopeBudgetsToPick(budgets, wallets, selectedWalletIds, selectedWallet)');
    expect(BUD).toContain('const visibleBudgets');
    expect(BUD).toContain('visibleBudgets.length === 0');
    // Journal/Planner never wallet-filtered
    for (const f of ['JournalView', 'PlannerSheetModal', 'DayJournalCard']) {
      const src = read(`../../components/${f}.tsx`);
      expect(src).not.toContain('scopeByWalletId');
      expect(src).not.toContain('selectedWalletIds');
    }
  });
});

describe('Reports compaction (v7.7.64)', () => {
  it('every detail card is one button tap away, summary/PDF visible', () => {
    const ids = [...AN.matchAll(/<ReportSection id="(\w+)"/g)].map((m) => m[1]);
    expect(ids).toEqual(['resilience', 'bills', 'patterns', 'habit', 'fund', 'category', 'filters', 'donut', 'trend', 'comparison', 'monthly']);
    for (const card of ['ResilienceScoreCard', 'BillsHubCard', 'SpendingPatternCard', 'HabitCard', 'EmergencyFundCard', 'MlReportBlock', 'StatementFilterCard', 'CurrentMonthExpenseDonutChart', 'CategorySpendingTrendLineChart', 'MonthlyComparisonCard', 'MonthlySummaryChart', 'PeriodSummaryCard', 'ActionCenterCard', 'FinancialSummaryTable']) {
      expect(AN).toContain(`<${card}`);
    }
    expect(AN).toContain('handlePrintStatement');
    expect(AN).toContain("setOpenReport('bills')");
    expect(AN).toContain('min-h-[72px]');
    expect(AN).not.toContain('className="overflow-x-auto');
  });
  it('version 7.7.64/473, releasedAt untouched, no internal detail', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.9'); expect(v.buildNumber).toBe(518);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    const log = JSON.stringify([v.changesMy, v.changesEn]).toLowerCase();
    for (const bad of ['admin', 'server', 'postgres', 'firebase', '403', 'serialize']) expect(log).not.toContain(bad);
  });
});
