// [v7.6.75 Worker D] Source-text assertions (the repo pattern —
// vitest node env, no test renderer; runtime behaviour is proven by
// the CDP harness). No filesystem-path comparisons anywhere in this
// file (Windows lesson: never compare paths without separator
// normalisation + a backslash-path case — so none are compared).
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';

const APP_SRC = readFileSync(new URL('../../App.tsx', import.meta.url), 'utf8');
const SHOPS_SRC = readFileSync(
  new URL('../../components/ShopsView.tsx', import.meta.url),
  'utf8'
);
const DATA_SRC = readFileSync(
  new URL('../../components/DataManagementView.tsx', import.meta.url),
  'utf8'
);
const SIDEBAR_SRC = readFileSync(
  new URL('../../components/Sidebar.tsx', import.meta.url),
  'utf8'
);
const ACCOUNT_SRC = readFileSync(
  new URL('../../components/AccountModal.tsx', import.meta.url),
  'utf8'
);
const PREMIUM_SRC = readFileSync(
  new URL('../../components/PremiumModal.tsx', import.meta.url),
  'utf8'
);
const UTIL_SRC = readFileSync(
  new URL('../shopDetailsReminders.ts', import.meta.url),
  'utf8'
);

function count(src: string, needle: string): number {
  return src.split(needle).length - 1;
}

describe('5-F1 Clear All Data typed confirmation', () => {
  it('handler coerces any non-boolean argument to false (event can never force)', () => {
    expect(APP_SRC).toContain("if (typeof force !== 'boolean') force = false;");
    expect(APP_SRC).toContain('const handleClearAllData = async (force = false)');
  });

  it('all four mounts (Dashboard, DataManagement, Settings, AccountModal) wrap the handler so no click event reaches force', () => {
    expect(count(APP_SRC, 'onClearAllData={() => handleClearAllData()}')).toBe(4);
    expect(APP_SRC).not.toContain('onClearAllData={handleClearAllData}');
  });

  it('DataManagementView wires the button through an arrow, not the bare reference', () => {
    expect(DATA_SRC).toContain('onClick={() => onClearAllData()}');
    expect(DATA_SRC).not.toContain('onClick={onClearAllData}');
  });

  it('confirmation wording and auto-backup behaviour are unchanged', () => {
    expect(APP_SRC).toContain('ဖျက်မည်');
    expect(APP_SRC).toContain('DELETE');
    expect(APP_SRC).toContain('predelete_');
    expect(APP_SRC).not.toContain('btn-plans-clear-all-data');
  });
});

describe('3-F3 needs-details badge landing', () => {
  it('util exposes the unresolved-reminder helper', () => {
    expect(UTIL_SRC).toContain('export function remindersStillNeedingDetails');
  });

  it('ShopsView surfaces reminder names with a Fill-now action in the filtered view', () => {
    expect(SHOPS_SRC).toContain('remindersStillNeedingDetails(shopDetailReminders');
    expect(SHOPS_SRC).toContain('data-testid="shop-detail-reminders"');
    expect(SHOPS_SRC).toContain('data-testid="reminder-fill-now"');
    expect(SHOPS_SRC).toContain('dispatchOpenShopForm(r.shopName)');
    expect(SHOPS_SRC).toContain(
      "showNeedsDetailsOnly && searchMode === 'shop' && pendingDetailReminders.length > 0"
    );
  });
});

describe('6-F1 guest labelled Guest, not Free', () => {
  it('Sidebar shows a Guest badge for guests, Free only for signed-in free', () => {
    expect(SIDEBAR_SRC).toContain("{pick('ဧည့်သည်', 'Guest', lang)}");
    expect(SIDEBAR_SRC.indexOf('isGuest ?')).toBeLessThan(SIDEBAR_SRC.indexOf('VIP'));
    expect(SIDEBAR_SRC).toContain('Free');
  });

  it('AccountModal plan heading has a guest branch before the Free branch', () => {
    expect(ACCOUNT_SRC).toContain('ဧည့်သည် အကောင့်');
    expect(ACCOUNT_SRC).toContain('Guest Account');
    expect(ACCOUNT_SRC).toContain('Free Plan');
  });

  it('PremiumModal current-plan badge labels guests Guest', () => {
    expect(PREMIUM_SRC).toContain(": !user ? 'Guest' : 'Free Plan'");
  });
});

describe('6-F2 English strings in EN mode', () => {
  it('Plans Guest card has a lang-conditional account note', () => {
    const plansSrc = readFileSync(new URL('../../components/PlansTab.tsx', import.meta.url), 'utf8');
    expect(plansSrc).toContain('No account needed');
    expect(plansSrc).toContain("'Account မလို'");
  });

  it('Premium modal copy buttons are lang-conditional on all three rows', () => {
    expect(PREMIUM_SRC).toContain('✓ Copied');
    expect(count(PREMIUM_SRC, "'ကူးမည်'")).toBe(3);
    expect(PREMIUM_SRC).not.toContain("? '✓ ကူးပြီး' : 'ကူးမည်'");
  });
});

describe('6-F3 Version Info row readable at 390px', () => {
  it('title and subtitle no longer truncate (Version Info block only)', () => {
    expect(ACCOUNT_SRC).toContain('Version History & Changelog');
    expect(ACCOUNT_SRC).toContain('Track all releases and system updates from day 1');
    const idx = ACCOUNT_SRC.indexOf('Version History & Changelog');
    const block = ACCOUNT_SRC.slice(idx - 400, idx + 500);
    expect(block).not.toContain('truncate');
    // Re-balanced row: text column takes a basis and the button
    // wraps below on narrow widths instead of squeezing the title.
    expect(ACCOUNT_SRC).toContain('flex flex-wrap items-center justify-between gap-3');
    expect(ACCOUNT_SRC).toContain('basis-60');
  });
});
