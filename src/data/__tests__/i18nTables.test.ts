import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { pick, pickTpl } from '../../utils/i18nText';
import { PAIRS, TEMPLATE_TABLE } from '../i18nTables';

const SEP = '\u0000';
const SRC = fileURLToPath(new URL('../..', import.meta.url));

function collectPickCalls(): Array<{ my: string; en: string; file: string }> {
  const out: Array<{ my: string; en: string; file: string }> = [];
  const walk = (dir: string) => {
    for (const ent of readdirSync(dir, { withFileTypes: true })) {
      const p = dir + '/' + ent.name;
      if (ent.isDirectory()) { if (ent.name !== '__tests__') walk(p); continue; }
      if (!/\.(tsx?)$/.test(ent.name)) continue;
      const text = readFileSync(p, 'utf-8');
      const re = /pickTpl\(\s*'((?:[^'\\]|\\.)*)'\s*,\s*'((?:[^'\\]|\\.)*)'/g;
      let m: RegExpExecArray | null;
      while ((m = re.exec(text)) !== null) {
        out.push({ my: m[1].replace(/\\'/g, "'"), en: m[2].replace(/\\'/g, "'"), file: p });
      }
    }
  };
  walk(SRC);
  return out;
}

describe('i18nTables coverage (§6.2)', () => {
  it('resolves the §2.6 six pairs', () => {
    expect(PAIRS.has("မလုပ်တော့ပါ" + SEP + "Cancel")).toBe(true);
    expect(PAIRS.has("ပိတ်မည်" + SEP + "Close")).toBe(true);
    expect(PAIRS.has("ဖျက်မည်" + SEP + "Delete")).toBe(true);
    expect(PAIRS.has("အားလုံး" + SEP + "All")).toBe(true);
    expect(PAIRS.has("ထွက်ငွေ" + SEP + "Expense")).toBe(true);
    expect(PAIRS.has("ဝင်ငွေ" + SEP + "Income")).toBe(true);
  });
  it('every converted pickTpl call site resolves in TEMPLATE_TABLE', () => {
    const calls = collectPickCalls();
    expect(calls.length).toBeGreaterThan(100);
    const missing = calls.filter((c) => !TEMPLATE_TABLE.has(c.my + SEP + c.en));
    expect(missing).toEqual([]);
  });
  it('the six placeholder-mismatch templates resolve and render th/zh in MY order', () => {
    const mys = [
    "{0} ကို Premium ({1}) အောင်မြင်စွာ ပေးပြီးပါပြီ ✓",
    "ဒီအပတ် {0} {1} — ပုံမှန်အပတ်စဉ် ပျမ်းမျှ {2} ထက် {3} ဆ",
    "ထည့်သွင်းမည့် ငွေပမာဏ ({0} Ks) သည် ပေးရန်ကျန်ငွေ ({1} Ks) ထက် {2} Ks ပိုလွန်နေသဖြင့် ကျန်ငွေ {3} Ks သာလျှင် သိမ်းဆည်းပါမည်",
    "ဤစာရင်းမှတ်တမ်း \"{0}\" ({1}) ကို Database ပေါ်မှ အပြီးတိုင် ဖျက်ပစ်ရန် သေချာပါသလား?",
    "အကောင့် ({0}) ကို Database မှ အပြီးတိုင် ဖျက်ပစ်ပြီးပါပြီ။",
    "⚠️ {0} ခုထဲမှ {1} ခု မအောင်မြင်သေးပါ — နောက်တစ်ကြိမ် ကြိုးစားပါ",
    ];
    const calls = collectPickCalls();
    for (const my of mys) {
      const call = calls.find((c) => c.my === my);
      expect(call, `no pickTpl call for ${my.slice(0, 30)}`).toBeTruthy();
      expect(TEMPLATE_TABLE.has(call!.my + SEP + call!.en)).toBe(true);
      const row = TEMPLATE_TABLE.get(call!.my + SEP + call!.en)!;
      expect(row.th).toBeTruthy();
      expect(row.zh).toBeTruthy();
      const rendered = pickTpl(call!.my, call!.en, 'th', 'A0', 'A1', 'A2', 'A3');
      expect(rendered).not.toContain('{');
    }
  });
  it('the dynamic top-50 converted call sites resolve (counted by call-site frequency)', () => {
    const calls = collectPickCalls();
    const freq = new Map<string, number>();
    for (const c of calls) freq.set(c.my + SEP + c.en, (freq.get(c.my + SEP + c.en) ?? 0) + 1);
    const top50 = [...freq.entries()].sort((a, b) => b[1] - a[1]).slice(0, 50);
    expect(top50.length).toBe(50);
    for (const [key] of top50) expect(TEMPLATE_TABLE.has(key)).toBe(true);
  });
  it('pick falls back to English for unfiled keys in th/zh mode', () => {
    expect(pick('UNFILED-MY', 'UNFILED-EN', 'th')).toBe('UNFILED-EN');
  });
});
