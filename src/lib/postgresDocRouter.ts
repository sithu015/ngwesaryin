/**
 * Path-based PostgreSQL Document Router for Dual-Engine Compatibility
 * Intercepts safeSetDoc / safeDeleteDoc / safeUpdateDoc calls on Postgres-backed sessions
 * and dispatches them cleanly to ACID Double-Entry PostgreSQL endpoints (/api/v2/*).
 */

import { apiRequest, apiUpdateMe } from './postgresApiClient';
import {
  pgDeleteBudget,
  pgDeleteCategory,
  pgDeleteDebt,
  pgDeleteFuelLog,
  pgDeleteMaintenanceLog,
  pgDeleteShop,
  pgDeleteTireLog,
  pgDeleteTransaction,
  pgDeleteVehicle,
  pgDeleteWallet,
  pgPostDebtRepayment,
  pgShareWallet,
  pgUpsertBudget,
  pgUpsertCategory,
  pgUpsertDebt,
  pgUpsertFuelLog,
  pgUpsertMaintenanceLog,
  pgUpsertSavingsPot,
  pgUpsertShop,
  pgUpsertTireLog,
  pgUpsertVehicle,
  pgUpsertWallet,
  usePgCloud,
} from './postgresSyncBridge';

export function canRouteDocToPostgres(): boolean {
  return usePgCloud();
}

export async function routeSetDocToPostgres(path: string, data: Record<string, any>): Promise<boolean> {
  if (!path || !usePgCloud()) return false;
  const parts = path.split('/').filter(Boolean);

  // 1. User subcollections: users/{uid}/{collection}/{docId}
  if (parts.length === 4 && parts[0] === 'users') {
    const [, targetUid, coll, docId] = parts;
    const payload: Record<string, any> = { ...data, id: data?.id || docId };
    switch (coll) {
      case 'transactions': {
        await apiRequest('/ledger/transactions/upsert', {
          method: 'POST',
          body: JSON.stringify({ ...payload, workspaceOwnerId: targetUid }),
        });
        return true;
      }
      case 'wallets':
        return pgUpsertWallet(targetUid, payload);
      case 'categories':
        return pgUpsertCategory(targetUid, payload);
      case 'budgets':
        return pgUpsertBudget(targetUid, payload);
      case 'debts': {
        const ok = await pgUpsertDebt(targetUid, payload);
        if (ok && Array.isArray(payload.repayments)) {
          for (const rep of payload.repayments) {
            if (!rep?.id || !rep?.amount) continue;
            await pgPostDebtRepayment(docId, {
              repaymentId: rep.id,
              amount: Number(rep.amount),
              date: rep.date,
              walletId: rep.walletId,
              note: rep.note,
              createTransaction: false,
            }).catch(() => {});
          }
        }
        return ok;
      }
      case 'shops':
        return pgUpsertShop(targetUid, payload);
      case 'vehicles':
        return pgUpsertVehicle(targetUid, payload);
      case 'fuelLogs':
        return pgUpsertFuelLog(payload);
      case 'vehicleMaintenance':
        return pgUpsertMaintenanceLog(payload);
      case 'tirePressureLogs':
        return pgUpsertTireLog(payload);
      case 'tombstones':
        // Tombstones are natively tracked by journal_entry_voids & soft-delete status in PostgreSQL
        return true;
      default:
        return false;
    }
  }

  // 2. User profile document updates: users/{uid}
  if (parts.length === 2 && parts[0] === 'users') {
    const patch: Record<string, any> = {};
    if (typeof data.dailySpendingLimit === 'number') patch.dailySpendingLimit = data.dailySpendingLimit;
    if (typeof data.savingsTargetDefault === 'number') patch.monthlySavingsTarget = data.savingsTargetDefault;
    if (typeof data.displayName === 'string') patch.displayName = data.displayName;
    if (Object.keys(patch).length > 0) {
      await apiUpdateMe(patch).catch(() => {});
    }
    if (Array.isArray(data.savingsPots)) {
      for (const pot of data.savingsPots) {
        if (pot?.id && pot?.name) {
          await pgUpsertSavingsPot(pot).catch(() => {});
        }
      }
    }
    return true;
  }

  // 3. Shared wallet metadata & transactions
  if (parts.length === 2 && parts[0] === 'sharedWallets') {
    const sharedDocId = parts[1];
    const memberEmails: string[] = Array.isArray(data.sharedWith) ? data.sharedWith : [];
    const permsMap = data.collaboratorPermissions || {};
    await pgShareWallet({
      sharedDocId,
      walletId: data.originalId || data.id || sharedDocId,
      name: data.name || 'Shared Wallet',
      nameEn: data.nameEn,
      currency: data.currency || 'MMK',
      exchangeRate: data.exchangeRate || 1,
      color: data.color,
      icon: data.icon,
      ownerName: data.ownerName,
      ownerEmail: data.ownerEmail,
      members: memberEmails.map((em) => ({
        email: em,
        permissions: permsMap[em.trim().toLowerCase()] || permsMap[em],
      })),
    });
    return true;
  }

  if (parts.length === 4 && parts[0] === 'sharedWallets' && parts[2] === 'transactions') {
    const sharedDocId = parts[1];
    const txId = parts[3];
    await apiRequest('/ledger/transactions/upsert', {
      method: 'POST',
      body: JSON.stringify({
        ...data,
        id: data?.id || txId,
        sharedWorkspaceId: sharedDocId,
        workspaceOwnerId: data.ownerUid || undefined,
      }),
    });
    return true;
  }

  // 4. Community & Admin collections
  if (parts.length === 2 && parts[0] === 'public_shops') {
    await apiRequest('/public/shops', { method: 'POST', body: JSON.stringify({ ...data, id: data?.id || parts[1] }) });
    return true;
  }
  if (parts.length === 2 && parts[0] === 'public_units') {
    await apiRequest('/public/units', { method: 'POST', body: JSON.stringify({ ...data, id: parts[1] }) });
    return true;
  }
  if (parts.length === 2 && parts[0] === 'feedbacks') {
    await apiRequest('/public/feedbacks', { method: 'POST', body: JSON.stringify({ ...data, id: parts[1] }) });
    return true;
  }
  if (path === 'systemSettings/contactInfo') {
    await apiRequest('/admin/contact-info', { method: 'PUT', body: JSON.stringify(data) });
    return true;
  }

  return false;
}

