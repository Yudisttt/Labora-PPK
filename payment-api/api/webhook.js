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

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) {
    return sendJson(response, 503, {
      error: 'Payment notification handler is not configured.',
    });
  }

  const notification = request.body;
  if (
    !notification ||
    typeof notification !== 'object' ||
    Array.isArray(notification) ||
    !verifyNotificationSignature(notification, serverKey)
  ) {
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
  } catch {
    return sendJson(response, 503, { error: 'Could not read sandbox transaction.' });
  }

  let verifiedStatus;
  try {
    verifiedStatus = await fetchSandboxStatus(orderId, serverKey);
  } catch {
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
  } catch {
    return sendJson(response, 503, {
      error: 'Could not update sandbox payment status.',
    });
  }

  return sendJson(response, 200, { received: true });
}
