import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const TX_MODAL = readFileSync(resolve(__dirname, '../../components/TransactionModal.tsx'), 'utf8');

describe('transaction modal unsaved changes guard', () => {
  it('tracks form edits and confirms both backdrop and Cancel close requests', () => {
    expect(TX_MODAL).toContain('onChangeCapture={() => setHasUnsavedChanges(true)}');
    expect(TX_MODAL).toContain('const requestClose = React.useCallback(() => {');
    expect(TX_MODAL).toContain('if (hasUnsavedChanges) {');
    expect(TX_MODAL).toContain('onClick={requestClose}');
    expect(TX_MODAL).toContain("onClick={requestClose} className=\"text-sm font-semibold text-slate-600");
    expect(TX_MODAL).toContain('Discard them and close?');
    expect(TX_MODAL).toContain('const requestCloseThen = React.useCallback((action: () => void) => {');
    expect(TX_MODAL).toContain('onOpenUpgrade={() => requestCloseThen(onOpenUpgrade)}');
    expect(TX_MODAL).toContain('onManageCategories={onManageCategories ? () => requestCloseThen(onManageCategories) : undefined}');
  });

  it('routes Escape through the same guard and lets Escape cancel the discard prompt', () => {
    expect(TX_MODAL).toContain("if (event.key !== 'Escape') return;");
    expect(TX_MODAL).toContain('window.addEventListener(\'keydown\', handleEscape)');
    expect(TX_MODAL).toContain('requestClose();');
    expect(TX_MODAL).toContain('if (showDiscardConfirm) {');
    expect(TX_MODAL).toContain('setShowDiscardConfirm(false);');
  });

  it('keeps the discard confirmation cancelable and closes directly after successful save', () => {
    expect(TX_MODAL).toContain("cancelLabel={pick('ဆက်တည်းဖြတ်မည်', 'Keep editing', lang)}");
    expect(TX_MODAL).toContain('onCancel={() => { setShowDiscardConfirm(false); setDiscardAction(null); }}');
    expect(TX_MODAL).toContain('action?.();');
    expect(TX_MODAL).toContain('setDiscardAction(null);');
    expect(TX_MODAL).toContain('if (saveOk !== false)');
  });

  it('marks non-field actions that change split, vehicle, or generated-note data as dirty', () => {
    for (const functionName of ['autoGenerateShoppingNote', 'addSplitRow', 'removeSplitRow', 'fillSplitRowRemainder']) {
      const start = TX_MODAL.indexOf(`const ${functionName} =`);
      const body = TX_MODAL.slice(start, TX_MODAL.indexOf('\n  };', start) + 5);
      expect(body, `${functionName} should be covered by the discard guard`).toContain('setHasUnsavedChanges(true)');
    }
    expect(TX_MODAL).toContain('setHasUnsavedChanges(true); if (entryModel === "fuel")');
  });
});
