const { createHash, timingSafeEqual } = require('node:crypto');

function getMidtransBaseUrl(environment) {
  return environment === 'production'
    ? 'https://api.midtrans.com'
    : 'https://api.sandbox.midtrans.com';
}

function getSnapBaseUrl(environment) {
  return environment === 'production'
    ? 'https://app.midtrans.com'
    : 'https://app.sandbox.midtrans.com';
}

function verifyNotificationSignature(notification, serverKey) {
  const { order_id: orderId, status_code: statusCode, gross_amount: grossAmount, signature_key: signature } =
    notification ?? {};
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
    .update(`${orderId}${statusCode}${grossAmount}${serverKey}`)
    .digest();
  const received = Buffer.from(signature, 'hex');
  return received.length === expected.length && timingSafeEqual(received, expected);
}

function mapMidtransStatus(transaction) {
  if (transaction?.transaction_status === 'settlement') return 'success';
  if (transaction?.transaction_status === 'capture') {
    return transaction.fraud_status === 'accept' ? 'success' : 'pending';
  }
  if (transaction?.transaction_status === 'pending') return 'pending';
  if (['deny', 'cancel', 'expire', 'failure'].includes(transaction?.transaction_status)) {
    return 'failed';
  }
  return null;
}

function amountMatches(amount, grossAmount) {
  return Number.isSafeInteger(amount) &&
    typeof grossAmount === 'string' &&
    Number.isFinite(Number(grossAmount)) &&
    Number(grossAmount) === amount;
}

module.exports = {
  amountMatches,
  getMidtransBaseUrl,
  getSnapBaseUrl,
  mapMidtransStatus,
  verifyNotificationSignature,
};
