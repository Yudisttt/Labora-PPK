import { FieldValue } from 'firebase-admin/firestore';

import { getDatabase } from '../lib/firebase.js';
import {
  fetchSandboxStatus,
  mapMidtransStatus,
  verifyNotificationSignature,
} from '../lib/midtrans.js';

function sendJson(response, statusCode, body) {
  response.setHeader('Cache-Control', 'no-store');
  return response.status(statusCode).json(body);
}

function getSafeErrorCode(error) {
  if (error && typeof error === 'object' && 'code' in error) {
    return String(error.code);
  }
  return error instanceof Error ? error.name : 'unknown';
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  const statusServerKey = process.env.MIDTRANS_STATUS_SERVER_KEY?.trim();
  const signatureSecretKey = process.env.MIDTRANS_SIGNATURE_SECRET_KEY?.trim();
  if (!serverKey || !statusServerKey || !signatureSecretKey) {
    console.error('[payment-webhook] Configuration missing', {
      serverKeyConfigured: Boolean(serverKey),
      statusServerKeyConfigured: Boolean(statusServerKey),
      signatureSecretKeyConfigured: Boolean(signatureSecretKey),
    });
    return sendJson(response, 503, {
      error: 'Payment notification handler is not configured.',
    });
  }

  let notification = request.body;
  if (Buffer.isBuffer(notification)) {
    notification = notification.toString('utf8');
  }
  if (typeof notification === 'string') {
    try {
      notification = JSON.parse(notification);
    } catch {
      console.warn('[payment-webhook] Rejected notification: invalid_json_body');
      return sendJson(response, 400, { error: 'Invalid notification body.' });
    }
  }

  if (
    !notification ||
    typeof notification !== 'object' ||
    Array.isArray(notification)
  ) {
    console.warn('[payment-webhook] Rejected notification: body_not_object');
    return sendJson(response, 400, { error: 'Invalid notification body.' });
  }

  const hasSignatureFields =
    typeof notification.order_id === 'string' &&
    typeof notification.status_code === 'string' &&
    typeof notification.gross_amount === 'string' &&
    typeof notification.signature_key === 'string';
  if (!hasSignatureFields) {
    console.warn('[payment-webhook] Rejected notification: signature_fields_invalid', {
      orderIdType: typeof notification.order_id,
      statusCodeType: typeof notification.status_code,
      grossAmountType: typeof notification.gross_amount,
      hasSignature: typeof notification.signature_key === 'string',
    });
    return sendJson(response, 401, { error: 'Invalid notification signature.' });
  }

  if (!verifyNotificationSignature(notification, signatureSecretKey)) {
    console.warn('[payment-webhook] Rejected notification: signature_mismatch');
    return sendJson(response, 401, { error: 'Invalid notification signature.' });
  }

  const orderId = notification.order_id;
  if (!orderId.startsWith('labora-test-')) {
    return sendJson(response, 200, { received: true, ignored: true });
  }

  let db;
  let transactionRef;
  let billRef;
  let currentStatus;
  try {
    db = getDatabase();
    transactionRef = db.collection('sandboxTransactions').doc(orderId);
    billRef = db.collection('sandboxBills').doc(orderId);
    const transactionSnapshot = await transactionRef.get();
    if (!transactionSnapshot.exists) {
      return sendJson(response, 404, { error: 'Sandbox transaction not found.' });
    }
    currentStatus = transactionSnapshot.data();
  } catch (error) {
    console.error('[payment-webhook] Could not read sandbox transaction', {
      code: getSafeErrorCode(error),
    });
    return sendJson(response, 503, { error: 'Could not read sandbox transaction.' });
  }

  let verifiedStatus;
  try {
    verifiedStatus = await fetchSandboxStatus(orderId, statusServerKey);
  } catch (error) {
    console.error('[payment-webhook] Could not verify Midtrans status', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return sendJson(response, 503, { error: 'Could not verify Midtrans status.' });
  }

  const verifiedAmount = Number(verifiedStatus.gross_amount);
  if (
    verifiedStatus.order_id !== orderId ||
    !Number.isFinite(verifiedAmount) ||
    verifiedAmount !== currentStatus.amount ||
    notification.status_code !== String(verifiedStatus.status_code)
  ) {
    return sendJson(response, 400, { error: 'Notification does not match transaction.' });
  }

  const nextStatus = mapMidtransStatus(verifiedStatus);
  if (!nextStatus) {
    return sendJson(response, 200, { received: true, ignored: true });
  }

  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(transactionRef);
      if (!snapshot.exists) throw new Error('Sandbox transaction disappeared.');

      const priorStatus = snapshot.data().status;
      if (
        priorStatus === 'refunded' ||
        (priorStatus === 'success' && nextStatus !== 'refunded')
      ) {
        return;
      }

      transaction.update(transactionRef, {
        status: nextStatus,
        midtransStatus: verifiedStatus.transaction_status,
        updatedAt: FieldValue.serverTimestamp(),
      });

      transaction.update(billRef, {
        status: nextStatus === 'success'
          ? 'paid'
          : nextStatus === 'refunded'
            ? 'refunded'
            : 'unpaid',
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
  } catch (error) {
    console.error('[payment-webhook] Could not update sandbox payment status', {
      code: getSafeErrorCode(error),
    });
    return sendJson(response, 503, {
      error: 'Could not update sandbox payment status.',
    });
  }

  return sendJson(response, 200, { received: true });
}
