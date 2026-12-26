// [v7.7.94] Shared wallet: who added each record (user order
// 2026-12-21 21:16). Root cause: the v7.5.56 Records chip needed
// createdByName, the Postgres ledger stored/returned only
// created_by (uid), and the owner's own shared wallet carries
// sharedDocId but no sharedWith — so another member's entries
// showed no name anywhere. One resolver for every surface; honest
// unknown, never owner/current-user by default; edits keep the
// original adder on client AND server; migration 013 stores the
// name (manual deploy, migration first).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { sharedAdderLabel, isSharedForAdder } from '../sharedAdder';
import type { Wallet } from '../../types';

const normPath = (p: string) => p.replace(/\\/g, '/');
const read = (rel: string) =>
  readFileSync(new URL(normPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const w = (over: Partial<Wallet>): Wallet =>
  ({ id: 'w1', name: 'အိမ်', nameEn: 'Home', balance: 0, color: '', icon: '', ...over }) as Wallet;
const own = w({});
const sharedToMe = w({ id: 'sw1', isSharedFromOther: true, ownerUid: 'owner1', ownerName: 'ဒေါ်စန်းမြင့်', sharedDocId: 'sw1' });
const mineSharedPg = w({ id: 'cash', ownerUid: 'me1', sharedDocId: 'sw2' }); // PG /state shape: no sharedWith
const LONG = 'ခွန်သန်းရွှေ ကျောင်းအဆောင်စီမံခန့်ခွဲရေးတာဝန်ခံအဖွဲ့ခေါင်းဆောင်';

describe('shared adder label (v7.7.94)', () => {
  it('own wallet: nothing, even with a full stamp', () => {
    expect(sharedAdderLabel({ createdBy: 'me1', createdByName: 'Me' }, own, 'my', 'me1')).toBeNull();
    expect(isSharedForAdder(own)).toBe(false);
    expect(isSharedForAdder(undefined)).toBe(false);
  });
  it('shared: stored name wins, for every member', () => {
    expect(sharedAdderLabel({ createdBy: 'u2', createdByName: 'မောင်မောင်' }, sharedToMe, 'my', 'me1')).toBe('မောင်မောင်');
    expect(sharedAdderLabel({ createdBy: 'u3', createdByName: ' Aye ' }, mineSharedPg, 'en', 'me1')).toBe('Aye');
  });
  it("owner's own PG shared wallet counts as shared (sharedDocId, no sharedWith)", () => {
    expect(isSharedForAdder(mineSharedPg)).toBe(true);
    expect(sharedAdderLabel({ createdBy: 'u2', createdByName: 'မောင်မောင်' }, mineSharedPg, 'my', 'me1')).toBe('မောင်မောင်');
  });
  it('no stored name: viewer themself, then the proven owner', () => {
    expect(sharedAdderLabel({ createdBy: 'me1' }, sharedToMe, 'my', 'me1')).toBe('ကိုယ်တိုင်');
    expect(sharedAdderLabel({ createdBy: 'me1' }, sharedToMe, 'en', 'me1')).toBe('You');
    expect(sharedAdderLabel({ createdBy: 'owner1' }, sharedToMe, 'my', 'me1')).toBe('ဒေါ်စန်းမြင့်');
  });
  it('unknown uid: honest neutral, NEVER owner or current user', () => {
    const my = sharedAdderLabel({ createdBy: 'stranger9' }, sharedToMe, 'my', 'me1');
    expect(my).toBe('ထည့်သူ မသိ');
    expect(my).not.toContain('ဒေါ်စန်းမြင့်');
    expect(sharedAdderLabel({ createdBy: 'stranger9' }, sharedToMe, 'en', 'me1')).toBe('Adder unknown');
    // 'Partner' placeholder owner name is not a name
    expect(sharedAdderLabel({ createdBy: 'o1' }, w({ isSharedFromOther: true, ownerUid: 'o1', ownerName: 'Partner' }), 'my', 'me1')).toBe('ထည့်သူ မသိ');
  });
  it('legacy row with no stamp at all: nothing', () => {
    expect(sharedAdderLabel({}, sharedToMe, 'my', 'me1')).toBeNull();
    expect(sharedAdderLabel({ createdBy: '  ' }, sharedToMe, 'my', 'me1')).toBeNull();
  });
  it('deleted member and email-shaped names', () => {
    const wd = w({ isSharedFromOther: true, deletedMemberUids: ['gone1'] });
    expect(sharedAdderLabel({ createdBy: 'gone1', createdByName: 'Old' }, wd, 'my')).toBe('ဖျက်သိမ်းထားသော အသုံးပြုသူ');
    expect(sharedAdderLabel({ createdBy: 'u2', createdByName: 'maung@example.com' }, sharedToMe, 'my')).toBe('maung');
  });
  it('long Burmese name passes through whole (chip wraps, never truncates identity)', () => {
    expect(sharedAdderLabel({ createdBy: 'u2', createdByName: LONG }, sharedToMe, 'my')).toBe(LONG);
    const chip = read('../../components/SharedAdderChip.tsx');
    expect(chip).toContain('break-words');
    expect(chip).toContain('max-w-full');
    expect(chip).not.toContain('truncate');
    expect(chip).not.toContain('overflow-x');
  });
  it('every record surface uses the one chip/resolver; Journal/Planner/Statement untouched', () => {
    for (const f of ['TransactionsView', 'Dashboard', 'RecordsCalendar', 'SmartCalendarCard', 'GlobalSearchModal']) {
      expect(read(`../../components/${f}.tsx`), f).toContain('SharedAdderChip');
    }
    expect(read('../../components/TransactionDetailModal.tsx')).toContain('sharedAdderLabel(tx, wallet, lang)');
    for (const f of ['JournalView', 'PlannerCalendarView', 'StatementPrintView']) {
      expect(read(`../../components/${f}.tsx`), f).not.toContain('SharedAdderChip');
    }
  });
  it('client stamps new entries and an edit never overwrites the adder', () => {
    const h = read('../../hooks/useTransactionHandlers.ts');
    expect(h).toContain("const creatorName = user?.displayName || user?.email?.split('@')[0] || '';");
    expect(h).toContain('createdByName: creatorName || undefined');
    expect(h).toContain('createdBy: editingTransaction.createdBy, createdByName: editingTransaction.createdByName');
    // full payload reaches the ledger upsert (no field stripping)
    const router = read('../../lib/postgresDocRouter.ts');
    expect(router).toContain("apiRequest('/ledger/transactions/upsert'");
    expect(router).toContain('...repairedShared');
  });
  it('server: name stored on create, original adder kept on edit/upsert, returned in state', () => {
    const s = read('../../../server/src/routes/ledger.ts');
    expect(s).toContain('created_by_name');
    expect(s).toContain('params.createdById || params.actorId');
    expect(s).toContain('createdById: orig.created_by || null');
    expect(s).toContain('createdByName: orig.created_by_name || null');
    expect(s).toContain('createdById: existing.created_by || null');
    expect(s).toContain('createdByName: existing.created_by_name || null');
    expect(s).toContain('createdByName: r.created_by_name || undefined');
    expect(s.match(/body\.createdByName \? String\(body\.createdByName\)/g)?.length).toBe(2);
    expect(s).toContain('$45');
    const sql = read('../../../server/sql/013_journal_created_by_name.sql');
    expect(sql).toContain('ADD COLUMN IF NOT EXISTS created_by_name TEXT');
    expect(sql).toContain('shop_name, source_enc, source_iv_tag, created_by_name');
    expect(sql).toContain('DEPLOY ORDER');
  });
  it('th/zh pair present; backslash paths read identically', () => {
    expect(read('../../data/i18nTables.ts')).toContain("'ထည့်သူ မသိ', 'Adder unknown', 'ไม่ทราบผู้เพิ่ม', '添加者未知'");
    expect(normPath('..\\..\\components\\SharedAdderChip.tsx')).toBe('../../components/SharedAdderChip.tsx');
    expect(read('..\\sharedAdder.ts')).toContain('sharedAdderLabel');
  });
  it('version v7.8.0 / build 509, no admin in changelog', async () => {
    const meta = await import('../../data/versionMeta');
    expect(meta.CURRENT_APP_VERSION).toBe('v7.8.9');
    expect(meta.CURRENT_BUILD_NUMBER).toBe(518);
    const all = [...meta.LATEST_VERSION_ENTRY.changesMy, ...meta.LATEST_VERSION_ENTRY.changesEn].join(' ');
    expect(all.toLowerCase()).not.toContain('admin');
    expect(meta.LATEST_VERSION_ENTRY.changesMy.length).toBe(3);
  });
});
