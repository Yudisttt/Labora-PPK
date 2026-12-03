import { randomUUID } from 'node:crypto';
import { Buffer } from 'node:buffer';
import { FieldValue } from 'firebase-admin/firestore';

import { getDatabase, getFirebaseAuth } from '../../../../lib/firebase.js';

const SNAP_URL = 'https://app.sandbox.midtrans.com/snap/v1/transactions';
const SNAP_HOST = 'app.sandbox.midtrans.com';

function sendJson(response, status, body) {
  response.setHeader('Cache-Control', 'no-store');
  return response.status(status).json(body);
}

function getBearerToken(request) {
  const value = request.headers.authorization;
  return typeof value === 'string' && value.startsWith('Bearer ')
    ? value.slice('Bearer '.length)
    : null;
}

async function authenticatePraktikan(request) {
  const token = getBearerToken(request);
  if (!token) return null;

  try {
    const decoded = await getFirebaseAuth().verifyIdToken(token);
    const user = await getDatabase().collection('users').doc(decoded.uid).get();
    if (!user.exists || user.data()?.role !== 'praktikan') {
      console.warn('[fine-checkout] Praktikan role check failed', {
        uid: decoded.uid,
        exists: user.exists,
        role: user.exists ? user.data()?.role : null,
      });
      return null;
    }
    return { uid: decoded.uid, email: decoded.email };
  } catch (error) {
    console.error('[fine-checkout] Auth verification failed', {
      code: error?.code ?? error?.name ?? 'unknown',
      message: error instanceof Error ? error.message : 'unknown',
    });
    return null;
  }
}

async function callMidtrans(orderId, amount, attendanceId, email, serverKey) {
  const response = await fetch(SNAP_URL, {
    method: 'POST',
    headers: {
      Authorization: `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`,
      'Content-Type': 'application/json',
      Accept: 'application/json',
    },
    body: JSON.stringify({
      transaction_details: { order_id: orderId, gross_amount: amount },
      item_details: [{
        id: attendanceId.slice(0, 50),
        price: amount,
        quantity: 1,
        name: 'Denda praktikum',
      }],
      ...(email ? { customer_details: { email } } : {}),
    }),
    signal: AbortSignal.timeout(12_000),
  });

  if (!response.ok) {
    throw new Error(`Midtrans returned ${response.status}.`);
  }
  const checkout = await response.json();
  let redirectUrl;
  try {
    redirectUrl = new URL(checkout.redirect_url);
  } catch {
    throw new Error('Midtrans returned an invalid checkout URL.');
  }
  if (
    typeof checkout.token !== 'string' ||
    redirectUrl.protocol !== 'https:' ||
    redirectUrl.hostname !== SNAP_HOST
  ) {
    throw new Error('Midtrans returned incomplete checkout data.');
  }
  return { token: checkout.token, paymentUrl: redirectUrl.toString() };
}

