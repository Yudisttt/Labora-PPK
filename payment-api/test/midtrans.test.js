import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import test from 'node:test';

import {
  fetchSandboxStatus,
  mapMidtransStatus,
  verifyNotificationSignature,
} from '../lib/midtrans.js';
import { resolveSandboxIdentity } from '../lib/sandbox-auth.js';

test('verifies a valid Midtrans notification signature using its secret key', () => {
  const signatureSecretKey = 'sandbox-signature-secret-key-for-test';
  const notification = {
    order_id: 'labora-test-order',
    status_code: '200',
    gross_amount: '10000.00',
  };
  notification.signature_key = createHash('sha512')
    .update(
      `${notification.order_id}${notification.status_code}${notification.gross_amount}${signatureSecretKey}`,
    )
    .digest('hex');

  assert.equal(verifyNotificationSignature(notification, signatureSecretKey), true);
  assert.equal(verifyNotificationSignature(notification, 'wrong-key'), false);
});

test('rejects malformed notification signatures', () => {
  assert.equal(
    verifyNotificationSignature({
      order_id: 'labora-test-order',
      status_code: '200',
      gross_amount: '10000.00',
      signature_key: 'not-a-signature',
    }, 'sandbox-signature-secret-key'),
    false,
  );
});

test('fetches Sandbox status with the read-only Server Key', async () => {
  const originalFetch = globalThis.fetch;
  const statusServerKey = 'sandbox-status-read-key';
  let requestUrl;
  let authorization;
  globalThis.fetch = async (url, options) => {
    requestUrl = url;
    authorization = options.headers.Authorization;
    return {
      ok: true,
      json: async () => ({ order_id: 'labora-test-order' }),
    };
  };

  try {
    const status = await fetchSandboxStatus('labora-test-order', statusServerKey);
    assert.equal(
      requestUrl,
      'https://api.sandbox.midtrans.com/v2/labora-test-order/status',
    );
    assert.equal(
      authorization,
      `Basic ${Buffer.from(`${statusServerKey}:`).toString('base64')}`,
    );
    assert.equal(status.order_id, 'labora-test-order');
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('maps Midtrans states to sandbox payment states', () => {
  assert.equal(
    mapMidtransStatus({ status_code: '200', transaction_status: 'settlement' }),
    'success',
  );
  assert.equal(
    mapMidtransStatus({
      status_code: '200',
      transaction_status: 'capture',
      fraud_status: 'accept',
    }),
    'success',
  );
  assert.equal(mapMidtransStatus({ transaction_status: 'pending' }), 'pending');
  assert.equal(
    mapMidtransStatus({ status_code: '201', transaction_status: 'settlement' }),
    null,
  );
  assert.equal(mapMidtransStatus({ transaction_status: 'expire' }), 'failed');
  assert.equal(mapMidtransStatus({ transaction_status: 'refund' }), 'refunded');
  assert.equal(mapMidtransStatus({ transaction_status: 'challenge' }), null);
});

test('manual sandbox token is isolated from Firebase user identities', async () => {
  const previousToken = process.env.PAYMENT_SANDBOX_TEST_TOKEN;
  process.env.PAYMENT_SANDBOX_TEST_TOKEN = 'manual-test-token-for-unit-tests-123456';

  try {
    const identity = await resolveSandboxIdentity({
      headers: {
        authorization: 'Bearer manual-test-token-for-unit-tests-123456',
      },
    });

    assert.deepEqual(identity, {
      userId: 'sandbox-test-user',
      isManualTest: true,
    });
  } finally {
    if (previousToken === undefined) {
      delete process.env.PAYMENT_SANDBOX_TEST_TOKEN;
    } else {
      process.env.PAYMENT_SANDBOX_TEST_TOKEN = previousToken;
    }
  }
});
