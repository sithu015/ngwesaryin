import { describe, expect, it } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  formatPasskeyActionError,
  isPasskeyCancellationError,
  normalizePasskeyClientErrorCode,
} from '../passkeyError';

describe('passkeyError helpers', () => {
  it('unwraps ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY to cause DOMException name', () => {
    const domErr = new DOMException('The operation either timed out or was not allowed.', 'NotAllowedError');
    const wrapped = Object.assign(new Error(domErr.message), {
      name: 'WebAuthnError',
      code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
      cause: domErr,
    });
    expect(normalizePasskeyClientErrorCode(wrapped)).toBe('NotAllowedError');
    expect(isPasskeyCancellationError(normalizePasskeyClientErrorCode(wrapped))).toBe(true);
  });

  it('defaults ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY without cause to NotAllowedError', () => {
    const wrappedNoCause = Object.assign(new Error('not allowed'), {
      name: 'WebAuthnError',
      code: 'ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY',
    });
    expect(normalizePasskeyClientErrorCode(wrappedNoCause)).toBe('NotAllowedError');
  });

  it('normalizes ERROR_CEREMONY_ABORTED and AbortError to AbortError', () => {
    const aborted = Object.assign(new Error('Registration ceremony was sent an abort signal'), {
      name: 'WebAuthnError',
      code: 'ERROR_CEREMONY_ABORTED',
      cause: new DOMException('Aborted', 'AbortError'),
    });
    expect(normalizePasskeyClientErrorCode(aborted)).toBe('AbortError');
    expect(isPasskeyCancellationError('AbortError')).toBe(true);
  });

  it('formats friendly Myanmar and English copy without leaking ERROR_PASSTHROUGH_SEE_CAUSE_PROPERTY', () => {
    const loginMy = formatPasskeyActionError('NotAllowedError', 'my', 'login');
    expect(loginMy).not.toContain('ERROR_PASSTHROUGH');
    expect(loginMy).toContain('Passkey');

    const regMy = formatPasskeyActionError('ERROR_AUTHENTICATOR_PREVIOUSLY_REGISTERED', 'my', 'register');
    expect(regMy).toContain('ထည့်သွင်းထားပြီးသား');

    const loginEn = formatPasskeyActionError('ERROR_INVALID_RP_ID', 'en', 'login');
    expect(loginEn).toContain('HTTPS');
  });

  it('wires passkey error normalization into AuthContext, LoginScreen, and AccountModal', () => {
    const authSrc = readFileSync(resolve(process.cwd(), 'src/context/AuthContext.tsx'), 'utf8');
    const loginSrc = readFileSync(resolve(process.cwd(), 'src/components/LoginScreen.tsx'), 'utf8');
    const acctSrc = readFileSync(resolve(process.cwd(), 'src/components/AccountModal.tsx'), 'utf8');
    expect(authSrc).toContain('normalizePasskeyClientErrorCode');
    expect(loginSrc).toContain('formatPasskeyActionError');
    expect(acctSrc).toContain('formatPasskeyActionError');
    const swSrc = readFileSync(resolve(process.cwd(), 'public/sw.js'), 'utf8');
    expect(swSrc).toContain('[phase8]');
  });
});
