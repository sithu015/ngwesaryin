import { describe, it, expect } from 'vitest';
import { readFileSync, existsSync } from 'fs';
import { join } from 'path';

// [v7.8.8] Server ops prechecks: host watchdog + backup freshness check.
// Paths normalized for Windows checkouts (backslash separators).
const root = process.cwd().split('\\').join('/');
const read = (rel: string) => readFileSync(join(root, rel), 'utf8');

describe('server ops prechecks (v7.8.8)', () => {
  it('watchdog probes localhost health and restarts after repeated failures', () => {
    const p = 'server/ops/watchdog.sh';
    expect(existsSync(join(root, p))).toBe(true);
    const src = read(p);
    expect(src).toContain('http://127.0.0.1:8790/health');
    expect(src).toContain('docker restart');
    expect(src).toContain('ngwesaryin-api');
    expect(src).toContain('FAIL_THRESHOLD:-3');
    expect(src).toContain('COOLDOWN_SECONDS');
  });

  it('backup-check verifies freshness, non-empty and gzip integrity', () => {
    const p = 'server/ops/backup-check.sh';
    expect(existsSync(join(root, p))).toBe(true);
    const src = read(p);
    expect(src).toContain('BACKUP_DIR');
    expect(src).toContain('MAX_AGE_HOURS:-26');
    expect(src).toContain('gzip -t');
  });

  it('ops scripts and runbook contain no secrets', () => {
    for (const p of ['server/ops/watchdog.sh', 'server/ops/backup-check.sh', 'server/ops/README.md']) {
      const src = read(p);
      expect(src).not.toMatch(/PGPASSWORD\s*=\s*\S+/);
      expect(src).not.toMatch(/password\s*[:=]\s*['"][^'"]+['"]/i);
      expect(src).not.toMatch(/Bearer\s+[A-Za-z0-9._-]{10,}/);
    }
  });

  it('runbook covers cron/systemd install, retention and restore test', () => {
    const src = read('server/ops/README.md');
    expect(src).toContain('crontab');
    expect(src).toContain('systemd');
    expect(src).toContain('pg_dump');
    expect(src).toContain('restore');
    // Docker marks unhealthy but never restarts — the gap watchdog fills.
    expect(src).toContain('unhealthy');
  });

  it('compose keeps restart policy and healthcheck the watchdog complements', () => {
    const src = read('server/docker-compose.yml');
    expect(src).toContain('restart: unless-stopped');
    expect(src).toContain('healthcheck:');
    expect(src).toContain('127.0.0.1:8790:8790');
  });
});
