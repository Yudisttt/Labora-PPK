const assert = require('node:assert/strict');
const { createHash } = require('node:crypto');
const test = require('node:test');

const {
  amountMatches,
  getMidtransBaseUrl,
  getSnapBaseUrl,
  mapMidtransStatus,
  verifyNotificationSignature,
} = require('../src/payment-utils');

test('Midtrans URLs select sandbox by default and production explicitly', () => {
  assert.equal(getMidtransBaseUrl('sandbox'), 'https://api.sandbox.midtrans.com');
  assert.equal(getMidtransBaseUrl('production'), 'https://api.midtrans.com');
  assert.equal(getSnapBaseUrl('sandbox'), 'https://app.sandbox.midtrans.com');
});

test('notification signatures are validated with the Server Key formula', () => {
  const serverKey = 'sandbox-server-key';
  const notification = {
    order_id: 'labora_order',
    status_code: '200',
    gross_amount: '5000.00',
  };
  notification.signature_key = createHash('sha512')
    .update(`${notification.order_id}${notification.status_code}${notification.gross_amount}${serverKey}`)
    .digest('hex');

  assert.equal(verifyNotificationSignature(notification, serverKey), true);
  assert.equal(
    verifyNotificationSignature({ ...notification, gross_amount: '5001.00' }, serverKey),
    false,
  );
});

test('Midtrans statuses map to the app payment states', () => {
  assert.equal(mapMidtransStatus({ transaction_status: 'settlement' }), 'success');
  assert.equal(mapMidtransStatus({ transaction_status: 'capture', fraud_status: 'accept' }), 'success');
  assert.equal(mapMidtransStatus({ transaction_status: 'capture', fraud_status: 'challenge' }), 'pending');
  assert.equal(mapMidtransStatus({ transaction_status: 'pending' }), 'pending');
  assert.equal(mapMidtransStatus({ transaction_status: 'expire' }), 'failed');
  assert.equal(mapMidtransStatus({ transaction_status: 'refund' }), null);
});

test('gross amounts match only exact whole-rupiah values', () => {
  assert.equal(amountMatches(5000, '5000.00'), true);
  assert.equal(amountMatches(5000, '5000.01'), false);
  assert.equal(amountMatches(5000, 'not-a-number'), false);
});
