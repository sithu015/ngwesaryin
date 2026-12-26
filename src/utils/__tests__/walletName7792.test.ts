// [v7.7.93] Wallet NAME instead of a bare count of one (user
// order 2026-12-21 20:15, iOS screenshot: the Records balance
// card showed 'ပိုက်ဆံအိတ် 1 ခု'). Rule: exactly one wallet in
// scope -> its name (shared adds the owner); several -> the
// existing count on the narrow card button; the wider selector
// trigger and statement label already list names; all /
// none-selected wording elsewhere is unchanged. A deleted or
// unknown id drops out of the filtered scope list, so it can
// never crash or blank the label.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { getWalletHeaderLabel, getSingleWalletLabel } from '../walletHeaderLabel';
import { getWalletSelectionLabel } from '../walletSelectionLabel';
import type { Wallet } from '../../types';

// Windows leg: backslash paths and CRLF sources read identically.
const normPath = (p: string) => p.replace(/\\/g, '/');
const read = (rel: string) =>
  readFileSync(new URL(normPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');

const w = (over: Partial<Wallet>): Wallet =>
  ({ id: 'w1', name: 'အိမ်', nameEn: 'Home', balance: 0, color: '', icon: '', ...over }) as Wallet;

const LONG_MY = 'ကျောင်းအဆောင်သုံးငွေစာရင်းပိုက်ဆံအိတ်အရှည်ကြီး';
const home = w({});
const bank = w({ id: 'w2', name: 'ဘဏ်', nameEn: 'Bank' });
const long = w({ id: 'w3', name: LONG_MY, nameEn: 'School dormitory expense wallet' });
const all = [home, bank, long];

describe('wallet name instead of 1 ခု (v7.7.93)', () => {
  it('one picked out of many shows the name, MY and EN', () => {
    expect(getWalletHeaderLabel(all, [bank], 'my')).toBe('ဘဏ်');
    expect(getWalletHeaderLabel(all, [bank], 'en')).toBe('Bank');
    expect(getWalletHeaderLabel(all, [bank], 'my')).not.toContain('1 ခု');
  });

  it('a long Burmese name is returned whole (the button truncates it visually)', () => {
    expect(getWalletHeaderLabel(all, [long], 'my')).toBe(LONG_MY);
    expect(getSingleWalletLabel(long, 'my')).toBe(LONG_MY);
  });

  it('several in scope keep the existing count, MY and EN', () => {
    expect(getWalletHeaderLabel(all, [home, bank], 'my')).toBe('ပိုက်ဆံအိတ် 2 ခု');
    expect(getWalletHeaderLabel(all, [home, bank], 'en')).toBe('2 wallets');
    expect(getWalletHeaderLabel(all, all, 'my')).toBe('ပိုက်ဆံအိတ် 3 ခု');
  });

  it('one wallet in total still shows its name, even with an empty scope (v7.6.68 kept)', () => {
    expect(getWalletHeaderLabel([home], [home], 'my')).toBe('အိမ်');
    expect(getWalletHeaderLabel([home], [], 'my')).toBe('အိမ်');
  });

  it('deleted/unknown id: the filtered scope is empty, count fallback, never blank or a crash', () => {
    const scope = all.filter((x) => ['gone-id'].includes(x.id));
    expect(scope).toHaveLength(0);
    expect(getWalletHeaderLabel(all, scope, 'my')).toBe('ပိုက်ဆံအိတ် 0 ခု');
    expect(getWalletHeaderLabel(all, scope, 'en')).toBe('0 wallets');
    // One real pick beside a stale id still names the real wallet.
    const mixed = all.filter((x) => ['gone-id', 'w2'].includes(x.id));
    expect(getWalletHeaderLabel(all, mixed, 'my')).toBe('ဘဏ်');
  });

  it('empty name falls back to the count, never blank', () => {
    const blank = w({ id: 'w9', name: '', nameEn: '' });
    expect(getSingleWalletLabel(blank, 'my')).toBe('');
    expect(getWalletHeaderLabel(all, [blank], 'my')).toBe('ပိုက်ဆံအိတ် 1 ခု');
    expect(getWalletHeaderLabel(all, [blank], 'en')).toBe('1 wallet');
  });

  it('a shared wallet adds the owner, like the selector', () => {
    const shared = w({ id: 'w4', name: 'ကျောင်း', nameEn: 'School', isSharedFromOther: true, ownerName: 'ဆရာ' });
    expect(getWalletHeaderLabel(all, [shared], 'my')).toBe('ကျောင်း (ဆရာ)');
    const noOwner = w({ id: 'w5', name: 'ကျောင်း', nameEn: 'School', isSharedFromOther: true });
    expect(getWalletHeaderLabel(all, [noOwner], 'my')).toBe('ကျောင်း');
  });

  it('EN falls back to the Myanmar name when nameEn is empty', () => {
    expect(getWalletHeaderLabel(all, [w({ id: 'w6', name: 'ငွေသား', nameEn: '' })], 'en')).toBe('ငွေသား');
  });

  it('statement/selector wording: one pick names it, all and none keep the existing all wording', () => {
    expect(getWalletSelectionLabel(all, ['w2'], 'all', 'my')).toBe('ဘဏ်');
    expect(getWalletSelectionLabel(all, [], 'all', 'my')).toBe('ပိုက်ဆံအိတ် အားလုံးပေါင်း (3 ခု)');
    expect(getWalletSelectionLabel(all, ['w1', 'w2', 'w3'], 'all', 'my')).toBe('ပိုက်ဆံအိတ် အားလုံးပေါင်း (3 ခု)');
    expect(getWalletSelectionLabel(all, ['gone-id'], 'all', 'my')).toBe('ပိုက်ဆံအိတ် အားလုံးပေါင်း (3 ခု)');
    expect(getWalletSelectionLabel(all, ['w1', 'w2'], 'all', 'my')).toContain('အိမ်');
  });

  it('wiring: card button caps and truncates the name, full name in title/aria, chevron pinned', () => {
    const tx = read('../../components/TransactionsView.tsx');
    expect(tx).toContain('getWalletHeaderLabel(wallets, balanceScopeWallets, lang)');
    expect(tx).toContain('max-w-[9rem] sm:max-w-[14rem]');
    expect(tx).toContain('data-wallet-header-label');
    expect(tx).toContain('min-w-0 truncate');
    expect(tx).toContain('aria-label={`${walletHeaderLabel}');
    expect(tx).toContain('title={`${walletHeaderLabel}');
    expect(tx).toContain('<ChevronDown className="w-3.5 h-3.5 opacity-80 shrink-0" />');
    expect(tx).not.toContain('overflow-x-auto');
  });

  it('wiring: picker footer and currency breakdown name a single wallet', () => {
    const sel = read('../../components/MultiWalletSelector.tsx');
    expect(sel).toContain('pickedWallets.length === 1 && getSingleWalletLabel(pickedWallets[0], lang)');
    expect(sel).toContain('“{0}” ရွေးချယ်ထားပါသည်');
    // The trigger already named one pick; the all/default wording is untouched.
    expect(sel).toContain('if (selectedWallets.length === 1)');
    expect(sel).toContain('🌟 ပိုက်ဆံအိတ် အားလုံးပေါင်း ({0} ခု)');
    const dash = read('../../components/Dashboard.tsx');
    expect(dash).toContain('scopedWallets.length === 1 && getSingleWalletLabel(scopedWallets[0], lang)');
    expect(dash).toContain('ပိုက်ဆံအိတ် {0} ခု · ငွေကြေး {1} မျိုး');
  });

  it('backslash paths read the same files (Windows)', () => {
    expect(normPath('src\\utils\\walletHeaderLabel.ts')).toBe('src/utils/walletHeaderLabel.ts');
    expect(read('..\\walletHeaderLabel.ts')).toContain('scopeWallets.length === 1');
    expect(read('..\\..\\components\\MultiWalletSelector.tsx')).toContain('pickedWallets');
  });

  it('changelog: rolled to v7.8.0, version and releasedAt untouched', () => {
    const v = JSON.parse(read('../../../public/version.json'));
    expect(v.version).toBe('v7.8.8');
    expect(v.buildNumber).toBe(517);
    expect(v.releasedAt).toBe('2026-12-21T08:30:00.000Z');
    expect(v.changesMy).toHaveLength(3);
    expect(v.changesEn).toHaveLength(3);
    expect(v.changesMy[2]).toContain('စမ်းသပ်စစ်ဆေးမှု ရလဒ်');
    expect(v.changesEn[2]).toContain('Verification');
    expect(JSON.stringify(v).toLowerCase()).not.toContain('admin');
    expect(read('../../data/versionHistory.ts')).toContain('ရက်စွဲအဟောင်း စာရင်း မပျောက်တော့ပါ၊ လှုပ်ခါတင်ပြမှု အလုပ်လုပ်ပါပြီ');
    expect(read('../../data/versionHistory.ts')).toContain('မှတ်တမ်း ခေါင်းစဉ် ဒေါင်လိုက်');
    expect(read('../../data/versionHistory.ts')).toContain('Shared Wallet မှာ ဘယ်သူ ထည့်ထားလဲ');
    expect(read('../../data/versionHistory.ts')).toContain('စာရင်း ပို့တာ မပိတ်မိတော့ပါ');
    expect(read('../../data/versionHistory.ts')).toContain('ပိုက်ဆံအိတ် နာမည် ပြပါပြီ');
  });
});
