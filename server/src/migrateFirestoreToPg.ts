import fs from 'node:fs';
import { createSign, randomUUID } from 'node:crypto';
import { getConfig } from './config.js';
import {
  computeMerkleRoot,
  deriveBlindIndex,
  sha256Hex,
  signPayloadEd25519,
  toNumeric4,
} from './crypto/envelope.js';
import {
  appendAuditLog,
  encryptSensitiveText,
  getOrCreateOwnerDek,
  withTenantTx,
} from './db.js';
import { postJournalEntryInTx } from './routes/ledger.js';

function fromFsValue(v: any): any {
  if (!v || typeof v !== 'object') return v;
  if ('nullValue' in v) return null;
  if ('booleanValue' in v) return Boolean(v.booleanValue);
  if ('integerValue' in v) return Number(v.integerValue);
  if ('doubleValue' in v) return Number(v.doubleValue);
  if ('timestampValue' in v) return v.timestampValue;
  if ('stringValue' in v) return String(v.stringValue);
  if ('bytesValue' in v) return v.bytesValue;
  if ('arrayValue' in v) return (v.arrayValue?.values || []).map(fromFsValue);
  if ('mapValue' in v) {
    const out: Record<string, any> = {};
    for (const [k, val] of Object.entries(v.mapValue?.fields || {})) {
      out[k] = fromFsValue(val);
    }
    return out;
  }
  return v;
}

function docToObject(doc: any): Record<string, any> {
  const out: Record<string, any> = { _docId: doc.name.split('/').pop() };
  for (const [k, v] of Object.entries(doc.fields || {})) {
    out[k] = fromFsValue(v);
  }
  return out;
}

async function getGoogleAccessToken(sa: any): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  const b64 = (obj: any) => Buffer.from(JSON.stringify(obj)).toString('base64url');
  const unsigned =
    b64({ alg: 'RS256', typ: 'JWT' }) +
    '.' +
    b64({
      iss: sa.client_email,
      scope: 'https://www.googleapis.com/auth/datastore https://www.googleapis.com/auth/identitytoolkit',
      aud: sa.token_uri,
      iat: now,
      exp: now + 3600,
    });
  const sig = createSign('RSA-SHA256').update(unsigned).sign(sa.private_key).toString('base64url');
  const res = await fetch(sa.token_uri, {
    method: 'POST',
    headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion: `${unsigned}.${sig}`,
    }),
  });
  const json = (await res.json()) as { access_token?: string };
  if (!json.access_token) throw new Error('Failed to obtain Google OAuth access token');
  return json.access_token;
}

async function listAllDocs(baseUrl: string, token: string, collectionPath: string): Promise<Record<string, any>[]> {
  const out: Record<string, any>[] = [];
  let pageToken = '';
  do {
    const url = `${baseUrl}/${collectionPath}?pageSize=300${pageToken ? `&pageToken=${encodeURIComponent(pageToken)}` : ''}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}` } });
    if (!res.ok) break;
    const json = (await res.json()) as { documents?: any[]; nextPageToken?: string };
    for (const d of json.documents || []) out.push(docToObject(d));
    pageToken = json.nextPageToken || '';
  } while (pageToken);
  return out;
}

