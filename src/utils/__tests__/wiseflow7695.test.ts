// [v7.6.95] WiseFlow explain + pace — version agreement and
// source pins. Source reads normalise CRLF and backslashes
// (Windows). Real-helper arithmetic lives in the four sibling
// 7695 test files; this file pins the wiring and the scope
// decisions from SPEC-7695.
import { describe, expect, it } from 'vitest';
import { readFileSync, readdirSync } from 'node:fs';
import {
  CURRENT_APP_VERSION,
  CURRENT_BUILD_NUMBER,
  VERSION_HISTORY,
} from '../../data/versionHistory';
import {
  CREEP_MIN_INCREASE_MMK,
  CREEP_PCT_THRESHOLD,
  LATE_NIGHT_SHARE_THRESHOLD,
  MIN_TIMED_RECORDS,
} from '../periodInsights';
import { ESSENTIAL_CATEGORY_IDS } from '../resilienceScore';

function normalizeTestPath(p: string): string {
  return p.replace(/\\/g, '/');
}

function readSrc(rel: string): string {
  return readFileSync(new URL(normalizeTestPath(rel), import.meta.url), 'utf8').replace(/\r\n/g, '\n');
}

const VERSION_JSON = JSON.parse(
  readFileSync(new URL('../../../public/version.json', import.meta.url), 'utf8'),
);

describe('version agreement (v7.6.97)', () => {
  it('constants, version.json and the top history entry agree, with one honest change and no Admin strings', () => {
    expect(CURRENT_APP_VERSION).toBe('v7.8.8');
    expect(CURRENT_BUILD_NUMBER).toBe(517);
    expect(VERSION_JSON.version).toBe('v7.8.8');
    expect(VERSION_JSON.buildNumber).toBe(517);
    // releasedAt is per-machine dynamic: presence + valid ISO only.
    expect(typeof VERSION_JSON.releasedAt).toBe('string');
    expect(VERSION_JSON.releasedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d+)?Z$/);
    expect(Number.isNaN(Date.parse(VERSION_JSON.releasedAt))).toBe(false);
    const top = VERSION_HISTORY[0];
    expect(top.version).toBe('v7.8.8');
    expect(top.buildNumber).toBe(517);
    expect(top.releaseDate).toBe('2026-12-26');
    expect(top.tag).toBe('fix');
    expect(top.changesMy).toEqual(VERSION_JSON.changesMy);
    expect(top.changesEn).toEqual(VERSION_JSON.changesEn);
    expect(top.changesMy).toHaveLength(3);
    expect(top.changesEn).toHaveLength(3);
    expect(top.changesMy.join(' ')).not.toContain('Admin');
    expect(top.changesEn.join(' ')).not.toContain('Admin');
    expect(top.changesMy[0].startsWith('ဘာကြောင့် ဖြစ်ရတာလဲ — စနစ်က ရပ်မသွားဘဲ အဖြေမပြန်တော့ရင် အလိုအလျောက် ပြန်မနှိုးနိုင်လို့ မှတ်တမ်းတွေ စောင့်နေရနိုင်ပြီး အရန်သိမ်းဆည်းမှု ပျက်နေတာကိုလည်း သတိမထားမိနိုင်ခဲ့ပါတယ်။')).toBe(true);
    expect(top.changesEn[0].startsWith('Root cause — if the system stayed up but stopped answering, it would not restart itself, so records could wait with no automatic recovery, and a stale safety copy could go unnoticed.')).toBe(true);
  });
  it('demotes the verbatim v7.6.96 entry second', () => {
    const second = VERSION_HISTORY[101];
    expect(second.version).toBe('v7.7.2');
    expect(second.buildNumber).toBe(416);
    expect(second.titleEn).toBe('Cleanup fixes — PIN, wallet-delete warning and the Back button');
    expect(second.changesMy).toHaveLength(8);
    const third = VERSION_HISTORY[102];
    expect(third.version).toBe('v7.7.1');
    expect(third.buildNumber).toBe(415);
    expect(third.titleEn).toBe('Data Sync made uniform — a deleted savings pot now disappears on every device');
  });
});

describe('thresholds + essentials (v7.6.95)', () => {
  it('states the creep and late-night thresholds from SPEC-7695', () => {
    expect(CREEP_PCT_THRESHOLD).toBe(20);
    expect(CREEP_MIN_INCREASE_MMK).toBe(10000);
    expect(LATE_NIGHT_SHARE_THRESHOLD).toBe(0.25);
    expect(MIN_TIMED_RECORDS).toBe(3);
  });
  it('defines exactly the four essentials categories', () => {
    expect([...ESSENTIAL_CATEGORY_IDS]).toEqual([
      'cat_food',
      'cat_utilities',
      'cat_health',
      'cat_transport',
    ]);
  });
});

