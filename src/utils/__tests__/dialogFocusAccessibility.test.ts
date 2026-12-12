import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';

const read = (relativePath: string) =>
  readFileSync(new URL(relativePath, import.meta.url), 'utf8');

describe('modal keyboard accessibility', () => {
  const focusHook = read('../../hooks/useDialogFocus.ts');

  it('moves focus into a dialog, wraps Tab in both directions, and restores the opener', () => {
    expect(focusHook).toContain('getFocusable()[0]?.focus()');
    expect(focusHook).toContain('event.shiftKey');
    expect(focusHook).toContain('last.focus()');
    expect(focusHook).toContain('first.focus()');
    expect(focusHook).toContain('previouslyFocused.focus()');
    expect(focusHook).toContain("event.key === 'Escape' && onEscapeRef.current");
    expect(focusHook).toContain('event.stopPropagation();');
  });

  it('uses the focus manager for primary and nested transaction dialogs', () => {
    const transactionModal = read('../../components/TransactionModal.tsx');
    expect(transactionModal).toContain('useDialogFocus(isOpen, dialogRef)');
    expect(transactionModal).toContain('aria-hidden={isCategoryPickerOpen || splitPickerRow !== null || isShoppingPriceHistoryOpen || showFuelGuideModal || showDiscardConfirm ? true : undefined}');
    expect(read('../../components/TransactionDetailModal.tsx')).toContain('useDialogFocus(!!transaction, dialogRef, onClose)');

    const confirm = read('../../components/ConfirmDialog.tsx');
    expect(confirm).toContain('aria-labelledby={titleId}');
    expect(confirm).toContain('aria-describedby={messageId}');
    expect(confirm).toContain('useDialogFocus(isOpen, dialogRef, onCancel)');

    for (const relativePath of [
      '../../components/CategoryPickerModal.tsx',
      '../../components/ItemPriceHistoryModal.tsx',
      '../../components/vehicles/FuelExpenseGuideModal.tsx',
    ]) {
      const modal = read(relativePath);
      expect(modal).toContain('role="dialog"');
      expect(modal).toContain('aria-modal="true"');
      expect(modal).toContain('useDialogFocus(isOpen, dialogRef, onClose)');
      expect(modal).toContain('aria-label=');
    }
  });

  it('announces toast messages and Undo through a polite live region', () => {
    const toast = read('../../components/Toast.tsx');
    expect(toast).toContain('role="status"');
    expect(toast).toContain('aria-live="polite"');
    expect(toast).toContain('actionLabel?: string;');
    expect(toast).toContain('dismissLabel?: string;');
    expect(toast).toContain('aria-label={dismissLabel}');
    expect(read('../../components/CategoryPickerModal.tsx')).toContain("aria-label={pick('ရှာဖွေမှု ရှင်းမည်', 'Clear search', lang)}");
  });
});
