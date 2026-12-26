// [v7.8.0] Workspace IDs are backend-only (user, 2026-12-22):
// never shown to or asked from users. Sharing is per wallet by
// email from the Share button on each wallet card.
import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { CURRENT_APP_VERSION, CURRENT_BUILD_NUMBER, VERSION_HISTORY } from '../../data/versionHistory';
const normPath = (p: string) => p.replace(/\\/g, '/');
const read = (rel: string) => readFileSync(new URL(normPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const ACCOUNT = read('../../components/AccountModal.tsx');
const PREMIUM = read('../../components/PremiumModal.tsx');
describe('workspace ID hidden from users (v7.8.0)', () => {
  it('no Workspace ID display or input in the account modal', () => {
    expect(ACCOUNT).not.toContain('Workspace ID (');
    expect(ACCOUNT).not.toContain('Your Workspace ID');
    expect(ACCOUNT).not.toContain('workspaceInput');
    expect(ACCOUNT).not.toContain('handleSwitchWorkspace');
    expect(ACCOUNT).not.toContain('accountUuid');
  });
  it('one clear sharing line plus a Go to Wallets button', () => {
    expect(ACCOUNT).toContain('ပိုက်ဆံအိတ်ကို မျှဝေလိုပါက');
    expect(ACCOUNT).toContain('ပိုက်ဆံအိတ်များသို့ သွားမည်');
    expect(ACCOUNT).toContain('onClick={onNavigateToWallets}');
    // The three repeated explanations are gone.
    expect(ACCOUNT).not.toContain('ပူးပေါင်းအသုံးပြုသူများကို ပိုက်ဆံအိတ် တစ်ခုချင်းစီတွင် ကြည့်နိုင်ပါသည်');
    expect(ACCOUNT).not.toContain('ဤနေရာမှ တိုက်ရိုက် ထည့်၍မရပါ');
  });
  it('shared-with-you flow and account actions are preserved', () => {
    expect(ACCOUNT).toContain('သင့်ထံ မျှဝေထားသူများ');
    expect(ACCOUNT).toContain('switchWorkspace(ws.uid)');
    expect(ACCOUNT).toContain('switchWorkspace(null)');
    expect(ACCOUNT).toContain('Cloud ပေါ်သိမ်းမည်');
    expect(ACCOUNT).toContain('VPN');
    expect(ACCOUNT).toContain('အကောင့်ထွက်မည်');
  });
  it('no user-facing Workspace wording in Premium either', () => {
    expect(PREMIUM).not.toContain('Workspace Sharing');
  });
  it('version agreement 7.8.0 / build 509', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.8');
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    expect(VERSION_HISTORY[0].version).toBe('v7.8.8');
    expect(VERSION_HISTORY[12].version).toBe('v7.7.96');
  });
});
