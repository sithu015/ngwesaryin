# NgweSarYin server ops runbook (v7.8.8)

Host-side prechecks for the API server. These run **on the server host**
(cron or systemd timer), not inside the container and not in the client
app. No script here reads or contains a secret.

## Why

`server/docker-compose.yml` already sets `restart: unless-stopped` and a
healthcheck on `ngwesaryin-api` (and `ngwesaryin-redis`). That covers a
process that *exits* — Docker restarts it. It does **not** cover a
process that stays up but stops answering: Docker only marks such a
container `unhealthy`, it never restarts it. `watchdog.sh` fills that
gap. `backup-check.sh` covers the other classic silent failure: a
backup job that stopped producing fresh, valid dumps.

External health alerting (notifying a human when the public endpoint is
down) already exists outside this repo; these scripts deliberately do
not duplicate it. They act locally (restart) and fail loudly (exit
codes) so cron mail / the existing alert hook can surface problems.

## watchdog.sh

Probes `http://127.0.0.1:8790/health` (localhost only, as bound in
docker-compose). After **3 consecutive failures** it runs
`docker restart ngwesaryin-api`, with a **600s cooldown** between
restarts so a hard-down dependency cannot cause a restart loop. Every
probe failure, restart, and cooldown suppression is logged with a UTC
timestamp (stdout, plus `LOG_FILE` if set). Overlapping runs are
serialized with `flock` when available.

Exit codes: `0` healthy or restarted · `1` unhealthy below threshold or
cooldown-suppressed · `2` restart command failed.

Overrides: `HEALTH_URL`, `CONTAINER`, `FAIL_THRESHOLD`,
`COOLDOWN_SECONDS`, `STATE_DIR` (default `/var/tmp/ngwesaryin-watchdog`),
`LOG_FILE`, `CURL_MAX_TIME`.

## backup-check.sh

Verifies the newest `*.sql.gz` in `BACKUP_DIR` (default
`/var/backups/ngwesaryin`) exists, is **< 26h old** (a daily dump may be
up to 2h late before this alarms), is non-empty, and passes `gzip -t`.

Exit codes: `0` OK · `2` backup dir missing · `3` no backup file ·
`4` too old · `5` empty · `6` corrupt gzip.

Overrides: `BACKUP_DIR`, `BACKUP_GLOB`, `MAX_AGE_HOURS`.

## Install (pick cron OR systemd)

Copy the scripts to the host checkout, make them executable, and
schedule: watchdog every minute, backup-check hourly.

```sh
chmod +x server/ops/watchdog.sh server/ops/backup-check.sh
```

Cron (`crontab -e` on the host; adjust paths):

```cron
* * * * * /opt/ngwesaryin/server/ops/watchdog.sh >>/var/log/ngwesaryin-watchdog.log 2>&1
17 * * * * BACKUP_DIR=/var/backups/ngwesaryin /opt/ngwesaryin/server/ops/backup-check.sh >>/var/log/ngwesaryin-backup-check.log 2>&1
```

Systemd timer alternative (watchdog shown; same pattern for
backup-check with `OnCalendar=hourly`):

```ini
# /etc/systemd/system/ngwesaryin-watchdog.service
[Unit]
Description=NgweSarYin API watchdog
[Service]
Type=oneshot
ExecStart=/opt/ngwesaryin/server/ops/watchdog.sh

# /etc/systemd/system/ngwesaryin-watchdog.timer
[Unit]
Description=Run NgweSarYin API watchdog every minute
[Timer]
OnBootSec=2min
OnUnitActiveSec=1min
[Install]
WantedBy=timers.target
```

```sh
sudo systemctl daemon-reload
sudo systemctl enable --now ngwesaryin-watchdog.timer
```

Rotate `/var/log/ngwesaryin-*.log` with the host's usual logrotate
policy; the scripts append only.

## Daily backup (pg_dump) + retention

Run once a day from host cron. Credentials come from `~/.pgpass`
(mode 600) or the host's existing secret store — never put a password
in the crontab, a script, or this repo.

```cron
23 2 * * * mkdir -p /var/backups/ngwesaryin && pg_dump -h 127.0.0.1 -U <db-user> -d <db-name> | gzip > /var/backups/ngwesaryin/ngwesaryin-$(date +\%F).sql.gz.tmp && mv /var/backups/ngwesaryin/ngwesaryin-$(date +\%F).sql.gz.tmp /var/backups/ngwesaryin/ngwesaryin-$(date +\%F).sql.gz
```

Write to `.tmp` and rename, so `backup-check.sh` never sees a
half-written dump as the "latest backup". Retention: keep 14 daily
dumps (adjust to host disk), deleting only this app's own pattern:

```cron
41 2 * * * find /var/backups/ngwesaryin -maxdepth 1 -name 'ngwesaryin-*.sql.gz' -mtime +14 -delete
```

`backup-check.sh` (hourly, above) is the alarm if this job silently
stops: newest dump older than 26h, empty, or corrupt → non-zero exit.

## Monthly restore test

A backup that has never been restored is a hope, not a backup. Once a
month, restore the newest dump into a scratch database (never over
production) and sanity-check row counts:

```sh
createdb -h 127.0.0.1 -U <db-user> ngwesaryin_restore_test
gzip -dc /var/backups/ngwesaryin/<latest>.sql.gz | psql -h 127.0.0.1 -U <db-user> -d ngwesaryin_restore_test
psql -h 127.0.0.1 -U <db-user> -d ngwesaryin_restore_test -c "select count(*) from accounts;"
dropdb -h 127.0.0.1 -U <db-user> ngwesaryin_restore_test
```

Record the date and result wherever server changes are tracked. If the
restore fails, treat it as an incident: fix the dump job first, then
re-test, before trusting the next backup.

## Quick manual checks

```sh
curl -fsS http://127.0.0.1:8790/health
docker ps --filter name=ngwesaryin-api   # STATUS shows (healthy)
BACKUP_DIR=/var/backups/ngwesaryin server/ops/backup-check.sh; echo "exit=$?"
```
