import { createHash, timingSafeEqual } from 'node:crypto';

const SANDBOX_STATUS_URL = 'https://api.sandbox.midtrans.com/v2';

export function verifyNotificationSignature(notification, signatureSecretKey) {
  const { order_id: orderId, status_code: statusCode, gross_amount: grossAmount } =
    notification;
  const signature = notification.signature_key;

  if (
    typeof orderId !== 'string' ||
    typeof statusCode !== 'string' ||
    typeof grossAmount !== 'string' ||
    typeof signature !== 'string' ||
    !/^[a-f\d]{128}$/i.test(signature)
  ) {
    return false;
  }

  const expected = createHash('sha512')
    .update(
      `${orderId}${statusCode}${grossAmount}${signatureSecretKey}`,
      'utf8',
    )
    .digest();
  const supplied = Buffer.from(signature, 'hex');

  return supplied.length === expected.length && timingSafeEqual(supplied, expected);
}

export async function fetchSandboxStatus(orderId, statusServerKey) {
  const response = await fetch(
    `${SANDBOX_STATUS_URL}/${encodeURIComponent(orderId)}/status`,
    {
      headers: {
        Authorization: `Basic ${Buffer.from(`${statusServerKey}:`).toString('base64')}`,
        Accept: 'application/json',
      },
      signal: AbortSignal.timeout(8000),
    },
  );

  if (!response.ok) {
    throw new Error(`Midtrans status request failed with ${response.status}.`);
  }

  return response.json();
}

export function mapMidtransStatus(status) {
  if (
    status.status_code === '200' &&
    status.transaction_status === 'settlement'
  ) {
    return 'success';
  }
  if (
    status.status_code === '200' &&
    status.transaction_status === 'capture' &&
    status.fraud_status === 'accept'
  ) {
    return 'success';
  }
  if (status.transaction_status === 'pending') return 'pending';
  if (
    ['deny', 'cancel', 'expire', 'failure'].includes(status.transaction_status)
  ) {
    return 'failed';
  }
  if (
    ['refund', 'partial_refund', 'chargeback', 'partial_chargeback'].includes(
      status.transaction_status,
    )
  ) {
    return 'refunded';
  }

  return null;
}