export async function routeDeleteDocToPostgres(path: string): Promise<boolean> {
  if (!path || !usePgCloud()) return false;
  const parts = path.split('/').filter(Boolean);

  if (parts.length === 4 && parts[0] === 'users') {
    const [, targetUid, coll, docId] = parts;
    switch (coll) {
      case 'transactions':
        return pgDeleteTransaction(targetUid, docId, targetUid);
      case 'wallets':
        return pgDeleteWallet(targetUid, docId);
      case 'debts':
        return pgDeleteDebt(docId);
      case 'categories':
        return pgDeleteCategory(docId);
      case 'budgets':
        return pgDeleteBudget(docId);
      case 'shops':
        return pgDeleteShop(docId);
      case 'vehicles':
        return pgDeleteVehicle(docId);
      case 'fuelLogs':
        return pgDeleteFuelLog(docId);
      case 'vehicleMaintenance':
        return pgDeleteMaintenanceLog(docId);
      case 'tirePressureLogs':
        return pgDeleteTireLog(docId);
      default:
        return false;
    }
  }

  if (parts.length === 4 && parts[0] === 'sharedWallets' && parts[2] === 'transactions') {
    const [, sharedDocId, , txId] = parts;
    const ownerUid = sharedDocId.includes('_wallet_') ? sharedDocId.split('_wallet_')[0] : undefined;
    return pgDeleteTransaction(ownerUid || 'shared', txId, ownerUid);
  }

  return false;
}
