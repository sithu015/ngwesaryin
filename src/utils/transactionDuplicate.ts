import type { Transaction } from '../types';
import { isTransferTransaction } from './walletBalance';

/** Only standalone income/expense records can be copied without creating orphaned linked records. */
export function canDuplicateTransaction(
  transaction: Transaction,
  hasLinkedVehicleLog = false,
): boolean {
  return !(
    isTransferTransaction(transaction) ||
    transaction.transferType ||
    transaction.transferPairId ||
    transaction.transferToWalletId ||
    transaction.subCategoryId?.startsWith('sub_tf_') ||
    transaction.savingsPotId ||
    transaction.isFuelLog ||
    transaction.isMaintenanceLog ||
    transaction.category === 'cat_vehicle' ||
    transaction.category === 'cat_vehicle_management' ||
    transaction.subCategoryId?.startsWith('sub_veh_') ||
    hasLinkedVehicleLog
  );
}