async function main() {
  const cfg = getConfig();
  const saPath = process.env.FIREBASE_SA_JSON_PATH || '/tmp/ngwe-dev-sa.json';
  const sa = JSON.parse(fs.readFileSync(saPath, 'utf8'));
  const token = await getGoogleAccessToken(sa);
  const baseUrl = `https://firestore.googleapis.com/v1/projects/${sa.project_id}/databases/(default)/documents`;

  const authRes = await fetch(
    `https://identitytoolkit.googleapis.com/v1/projects/${sa.project_id}/accounts:batchGet?maxResults=100`,
    { headers: { Authorization: `Bearer ${token}` } },
  );
  const authUsersJson = (await authRes.json()) as { users?: any[] };
  const authUsersByUid = new Map<string, any>();
  for (const au of authUsersJson.users || []) authUsersByUid.set(au.localId, au);

  const adminDocs = await listAllDocs(baseUrl, token, 'admins');
  const adminUids = new Set(adminDocs.map((a) => String(a._docId)));
  const passkeyIndexDocs = await listAllDocs(baseUrl, token, 'passkeyIndex');
  const passkeyIndexByCredId = new Map<string, any>();
  for (const p of passkeyIndexDocs) passkeyIndexByCredId.set(String(p.credId || p._docId), p);

  const userDocs = await listAllDocs(baseUrl, token, 'users');
  const sharedWalletDocs = await listAllDocs(baseUrl, token, 'sharedWallets');
  const publicUnits = await listAllDocs(baseUrl, token, 'public_units');
  const publicShops = await listAllDocs(baseUrl, token, 'public_shops');
  const visitors = await listAllDocs(baseUrl, token, 'visitors');
  const feedbacks = await listAllDocs(baseUrl, token, 'feedbacks');
  const activationCodes = await listAllDocs(baseUrl, token, 'activationCodes');
  const systemMessages = await listAllDocs(baseUrl, token, 'systemMessages');

  console.log(`[migrate] Starting Firestore -> PostgreSQL migration: users=${userDocs.length}, sharedWallets=${sharedWalletDocs.length}`);

  const stats: Record<string, number> = {
    accounts: 0,
    wallets: 0,
    categories: 0,
    budgets: 0,
    journal_entries: 0,
    debts: 0,
    debt_repayments: 0,
    savings_pots: 0,
    shops: 0,
    vehicles: 0,
    fuel_logs: 0,
    vehicle_maintenance: 0,
    tire_pressure_logs: 0,
    passkeys: 0,
    push_subscriptions: 0,
    shared_workspaces: 0,
  };

  for (const u of userDocs) {
    const uid = String(u.userId || u._docId);
    const au = authUsersByUid.get(uid);
    const rawEmail = String(u.email || au?.email || '').trim().toLowerCase();
    const emailBlind = rawEmail ? deriveBlindIndex(rawEmail, cfg.blindIndexPepper) : `noemail_${uid}`;
    const isAdmin = adminUids.has(uid) || rawEmail === cfg.masterAdminEmail;

    await withTenantTx({ serviceBypass: true }, async (client) => {
      const uuidVal =
        u.accountUuid && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(String(u.accountUuid))
          ? String(u.accountUuid)
          : randomUUID();

      await client.query(
        `INSERT INTO public.accounts (
           id, account_uuid, email_blind_idx, email_verified, plan,
           premium_activated_at, premium_months, premium_expires_at, premium_code_used,
           trial_claimed, daily_spending_limit, monthly_savings_target, is_admin, status, created_at
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
         ON CONFLICT (id) DO UPDATE
           SET plan = EXCLUDED.plan,
               premium_expires_at = COALESCE(EXCLUDED.premium_expires_at, public.accounts.premium_expires_at),
               daily_spending_limit = EXCLUDED.daily_spending_limit,
               is_admin = EXCLUDED.is_admin,
               updated_at = now()`,
        [
          uid,
          uuidVal,
          emailBlind,
          Boolean(au?.emailVerified ?? true),
          u.plan === 'premium' ? 'premium' : 'free',
          u.premiumActivatedAt ? new Date(u.premiumActivatedAt).toISOString() : null,
          u.premiumMonths ? Number(u.premiumMonths) : null,
          u.premiumExpiresAt ? new Date(u.premiumExpiresAt).toISOString() : null,
          u.premiumCodeUsed || null,
          Boolean(u.trialClaimed),
          toNumeric4(u.dailySpendingLimit ?? 20000),
          toNumeric4(u.savingsTargetDefault ?? 0),
          isAdmin,
          u.accountStatus === 'pending_deletion' ? 'pending_deletion' : 'active',
          u.createdAt ? new Date(u.createdAt).toISOString() : new Date().toISOString(),
        ],
      );

      const dek = await getOrCreateOwnerDek(client, uid);
      const emailEnc = encryptSensitiveText(dek, rawEmail, true);
      const nameEnc = encryptSensitiveText(dek, String(u.displayName || au?.displayName || 'User'));
      const photoEnc = encryptSensitiveText(dek, String(u.photoURL || au?.photoUrl || ''));
      await client.query(
        `UPDATE public.accounts
            SET email_enc = $2, email_iv_tag = $3,
                display_name_enc = $4, display_name_iv_tag = $5,
                photo_url_enc = $6, photo_url_iv_tag = $7
          WHERE id = $1`,
        [uid, emailEnc.enc, emailEnc.ivTag, nameEnc.enc, nameEnc.ivTag, photoEnc.enc, photoEnc.ivTag],
      );

      if (au?.providerUserInfo) {
        for (const pi of au.providerUserInfo) {
          const prov = pi.providerId === 'google.com' ? 'google.com' : 'firebase_migrated';
          await client.query(
            `INSERT INTO public.user_identities (account_id, provider, provider_subject)
             VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
            [uid, prov, uid],
          );
        }
      }
      if (isAdmin) {
        await client.query(
          `INSERT INTO public.admins (account_id, email_blind_idx, role) VALUES ($1, $2, 'superadmin') ON CONFLICT DO NOTHING`,
          [uid, emailBlind],
        );
      }
      stats.accounts++;

      // Savings pots stored inside root user doc
      if (Array.isArray(u.savingsPots)) {
        for (const pot of u.savingsPots) {
          if (!pot?.id || !pot?.name) continue;
          await client.query(
            `INSERT INTO public.savings_pots (id, owner_id, name, target_amount, archived, created_at)
             VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
            [
              String(pot.id),
              uid,
              String(pot.name),
              toNumeric4(pot.targetAmount || 1),
              Boolean(pot.archived),
              pot.createdAt ? new Date(pot.createdAt).toISOString() : new Date().toISOString(),
            ],
          );
          stats.savings_pots++;
          for (const c of pot.contributions || []) {
            if (!c?.id) continue;
            const cNote = encryptSensitiveText(dek, c.note || '');
            await client.query(
              `INSERT INTO public.savings_contributions (
                 id, pot_id, owner_id, amount, direction, contrib_date, note_enc, note_iv_tag, wallet_id, transaction_id
               ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
              [
                String(c.id),
                String(pot.id),
                uid,
                toNumeric4(c.amount || 0),
                c.type === 'out' ? 'out' : 'in',
                String(c.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
                cNote.enc,
                cNote.ivTag,
                c.walletId || null,
                c.transactionId || null,
              ],
            );
          }
        }
      }

      // 1. Wallets
      const wallets = await listAllDocs(baseUrl, token, `users/${uid}/wallets`);
      const walletCurrencyMap = new Map<string, string>();
      for (const w of wallets) {
        const wid = String(w.id || w._docId);
        const curr = String(w.currency || 'MMK').toUpperCase().slice(0, 3);
        walletCurrencyMap.set(wid, curr);
        const acctEnc = encryptSensitiveText(dek, w.accountNumber || '');
        const initBal = Number(w.initialBalance ?? 0);
        // Set cached_balance = initial_balance initially; ledger_lines trigger increments on each tx!
        await client.query(
          `INSERT INTO public.wallets (
             id, owner_id, shared_workspace_id, name, name_en, name_th, name_zh,
             currency_code, exchange_rate, initial_balance, cached_balance,
             include_in_totals, is_default, is_shared, color, icon,
             hidden_category_ids, account_number_enc, account_number_iv_tag, last_edited_by
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$2)
           ON CONFLICT (owner_id, id) DO NOTHING`,
          [
            wid,
            uid,
            w.sharedDocId || null,
            String(w.name || wid),
            w.nameEn || w.name || wid,
            w.nameTh || null,
            w.nameZh || null,
            curr,
            Number(w.exchangeRate || 1),
            toNumeric4(initBal),
            toNumeric4(initBal),
            w.includeInTotals !== false,
            Boolean(w.isDefault),
            Boolean(w.sharedDocId),
            w.color || '#10b981',
            w.icon || 'Wallet',
            Array.isArray(w.hiddenCategoryIds) ? w.hiddenCategoryIds : [],
            acctEnc.enc,
            acctEnc.ivTag,
          ],
        );
        stats.wallets++;
      }

      // 2. Categories & Budgets
      const categories = await listAllDocs(baseUrl, token, `users/${uid}/categories`);
      for (const c of categories) {
        const cid = String(c.id || c._docId);
        await client.query(
          `INSERT INTO public.categories (id, owner_id, type, name, name_en, name_th, name_zh, icon, color, sub_categories, is_custom)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11) ON CONFLICT DO NOTHING`,
          [
            cid, uid, c.type === 'income' ? 'income' : 'expense',
            String(c.name || cid), c.nameEn || c.name || cid, c.nameTh || null, c.nameZh || null,
            String(c.icon || 'Tag'), String(c.color || '#64748b'),
            JSON.stringify(Array.isArray(c.subCategories) ? c.subCategories : []), Boolean(c.isCustom),
          ],
        );
        stats.categories++;
      }

      const budgets = await listAllDocs(baseUrl, token, `users/${uid}/budgets`);
      for (const b of budgets) {
        const bid = String(b.id || b.categoryId || b._docId);
        await client.query(
          `INSERT INTO public.budgets (id, owner_id, category_id, category_ids, calc_type, value, wallet_id, period, carry_over)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
          [
            bid, uid, String(b.categoryId || bid), Array.isArray(b.categoryIds) ? b.categoryIds : [],
            b.calcType === 'percentage' ? 'percentage' : 'fixed', toNumeric4(b.value || 0),
            String(b.walletId || 'all'), ['monthly', 'weekly', 'yearly'].includes(b.period) ? b.period : 'monthly',
            Boolean(b.carryOver),
          ],
        );
        stats.budgets++;
      }

      // 3. Transactions -> Balanced Double-Entry journal_entries + ledger_lines
      const txs = await listAllDocs(baseUrl, token, `users/${uid}/transactions`);
      for (const tx of txs) {
        const txId = String(tx.id || tx._docId);
        const walletId = String(tx.walletId || 'cash');
        // If wallet doesn't exist (legacy orphan), ensure fallback wallet row so FK/updates stay sound
        if (!walletCurrencyMap.has(walletId)) {
          walletCurrencyMap.set(walletId, 'MMK');
          await client.query(
            `INSERT INTO public.wallets (id, owner_id, name, name_en, currency_code, initial_balance, cached_balance)
             VALUES ($1,$2,$1,$1,'MMK',0,0) ON CONFLICT DO NOTHING`,
            [walletId, uid],
          );
        }
        const exists = await client.query(
          'SELECT id FROM public.journal_entries WHERE owner_id = $1 AND id = $2 LIMIT 1',
          [uid, txId],
        );
        if (exists.rows.length > 0) continue;

        await postJournalEntryInTx(client, {
          id: txId,
          ownerId: uid,
          actorId: uid,
          entryDate: String(tx.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
          type: tx.type === 'income' ? 'income' : 'expense',
          category: String(tx.category || 'cat_expense_other'),
          subCategoryId: tx.subCategoryId || null,
          walletId,
          currencyCode: walletCurrencyMap.get(walletId) || 'MMK',
          amount: Number(tx.amount || 0),
          quantity: tx.quantity != null ? Number(tx.quantity) : null,
          unit: tx.unit || null,
          unitPrice: tx.unitPrice != null ? Number(tx.unitPrice) : null,
          splits: Array.isArray(tx.splits) ? tx.splits : [],
          items: Array.isArray(tx.items) ? tx.items : [],
          note: tx.note || '',
          receiptUrl: tx.receiptUrl || null,
          transferPairId: tx.transferPairId || null,
          transferDirection: tx.transferDirection || null,
          debtId: tx.debtId || null,
          savingsPotId: tx.savingsPotId || null,
          vehicleId: tx.vehicleId || null,
          fuelLogId: tx.fuelLogId || null,
          maintenanceId: tx.maintenanceId || null,
          tireLogId: tx.tireLogId || null,
          isTransfer: Boolean(tx.isTransfer),
          isReconcile: Boolean(tx.category === 'cat_reconcile'),
          entryTimestampMs: Number(tx.updatedAt || tx.createdAt || Date.now()),
        });
        stats.journal_entries++;
      }

      // 4. Debts & Repayments
      const debts = await listAllDocs(baseUrl, token, `users/${uid}/debts`);
      for (const d of debts) {
        const did = String(d.id || d._docId);
        const personEnc = encryptSensitiveText(dek, String(d.personName || 'Unknown'), true);
        const dNote = encryptSensitiveText(dek, String(d.note || ''));
        await client.query(
          `INSERT INTO public.debts (
             id, owner_id, type, person_name_enc, person_name_iv_tag, person_blind_idx,
             currency_code, total_amount, paid_amount, start_date, due_date, note_enc, note_iv_tag, wallet_id, status
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15) ON CONFLICT DO NOTHING`,
          [
            did, uid, d.type === 'lent' ? 'lent' : 'borrowed',
            personEnc.enc, personEnc.ivTag, personEnc.blindIdx,
            String(d.currency || 'MMK').toUpperCase().slice(0, 3),
            toNumeric4(d.totalAmount || 0), toNumeric4(d.paidAmount || 0),
            String(d.startDate || new Date().toISOString().slice(0, 10)).slice(0, 10),
            d.dueDate ? String(d.dueDate).slice(0, 10) : null,
            dNote.enc, dNote.ivTag, d.walletId || null, d.status === 'settled' ? 'settled' : 'pending',
          ],
        );
        stats.debts++;
        for (const r of d.repayments || []) {
          if (!r?.id) continue;
          const rNote = encryptSensitiveText(dek, r.note || '');
          await client.query(
            `INSERT INTO public.debt_repayments (id, debt_id, owner_id, amount, repayment_date, wallet_id, note_enc, note_iv_tag)
             VALUES ($1,$2,$3,$4,$5,$6,$7,$8) ON CONFLICT DO NOTHING`,
            [
              String(r.id), did, uid, toNumeric4(r.amount || 0),
              String(r.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
              r.walletId || null, rNote.enc, rNote.ivTag,
            ],
          );
          stats.debt_repayments++;
        }
      }

      // 5. Shops, Vehicles, Fuel Logs, Maintenance, Tires
      const shops = await listAllDocs(baseUrl, token, `users/${uid}/shops`);
      for (const s of shops) {
        const sid = String(s.id || s._docId);
        const pEnc = encryptSensitiveText(dek, s.phone || '');
        const psEnc = encryptSensitiveText(dek, s.phones ? JSON.stringify(s.phones) : '');
        const aEnc = encryptSensitiveText(dek, s.address || '');
        const asEnc = encryptSensitiveText(dek, s.addresses ? JSON.stringify(s.addresses) : '');
        const kEnc = encryptSensitiveText(dek, s.kpayNumber || '');
        const gnEnc = encryptSensitiveText(dek, s.generalNotes || '');
        await client.query(
          `INSERT INTO public.shops (
             id, owner_id, name, name_en, phone_enc, phone_iv_tag, phones_enc, phones_iv_tag,
             address_enc, address_iv_tag, addresses_enc, addresses_iv_tag, kpay_enc, kpay_iv_tag,
             general_notes_enc, general_notes_iv_tag, state_region, township, city, ward, note,
             shop_category, custom_category, sub_category, latitude, longitude, items
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21,$22,$23,$24,$25,$26,$27)
           ON CONFLICT DO NOTHING`,
          [
            sid, uid, String(s.name || sid), s.nameEn || null,
            pEnc.enc, pEnc.ivTag, psEnc.enc, psEnc.ivTag,
            aEnc.enc, aEnc.ivTag, asEnc.enc, asEnc.ivTag,
            kEnc.enc, kEnc.ivTag, gnEnc.enc, gnEnc.ivTag,
            s.stateRegion || null, s.township || null, s.city || null, s.ward || null,
            s.note || null, s.shopCategory || null, s.customCategory || null, s.subCategory || null,
            s.latitude ?? null, s.longitude ?? null, JSON.stringify(Array.isArray(s.items) ? s.items : []),
          ],
        );
        stats.shops++;
      }

      const vehicles = await listAllDocs(baseUrl, token, `users/${uid}/vehicles`);
      for (const v of vehicles) {
        const vid = String(v.id || v._docId);
        const nEnc = encryptSensitiveText(dek, v.notes || '');
        const polEnc = encryptSensitiveText(dek, v.insurancePolicyNumber || '');
        await client.query(
          `INSERT INTO public.vehicles (
             id, owner_id, name, plate_number, type, fuel_type, current_odometer, odometer_unit,
             initial_odometer, tank_capacity, recommended_psi_front, recommended_psi_rear,
             wallet_id, color, notes_enc, notes_iv_tag, insurance_company, insurance_policy_enc,
             insurance_policy_iv_tag, insurance_expiry_date, is_active
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20,$21)
           ON CONFLICT DO NOTHING`,
          [
            vid, uid, String(v.name || vid), String(v.plateNumber || ''),
            ['car', 'motorcycle', 'truck', 'van', 'other'].includes(v.type) ? v.type : 'car',
            String(v.fuelType || 'Octane 92'), Number(v.currentOdometer || 0),
            v.odometerUnit === 'mi' ? 'mi' : 'km', v.initialOdometer ?? null, v.tankCapacity ?? null,
            v.recommendedTirePressureFront ?? null, v.recommendedTirePressureRear ?? null,
            v.walletId || null, v.color || null, nEnc.enc, nEnc.ivTag,
            v.insuranceCompany || null, polEnc.enc, polEnc.ivTag, v.insuranceExpiryDate || null, v.isActive !== false,
          ],
        );
        stats.vehicles++;
      }

      const fuelLogs = await listAllDocs(baseUrl, token, `users/${uid}/fuelLogs`);
      for (const f of fuelLogs) {
        const fid = String(f.id || f._docId);
        await client.query(
          `INSERT INTO public.fuel_logs (
             id, owner_id, vehicle_id, vehicle_name, log_date, odometer, liters, price_per_liter, total_cost,
             is_full_tank, fuel_type, gas_station, sync_to_expense, transaction_id, wallet_id, note,
             distance_since_last, fuel_efficiency, cost_per_distance
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19) ON CONFLICT DO NOTHING`,
          [
            fid, uid, String(f.vehicleId), f.vehicleName || null,
            String(f.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
            Number(f.odometer || 0), Number(f.liters || 0), Number(f.pricePerLiter || 0), toNumeric4(f.totalCost || 0),
            f.isFullTank !== false, String(f.fuelType || 'Octane 92'), f.gasStation || null,
            Boolean(f.syncToExpense), f.transactionId || null, f.walletId || null, f.note || null,
            f.distanceSinceLast ?? null, f.fuelEfficiency ?? null, f.costPerDistance ?? null,
          ],
        );
        stats.fuel_logs++;
      }

      const maintLogs = await listAllDocs(baseUrl, token, `users/${uid}/vehicleMaintenance`);
      for (const m of maintLogs) {
        const mid = String(m.id || m._docId);
        await client.query(
          `INSERT INTO public.vehicle_maintenance (
             id, owner_id, vehicle_id, vehicle_name, log_date, odometer, service_type, title, cost, labor_cost,
             spare_part_brand, workshop_name, expected_lifespan_km, expected_lifespan_days,
             last_replaced_date, last_replaced_odometer, sync_to_expense, transaction_id, wallet_id, note
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT DO NOTHING`,
          [
            mid, uid, String(m.vehicleId), m.vehicleName || null,
            String(m.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
            Number(m.odometer || 0), String(m.serviceType || 'other'), String(m.title || 'Service'),
            toNumeric4(m.cost || 0), m.laborCost != null ? toNumeric4(m.laborCost) : null,
            m.sparePartBrand || null, m.workshopName || null, m.expectedLifespanKm ?? null, m.expectedLifespanDays ?? null,
            m.lastReplacedDate || null, m.lastReplacedOdometer ?? null, Boolean(m.syncToExpense),
            m.transactionId || null, m.walletId || null, m.note || null,
          ],
        );
        stats.vehicle_maintenance++;
      }

      const tireLogs = await listAllDocs(baseUrl, token, `users/${uid}/tirePressureLogs`);
      for (const t of tireLogs) {
        const tid = String(t.id || t._docId);
        await client.query(
          `INSERT INTO public.tire_pressure_logs (
             id, owner_id, vehicle_id, vehicle_name, log_date, odometer,
             front_left_psi, front_right_psi, rear_left_psi, rear_right_psi, front_psi, rear_psi,
             tire_condition, service_place, cost, sync_to_expense, transaction_id, wallet_id, note, next_check_date
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18,$19,$20) ON CONFLICT DO NOTHING`,
          [
            tid, uid, String(t.vehicleId), t.vehicleName || null,
            String(t.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
            t.odometer ?? null, t.frontLeftPsi ?? null, t.frontRightPsi ?? null, t.rearLeftPsi ?? null, t.rearRightPsi ?? null,
            t.frontPsi ?? null, t.rearPsi ?? null, t.tireCondition || null, t.servicePlace || null,
            t.cost != null ? toNumeric4(t.cost) : null, Boolean(t.syncToExpense), t.transactionId || null,
            t.walletId || null, t.note || null, t.nextCheckDate || null,
          ],
        );
        stats.tire_pressure_logs++;
      }

      // 6. Passkeys & Push Subscriptions
      const passkeys = await listAllDocs(baseUrl, token, `users/${uid}/passkeys`);
      for (const pk of passkeys) {
        const credId = String(pk.credId || pk._docId);
        const idxDoc = passkeyIndexByCredId.get(credId);
        if (!idxDoc?.publicKeyBase64) continue;
        const hash = String(pk.credIdHash || idxDoc.credIdHash || sha256Hex(credId));
        await client.query(
          `INSERT INTO public.passkey_credentials (
             cred_id_hash, cred_id, owner_id, public_key_base64, counter, rp_id,
             device_label, credential_device_type, credential_backed_up, transports
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
          [
            hash, credId, uid, String(idxDoc.publicKeyBase64), Number(idxDoc.counter || 0),
            String(idxDoc.rpID || 'dev.ngwesaryin.cc.cd'), String(pk.deviceLabel || 'Passkey Device'),
            pk.credentialDeviceType || null, Boolean(pk.credentialBackedUp),
            Array.isArray(pk.transports) ? pk.transports : [],
          ],
        );
        stats.passkeys++;
      }

      const pushSubs = await listAllDocs(baseUrl, token, `users/${uid}/pushSubscriptions`);
      for (const ps of pushSubs) {
        if (!ps.endpoint || !ps.p256dh || !ps.auth) continue;
        await client.query(
          `INSERT INTO public.push_subscriptions (
             id, owner_id, endpoint, p256dh, auth, lang, device_label, utc_offset_minutes,
             daily_reminder_enabled, daily_reminder_hour, daily_reminder_minute, skip_if_logged_today
           ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) ON CONFLICT DO NOTHING`,
          [
            String(ps.id || ps._docId), uid, String(ps.endpoint), String(ps.p256dh), String(ps.auth),
            ps.lang === 'en' ? 'en' : 'my', ps.deviceLabel || 'Web Device', Number(ps.utcOffsetMinutes ?? 390),
            ps.dailyReminderEnabled !== false, Number(ps.dailyReminderHour ?? 21), Number(ps.dailyReminderMinute ?? 0),
            ps.skipIfLoggedToday !== false,
          ],
        );
        stats.push_subscriptions++;
      }

      const tombstones = await listAllDocs(baseUrl, token, `users/${uid}/tombstones`);
      for (const tb of tombstones) {
        await client.query(
          `INSERT INTO public.tombstones (id, owner_id, entity_type) VALUES ($1,$2,$3) ON CONFLICT DO NOTHING`,
          [String(tb.id || tb._docId), uid, String(tb.entityType || 'transactions')],
        );
      }
    });
  }

  // 7. Shared Wallets & Shared Transactions
  for (const sw of sharedWalletDocs) {
    const sharedDocId = String(sw._docId);
    const ownerUid = String(sw.ownerUid || sharedDocId.split('_wallet_')[0] || '');
    if (!ownerUid) continue;
    const rawWalletId = String(sw.id || (sharedDocId.includes('_wallet_') ? `wallet_${sharedDocId.split('_wallet_')[1]}` : sharedDocId));

    await withTenantTx({ serviceBypass: true }, async (client) => {
      const dek = await getOrCreateOwnerDek(client, ownerUid);
      const ownerEmailEnc = encryptSensitiveText(dek, String(sw.ownerEmail || ''), true);

      // Ensure backing wallet exists for shared workspace
      await client.query(
        `INSERT INTO public.wallets (
           id, owner_id, shared_workspace_id, name, name_en, currency_code, exchange_rate, initial_balance, cached_balance, is_shared, color, icon
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,0,0,true,$8,$9)
         ON CONFLICT (owner_id, id) DO UPDATE SET is_shared = true, shared_workspace_id = EXCLUDED.shared_workspace_id`,
        [
          rawWalletId, ownerUid, sharedDocId, String(sw.name || 'Shared Wallet'), sw.nameEn || sw.name || 'Shared Wallet',
          String(sw.currency || 'MMK').toUpperCase().slice(0, 3), Number(sw.exchangeRate || 1),
          sw.color || '#6366f1', sw.icon || 'Users',
        ],
      );

      await client.query(
        `INSERT INTO public.shared_workspaces (
           id, wallet_id, owner_id, owner_name, owner_email_enc, owner_email_iv_tag, owner_email_blind_idx,
           name, name_en, currency_code, exchange_rate, color, icon
         ) VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) ON CONFLICT (id) DO NOTHING`,
        [
          sharedDocId, rawWalletId, ownerUid, sw.ownerName || 'Owner',
          ownerEmailEnc.enc, ownerEmailEnc.ivTag, ownerEmailEnc.blindIdx,
          String(sw.name || 'Shared Wallet'), sw.nameEn || sw.name || 'Shared Wallet',
          String(sw.currency || 'MMK').toUpperCase().slice(0, 3), Number(sw.exchangeRate || 1),
          sw.color || '#6366f1', sw.icon || 'Users',
        ],
      );
      stats.shared_workspaces++;

      const perms = sw.collaboratorPermissions || {};
      for (const emailRaw of sw.sharedWith || []) {
        const em = String(emailRaw || '').trim().toLowerCase();
        if (!em) continue;
        const blind = deriveBlindIndex(em, cfg.blindIndexPepper);
        const enc = encryptSensitiveText(dek, em, true);
        const accMatch = await client.query<{ id: string }>('SELECT id FROM public.accounts WHERE email_blind_idx = $1', [blind]);
        await client.query(
          `INSERT INTO public.shared_workspace_members (
             shared_workspace_id, member_account_id, member_email_blind_idx, member_email_enc, member_email_iv_tag, role, permissions, joined_at
           ) VALUES ($1,$2,$3,$4,$5,'member',$6,$7) ON CONFLICT DO NOTHING`,
          [
            sharedDocId, accMatch.rows[0]?.id || null, blind, enc.enc, enc.ivTag,
            JSON.stringify(perms[em] || perms[emailRaw] || {}), accMatch.rows[0] ? new Date().toISOString() : null,
          ],
        );
      }

      const sharedTxs = await listAllDocs(baseUrl, token, `sharedWallets/${sharedDocId}/transactions`);
      for (const stx of sharedTxs) {
        const txId = String(stx.id || stx._docId);
        const exists = await client.query(
          'SELECT id FROM public.journal_entries WHERE owner_id = $1 AND id = $2 LIMIT 1',
          [ownerUid, txId],
        );
        if (exists.rows.length > 0) {
          // Ensure shared_workspace_id link is noted? Already migrated via user tx mirror; skip double counting!
          continue;
        }
        await postJournalEntryInTx(client, {
          id: txId,
          ownerId: ownerUid,
          actorId: String(stx.createdBy || ownerUid),
          sharedWorkspaceId: sharedDocId,
          entryDate: String(stx.date || new Date().toISOString().slice(0, 10)).slice(0, 10),
          type: stx.type === 'income' ? 'income' : 'expense',
          category: String(stx.category || 'cat_expense_other'),
          subCategoryId: stx.subCategoryId || null,
          walletId: rawWalletId,
          currencyCode: String(sw.currency || 'MMK').toUpperCase().slice(0, 3),
          amount: Number(stx.amount || 0),
          note: stx.note || '',
          entryTimestampMs: Number(stx.updatedAt || stx.createdAt || Date.now()),
        });
        stats.journal_entries++;
      }
    });
  }

  // 8. Global Catalogs + Merkle Anchor Batch
  await withTenantTx({ serviceBypass: true }, async (client) => {
    for (const u of publicUnits) {
      await client.query(
        `INSERT INTO public.public_units (id, value, added_by, added_by_uid) VALUES ($1,$2,$3,$4) ON CONFLICT DO NOTHING`,
        [String(u._docId), String(u.value || u._docId), u.addedBy || 'System', u.addedByUid || null],
      );
    }
    for (const ps of publicShops) {
      await client.query(
        `INSERT INTO public.public_shops (id, name, phone, city, address, items) VALUES ($1,$2,$3,$4,$5,$6) ON CONFLICT DO NOTHING`,
        [String(ps.id || ps._docId), String(ps.name || 'Shop'), ps.phone || '', ps.city || '', ps.address || '', JSON.stringify(ps.items || [])],
      );
    }
    for (const v of visitors) {
      await client.query(
        `INSERT INTO public.visitors (id, is_guest, owner_id, user_name, country, country_code, city, device, browser, visit_count)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10) ON CONFLICT DO NOTHING`,
        [
          String(v.id || v._docId), Boolean(v.isGuest), v.userId || null, v.userName || null,
          v.country || 'Myanmar', v.countryCode || 'MM', v.city || 'Yangon', v.device || 'desktop',
          v.browser || 'Unknown', Number(v.visitCount || 1),
        ],
      );
    }
    for (const fb of feedbacks) {
      await client.query(
        `INSERT INTO public.feedbacks (id, owner_id, user_name, user_plan, rating, category, comment, status, is_public)
         VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9) ON CONFLICT DO NOTHING`,
        [
          String(fb.id || fb._docId), fb.userId || null, String(fb.userName || 'User'), fb.userPlan || 'free',
          Number(fb.rating || 5), fb.category || 'general', String(fb.comment || ''), fb.status || 'pending', fb.isPublic !== false,
        ],
      );
    }
    for (const ac of activationCodes) {
      await client.query(
        `INSERT INTO public.activation_codes (code, months, is_used, used_by, created_by)
         VALUES ($1,$2,$3,$4,$5) ON CONFLICT DO NOTHING`,
        [String(ac.code || ac._docId), Number(ac.months || 1), Boolean(ac.isUsed), ac.usedBy || null, String(ac.createdBy || 'admin')],
      );
    }
    for (const sm of systemMessages) {
      await client.query(
        `INSERT INTO public.system_messages (id, title, content, type, is_marquee, is_active, author_email)
         VALUES ($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING`,
        [
          String(sm.id || sm._docId), String(sm.title || ''), String(sm.content || ''),
          sm.type || 'announcement', Boolean(sm.isMarquee), Boolean(sm.isActive), sm.authorEmail || null,
        ],
      );
    }

    // Anchor initial Ed25519 Merkle Root across all migrated journal entries!
    const allJe = await client.query<{ id: string; owner_id: string; entry_date: Date; amount: string; created_at: Date }>(
      'SELECT id, owner_id, entry_date, amount::text, created_at FROM public.journal_entries ORDER BY created_at ASC, id ASC',
    );
    if (allJe.rows.length > 0) {
      const leaves = allJe.rows.map((e) =>
        sha256Hex(`${e.owner_id}|${e.id}|${e.entry_date.toISOString().slice(0, 10)}|${e.amount}|${e.created_at.toISOString()}`),
      );
      const root = computeMerkleRoot(leaves);
      const today = new Date().toISOString().slice(0, 10);
      const sig = signPayloadEd25519(`NGWESARYIN_MERKLE_V1|global|${today}|${allJe.rows.length}|${root}`, cfg.ed25519PrivateKey);
      await client.query(
        `INSERT INTO public.merkle_batches (batch_date, owner_scope, entry_count, first_entry_created_at, last_entry_created_at, merkle_root, ed25519_signature, key_id, leaf_hashes)
         VALUES ($1, 'global', $2, $3, $4, $5, $6, $7, $8)`,
        [
          today, allJe.rows.length, allJe.rows[0].created_at.toISOString(), allJe.rows[allJe.rows.length - 1].created_at.toISOString(),
          root, sig, cfg.ed25519KeyId, JSON.stringify(leaves.slice(0, 500)),
        ],
      );
    }

    await appendAuditLog(client, {
      action: 'firestore_to_postgres_migration',
      result: 'success',
      detailSummary: JSON.stringify(stats),
    });

    // Global double-entry trial balance parity assertion
    const tb = await client.query<{ debits: string; credits: string }>(
      'SELECT COALESCE(SUM(debit),0)::text AS debits, COALESCE(SUM(credit),0)::text AS credits FROM public.ledger_lines',
    );
    console.log('[migrate] GLOBAL TRIAL BALANCE:', tb.rows[0]);
    if (tb.rows[0].debits !== tb.rows[0].credits) {
      throw new Error(`TRIAL_BALANCE_MISMATCH: ${tb.rows[0].debits} <> ${tb.rows[0].credits}`);
    }
  });

  console.log('[migrate] MIGRATION COMPLETE:', JSON.stringify(stats));
  process.exit(0);
}

main().catch((err) => {
  console.error('[migrate] FAILED:', err);
  process.exit(1);
});
