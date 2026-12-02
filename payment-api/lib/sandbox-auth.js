// Static bearer authentication is only for manual sandbox testing.
import { timingSafeEqual } from 'node:crypto';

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