describe('wiring pins (v7.6.95)', () => {
  it('AnalyticsView mounts the three explain cards in Reports and passes affordability inputs to Budget', () => {
    const src = readSrc('../../components/AnalyticsView.tsx');
    expect(src).toContain('PeriodSummaryCard');
    expect(src).toContain('ResilienceScoreCard');
    expect(src).toContain('SpendingPatternCard');
    expect(src).toContain('requiredThisCycle');
    expect(src).toContain('safeToSpend');
    expect(src).toContain('debts={scopedActiveDebts}');
    expect(src).toContain('scopedWalletBalance={totalWalletBalance}');
    expect(src).toContain('previousBounds(statementBounds)');
    // Financial Health removed v7.7.38.
    expect(src).not.toContain('FinancialHealthCard');
    expect(src).not.toContain('FinancialHealthModal');
  });
  it('BudgetAnalyticsView renders the pace line and the affordability card', () => {
    const src = readSrc('../../components/BudgetAnalyticsView.tsx');
    expect(src).toContain('budgetPace(spent, limitMMK, windowStart, windowEnd, todayStr)');
    expect(src).toContain('AffordabilityCard');
    expect(src).toContain('todayBudgetFigures');
    expect(src).toContain('windowStart: window.start');
    expect(src).toContain('debts?: Debt[]');
    expect(src).toContain('scopedWalletBalance?: number');
  });
  it('requiredThisCycle and safeToSpend are each defined once and reused, never duplicated', () => {
    const aff = readSrc('../affordability.ts');
    expect(aff.split('export function requiredThisCycle').length - 1).toBe(1);
    expect(aff.split('export function safeToSpend').length - 1).toBe(1);
    for (const rel of ['../../components/AnalyticsView.tsx', '../../components/BudgetAnalyticsView.tsx']) {
      const src = readSrc(rel);
      expect(src).not.toContain('function requiredThisCycle(');
      expect(src).not.toContain('function safeToSpend(');
    }
  });
  it('new components use textOf (EN fallback in th/zh) and never pickTpl', () => {
    for (const rel of [
      '../../components/PeriodSummaryCard.tsx',
      '../../components/ResilienceScoreCard.tsx',
      '../../components/SpendingPatternCard.tsx',
      '../../components/AffordabilityCard.tsx',
    ]) {
      const src = readSrc(rel);
      expect(src).toContain('textOf');
      expect(src).not.toContain('pickTpl(');
      expect(src).not.toContain('pick(');
    }
  });
  it('no receipt/OCR/push code anywhere in the new files', () => {
    for (const rel of [
      '../budgetPace.ts',
      '../affordability.ts',
      '../resilienceScore.ts',
      '../periodInsights.ts',
      '../../components/PeriodSummaryCard.tsx',
      '../../components/ResilienceScoreCard.tsx',
      '../../components/SpendingPatternCard.tsx',
      '../../components/AffordabilityCard.tsx',
    ]) {
      const src = readSrc(rel);
      expect(src).not.toMatch(/OCR|VAPID|pushSubscription|receiptUrl|serviceWorker/i);
    }
  });
  it('i18nTables.ts carries the 7.6.95 strings since Phase 4 coverage (th/zh, no EN fallback)', () => {
    const src = readSrc('../../data/i18nTables.ts');
    expect(src).toContain('Resilience Score, Period Summary');
    expect(src).toContain('Can I Afford This?');
  });
  it('forbidden icon/auth/sync files carry no 7.6.95 marker', () => {
    for (const rel of [
      '../../components/CategoryIcon.tsx',
      '../../utils/categoryPictures.ts',
      '../../components/iconsroom/registry.ts',
      '../../components/CategoryPickerModal.tsx',
      '../../components/iconsroom/AnimatedPickerSection.tsx',
    ]) {
      expect(readSrc(rel)).not.toContain('7.6.95');
    }
  });
  it('no "sticker" string anywhere in src outside test assertion strings', () => {
    const srcRoot = new URL('../..', import.meta.url);
    const hits: string[] = [];
    const walk = (dir: URL) => {
      for (const ent of readdirSync(dir, { withFileTypes: true })) {
        const p = new URL(normalizeTestPath(ent.name), dir.href.endsWith('/') ? dir : new URL(dir.href + '/'));
        if (ent.isDirectory()) {
          if (ent.name !== '__tests__') walk(p);
          continue;
        }
        if (!/\.(tsx?)$/.test(ent.name)) continue;
        const text = readFileSync(p, 'utf8');
        if (text.toLowerCase().includes('sticker')) hits.push(ent.name);
      }
    };
    walk(srcRoot);
    expect(hits).toEqual([]);
  });
});

describe('Windows path handling (v7.6.95)', () => {
  it('normalizes backslashes to forward slashes', () => {
    expect(normalizeTestPath('a\\b\\c.tsx')).toBe('a/b/c.tsx');
    expect(normalizeTestPath('a/b\\c/d')).toBe('a/b/c/d');
  });
  it('reads the same source through a backslash path', () => {
    const forward = readSrc('../../components/AnalyticsView.tsx');
    const backslash = readSrc('..\\..\\components\\AnalyticsView.tsx');
    expect(backslash).toBe(forward);
    expect(forward).not.toContain('\r');
  });
});
