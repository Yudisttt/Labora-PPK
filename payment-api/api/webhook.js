import { Buffer } from 'node:buffer';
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
  if (orderId.startsWith('labora-fine-')) {
    return handleFineNotification(response, notification, orderId, statusServerKey);
  }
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
    verifiedAmount !== currentStatus.amount
  ) {
    console.warn('[payment-webhook] Sandbox notification mismatch', {
      orderId,
      verifiedOrderId: verifiedStatus.order_id,
      verifiedAmount,
      expectedAmount: currentStatus.amount,
    });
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

async function handleFineNotification(response, notification, orderId, statusServerKey) {
  let db;
  let payment;
  try {
    db = getDatabase();
    const matches = await db.collection('paymentTransactions')
      .where('orderId', '==', orderId)
      .limit(1)
      .get();
    if (matches.empty) {
      return sendJson(response, 404, { error: 'Payment transaction not found.' });
    }
    payment = { id: matches.docs[0].id, ...matches.docs[0].data() };
  } catch (error) {
    console.error('[payment-webhook] Could not read fine transaction', {
      code: getSafeErrorCode(error),
    });
    return sendJson(response, 503, { error: 'Could not read payment transaction.' });
  }

  let verifiedStatus;
  try {
    verifiedStatus = await fetchSandboxStatus(orderId, statusServerKey);
  } catch (error) {
    console.error('[payment-webhook] Could not verify fine payment status', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    return sendJson(response, 503, { error: 'Could not verify Midtrans status.' });
  }

  const verifiedAmount = Number(verifiedStatus.gross_amount);
  if (
    verifiedStatus.order_id !== orderId ||
    !Number.isFinite(verifiedAmount) ||
    verifiedAmount !== payment.amount ||
    verifiedStatus.currency !== 'IDR'
  ) {
    console.warn('[payment-webhook] Fine notification mismatch', {
      orderId,
      verifiedOrderId: verifiedStatus.order_id,
      verifiedAmount,
      expectedAmount: payment.amount,
      currency: verifiedStatus.currency,
    });
    return sendJson(response, 400, { error: 'Notification does not match transaction.' });
  }

  const nextStatus = mapMidtransStatus(verifiedStatus);
  if (!nextStatus || nextStatus === 'refunded') {
    return sendJson(response, 200, { received: true, ignored: true });
  }

  const transactionRef = db.collection('paymentTransactions').doc(payment.id);
  const fineRef = db.collection('lateFines').doc(payment.attendanceId);
  try {
    await db.runTransaction(async (transaction) => {
      const [transactionSnapshot, fineSnapshot] = await Promise.all([
        transaction.get(transactionRef),
        transaction.get(fineRef),
      ]);
      if (!transactionSnapshot.exists || !fineSnapshot.exists) {
        throw new Error('Payment transaction or fine is missing.');
      }

      const current = transactionSnapshot.data();
      const fine = fineSnapshot.data();
      const finalStatus = current.status === 'success' ? 'success' : nextStatus;
      const changed = current.status !== finalStatus;
      transaction.update(transactionRef, {
        status: finalStatus,
        midtransStatus: verifiedStatus.transaction_status,
        midtransTransactionId: verifiedStatus.transaction_id ?? null,
        paymentType: verifiedStatus.payment_type ?? null,
        ...(typeof verifiedStatus.transaction_time === 'string'
          ? { midtransTransactionTime: verifiedStatus.transaction_time }
          : {}),
        updatedAt: FieldValue.serverTimestamp(),
      });

      if (fine.status !== 'waived') {
        transaction.update(fineRef, {
          paymentStatus: finalStatus,
          ...(finalStatus === 'success'
            ? { status: 'paid', paidAt: FieldValue.serverTimestamp() }
            : { status: 'unpaid' }),
          ...(finalStatus !== 'pending' && fine.activeTransactionId === payment.id
            ? { activeTransactionId: FieldValue.delete() }
            : {}),
        });
      } else if (finalStatus === 'success') {
        transaction.update(transactionRef, { reviewRequired: true });
      }
      if (changed && (finalStatus === 'success' || finalStatus === 'failed')) {
        const succeeded = finalStatus === 'success';
        const notificationRef = db.collection('users')
          .doc(payment.userId)
          .collection('notifications')
          .doc(`payment_${payment.id}_${finalStatus}`);
        transaction.set(notificationRef, {
          title: succeeded ? 'Pembayaran berhasil' : 'Pembayaran gagal',
          body: succeeded
            ? `Pembayaran denda sebesar Rp${payment.amount.toLocaleString('id-ID')} berhasil diverifikasi.`
            : 'Pembayaran denda gagal atau kedaluwarsa. Kamu dapat mencoba kembali dari halaman pembayaran.',
          type: succeeded ? 'payment_success' : 'payment_failed',
          destination: 'praktikan/pembayaran',
          createdAt: FieldValue.serverTimestamp(),
        });
      }
    });
  } catch (error) {
    console.error('[payment-webhook] Could not update fine payment', {
      code: getSafeErrorCode(error),
    });
    return sendJson(response, 503, { error: 'Could not update fine payment.' });
  }
  return sendJson(response, 200, { received: true });
}