export default async function handler(request, response) {
  if (request.method !== 'POST') {
    response.setHeader('Allow', 'POST');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const serverKey = process.env.MIDTRANS_SERVER_KEY?.trim();
  if (!serverKey) {
    return sendJson(response, 503, { error: 'Sandbox checkout is not configured.' });
  }

  const user = await authenticatePraktikan(request);
  if (!user) return sendJson(response, 401, { error: 'Sign in as a praktikan first.' });

  const rawId = request.query?.attendanceId;
  const attendanceId = Array.isArray(rawId) ? rawId[0] : rawId;
  if (
    typeof attendanceId !== 'string' ||
    !attendanceId ||
    attendanceId.length > 200 ||
    attendanceId.includes('/')
  ) {
    return sendJson(response, 400, { error: 'Invalid fine identifier.' });
  }

  let db;
  try {
    db = getDatabase();
  } catch {
    return sendJson(response, 503, { error: 'Payment storage is not configured.' });
  }

  const fineRef = db.collection('lateFines').doc(attendanceId);
  const transactionId = randomUUID();
  const transactionRef = db.collection('paymentTransactions').doc(transactionId);
  let reservation;

  try {
    reservation = await db.runTransaction(async (transaction) => {
      const fineSnapshot = await transaction.get(fineRef);
      if (!fineSnapshot.exists || fineSnapshot.data().userId !== user.uid) {
        return { error: 404, message: 'Fine was not found.' };
      }

      const fine = fineSnapshot.data();
      if (fine.status !== 'unpaid' || fine.paymentStatus === 'success') {
        return { error: 409, message: 'This fine cannot be paid.' };
      }
      if (!Number.isSafeInteger(fine.amount) || fine.amount < 1) {
        return { error: 409, message: 'Fine amount is invalid.' };
      }
      if (typeof fine.sessionId !== 'string' || !fine.sessionId) {
        return { error: 409, message: 'Fine is missing its session.' };
      }

      if (typeof fine.activeTransactionId === 'string') {
        const activeRef = db.collection('paymentTransactions').doc(fine.activeTransactionId);
        const activeSnapshot = await transaction.get(activeRef);
        if (
          activeSnapshot.exists &&
          ['initiating', 'pending'].includes(activeSnapshot.data().status)
        ) {
          const active = activeSnapshot.data();
          if (active.status !== 'pending' || typeof active.paymentUrl !== 'string') {
            return { error: 409, message: 'Payment is being prepared. Please retry shortly.' };
          }
          return {
            existing: true,
            transactionId: activeSnapshot.id,
            paymentUrl: active.paymentUrl,
          };
        }
      }

      const orderId = `labora-fine-${randomUUID().replaceAll('-', '')}`;
      transaction.create(transactionRef, {
        orderId,
        attendanceId,
        sessionId: fine.sessionId,
        userId: user.uid,
        amount: fine.amount,
        currency: 'IDR',
        status: 'initiating',
        paymentUrl: null,
        snapToken: null,
        billCreatedAt: fine.createdAt ?? null,
        createdAt: FieldValue.serverTimestamp(),
        updatedAt: FieldValue.serverTimestamp(),
      });
      transaction.update(fineRef, {
        activeTransactionId: transactionId,
        paymentStatus: 'pending',
      });
      return {
        existing: false,
        transactionId,
        orderId,
        amount: fine.amount,
      };
    });
  } catch (error) {
    console.error('[fine-checkout] Could not reserve payment', {
      code: error?.code ?? error?.name ?? 'unknown',
    });
    return sendJson(response, 503, { error: 'Could not prepare payment.' });
  }

  if (reservation.error) {
    return sendJson(response, reservation.error, { error: reservation.message });
  }
  if (reservation.existing) {
    return sendJson(response, 200, {
      transactionId: reservation.transactionId,
      paymentUrl: reservation.paymentUrl,
      reused: true,
    });
  }

  try {
    const checkout = await callMidtrans(
      reservation.orderId,
      reservation.amount,
      attendanceId,
      user.email,
      serverKey,
    );
    await db.runTransaction(async (transaction) => {
      const [fineSnapshot, transactionSnapshot] = await Promise.all([
        transaction.get(fineRef),
        transaction.get(transactionRef),
      ]);
      if (
        !fineSnapshot.exists ||
        !transactionSnapshot.exists ||
        fineSnapshot.data().activeTransactionId !== transactionId
      ) {
        throw new Error('Payment reservation changed.');
      }
      const transactionData = transactionSnapshot.data();
      transaction.update(transactionRef, {
        ...(transactionData.status === 'initiating' ? { status: 'pending' } : {}),
        snapToken: checkout.token,
        paymentUrl: checkout.paymentUrl,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });
    return sendJson(response, 201, {
      transactionId,
      orderId: reservation.orderId,
      paymentUrl: checkout.paymentUrl,
      environment: 'sandbox',
    });
  } catch (error) {
    console.error('[fine-checkout] Could not create checkout', {
      message: error instanceof Error ? error.message : 'unknown',
    });
    try {
      await db.runTransaction(async (transaction) => {
        const [fineSnapshot, transactionSnapshot] = await Promise.all([
          transaction.get(fineRef),
          transaction.get(transactionRef),
        ]);
        if (transactionSnapshot.exists) {
          transaction.update(transactionRef, {
            status: 'failed',
            failureReason: 'transaction_creation_failed',
            updatedAt: FieldValue.serverTimestamp(),
          });
        }
        if (
          fineSnapshot.exists &&
          fineSnapshot.data().activeTransactionId === transactionId
        ) {
          transaction.update(fineRef, {
            activeTransactionId: FieldValue.delete(),
            paymentStatus: 'failed',
          });
        }
      });
    } catch (updateError) {
      console.error('[fine-checkout] Could not release reservation', {
        code: updateError?.code ?? updateError?.name ?? 'unknown',
      });
    }
    return sendJson(response, 502, { error: 'Midtrans Sandbox could not create checkout.' });
  }
}
