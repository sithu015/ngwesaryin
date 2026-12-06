# NgweSarYin Local Full-Stack Development Clone (`~/Documents/ngwesaryin-dev`)

ဤ directory သည် Production (`www.ngwesaryin.cc.cd` / live Firebase) ကို လုံးဝ မထိခိုက်စေဘဲ Frontend, Cloudflare Pages Functions, Cron Worker, Firebase Auth နှင့် Firestore Database (Production မှ clone လုပ်ထားသော documents **2,942** ခု) အားလုံးကို စက်ထဲ၌ သီးခြား Development Test လုပ်နိုင်ရန် ပြင်ဆင်ထားသော စနစ်အပြည့်အစုံ ဖြစ်ပါသည်။

## ပါဝင်သည့် အစိတ်အပိုင်းများ
- **App Code (`src/`, `public/`, `functions/`, `workers/push-cron/`)**: `shinethit/ngwesaryin` `main` (`7fc0a63`) မှ အပြည့်အစုံ clone လုပ်ထားပြီး `dev/local-full-stack` branch ပေါ်တွင် Local Emulator integration ထည့်သွင်းထားပါသည်။
- **Database Snapshot (`.dev-db-snapshot/firestore-snapshot.json`)**: Production Firestore (`ai-studio-incomeexpensedeb-8b430923-ad0a-45a6-9f38-4c9cb02bcf7e`) မှ collection အားလုံးနှင့် user subcollection အားလုံး (documents `2,942` ခု) ကို recursive export လုပ်သိမ်းဆည်းထားပါသည်။
- **Persistent Emulator State (`.dev-emulator-data/`)**: Local Firebase Auth & Firestore Emulator ၏ data များကို run တိုင်း auto-import / auto-save (`--import` / `--export-on-exit`) လုပ်ပေးပါသည်။
- **Dev-Only Secrets (`.dev.vars`, `workers/push-cron/.dev.vars`, `.env.development.local`)**: Local testing အတွက် သီးသန့် VAPID keys, Passkey secret, Cron secret များ ထုတ်ပေးထားပြီး `.gitignore` တွင် ထည့်ထားပါသည်။

## စတင်အသုံးပြုပုံ (One-Command Full Stack)

```bash
cd ~/Documents/ngwesaryin-dev
./scripts/start-dev-stack.sh
```

- **App URL (Vite HMR + Pages Functions `/api/*`)**: `http://127.0.0.1:3000`
- **Cloudflare Pages Direct**: `http://127.0.0.1:8788`
- **Firebase Emulator UI (DB Browser)**: `http://127.0.0.1:4000`
- **Firestore Emulator**: `127.0.0.1:8181`
- **Auth Emulator**: `127.0.0.1:9099`

### Test Login Accounts
- Default Dev User: `dev@ngwesaryin.local` / `DevPassword123!` (`plan: premium`)
- Cloned Production Users: Snapshot ထဲမှ email များအားလုံးကို Local Auth Emulator ထဲသို့ password `DevPassword123!` ဖြင့် import လုပ်ပေးထားပါသည်။

### Database Reset (Snapshot မှ မူလအတိုင်း ပြန်စချင်လျှင်)
```bash
rm -rf ~/Documents/ngwesaryin-dev/.dev-emulator-data
./scripts/start-dev-stack.sh
```

### Automated Checks
```bash
export JAVA_HOME=/opt/homebrew/opt/openjdk
export PATH="$JAVA_HOME/bin:/opt/homebrew/bin:$PATH"
npm run typecheck
npm test
npm run test:rules
```
