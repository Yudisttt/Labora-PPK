// Static bearer authentication is only for manual sandbox testing.
import { timingSafeEqual } from 'node:crypto';

import { getFirebaseAuth } from './firebase.js';

export const MANUAL_SANDBOX_USER_ID = 'sandbox-test-user';

export function hasValidTestToken(request, expectedToken) {
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string') return false;

  const match = /^Bearer ([^\s]+)$/.exec(authorization);
  if (!match) return false;

  const supplied = Buffer.from(match[1], 'utf8');
  const expected = Buffer.from(expectedToken, 'utf8');
  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export function getTestToken() {
  const token = process.env.PAYMENT_SANDBOX_TEST_TOKEN?.trim();
  return token && token.length >= 32 ? token : null;
}

export async function resolveSandboxIdentity(request) {
  const testToken = getTestToken();
  if (testToken && hasValidTestToken(request, testToken)) {
    return { userId: MANUAL_SANDBOX_USER_ID, isManualTest: true };
  }

  const authorization = request.headers.authorization;
  const match = typeof authorization === 'string'
    ? /^Bearer ([^\s]+)$/.exec(authorization)
    : null;
  if (!match) return null;

  try {
    const decodedToken = await getFirebaseAuth().verifyIdToken(match[1]);
    return { userId: decodedToken.uid, isManualTest: false };
  } catch {
    return null;
  }
}
