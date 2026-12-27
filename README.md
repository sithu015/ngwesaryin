# NgweSarYin

NgweSarYin v7.7.5 (build 419) is a personal finance PWA. The production ledger is PostgreSQL, reached through the first-party `/api/v2` API. Firestore remains available as the legacy engine when `VITE_DB_ENGINE=firestore`.

## Architecture

| Layer | Role |
| --- | --- |
| `src/` | React 19 + Vite client. Wallet balances and month totals are summed in integer minor units (`src/utils/moneyMinor.ts`) so decimal amounts do not drift. |
| `functions/` | Cloudflare Pages Functions. `/api/v2/*` is proxied to the database API. Production hosts go to `ngwe-prod-api`; other hosts go to `ngwe-api`. |
| `server/` | Hono API. Auth, the double-entry ledger, and `/api/v2` routes. Amounts are PostgreSQL `NUMERIC(19,4)`. |
| `server/sql/` | Schema and migrations `001` through `004`. |
| `workers/push-cron/` | Scheduled worker that calls the push cron endpoint when `PUSH_CRON_SECRET` is set. |
| Firestore | Legacy sync engine. Security rules stay in `firestore.rules` and are still tested. |

Production, preview, staging, and local hosts use PostgreSQL unless `VITE_DB_ENGINE=firestore`. See `src/lib/dbEngine.ts`.

## Prerequisites

- Node.js 22
- PostgreSQL 16 and Redis, for the API and server tests
- Java 21, for the Firestore rules emulator

## Frontend

```bash
npm ci
npm run dev
```

The dev server listens on port 3000. Copy any client overrides into `.env.local`. `VITE_DB_ENGINE=postgres` selects the PostgreSQL engine; `VITE_DB_ENGINE=firestore` selects the legacy engine.

## PostgreSQL API

```bash
cd server
npm ci
export DATABASE_URL=postgresql://USER:PASSWORD@127.0.0.1:5432/ngwe
export REDIS_URL=redis://127.0.0.1:6379
export ED25519_PRIVATE_KEY_B64=...   # base64 of a PKCS8 PEM
export ED25519_PUBLIC_KEY_B64=...    # base64 of an SPKI PEM
export KEK_V1_HEX=...                # 64 hex characters
export BLIND_INDEX_PEPPER_HEX=...    # 64 hex characters
bash scripts/ci-setup.sh
npm run dev
```

The API listens on port 8790 by default. Routes are mounted at `/` and at `/api/v2`. `GET /health` checks PostgreSQL and Redis.

Apply migrations in order: `001_ngwesaryin_enterprise_schema.sql`, `002_supabase_identity_provider.sql`, `003_v772_parity.sql`, `004_debt_fields_parity.sql`, `005_least_privilege_rls.sql`. `scripts/ci-setup.sh` creates the `anon` and `authenticated` roles when they are missing, then applies those files.

## Tests

```bash
npm run typecheck
npm test
npm run test:rules
npm run build

cd server
npx tsc -p tsconfig.json --noEmit
npm test

npx tsc -p ../functions/tsconfig.json --noEmit
npx tsc -p ../workers/push-cron/tsconfig.json --noEmit
```

`npm test` runs the client suite plus the functions and worker tests. Server tests need `DATABASE_URL` and Redis. If those variables are unset, the server test setup uses the local database `ngwe_ci_main`.

GitHub Actions runs the frontend typecheck, unit tests, and build; the Firestore rules suite; and the server, functions, and worker typechecks and tests on every push and pull request to `main`.

## Logic guide

`NGWESARYIN-LOGIC-GUIDE.md` describes the PostgreSQL `/api/v2` path as the primary engine and marks Firestore as the legacy engine.
