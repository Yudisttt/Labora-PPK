const http = require('node:http');
const { randomUUID } = require('node:crypto');
const { getAuth } = require('firebase-admin/auth');
const { FieldValue, getFirestore } = require('firebase-admin/firestore');
const { getMessaging } = require('firebase-admin/messaging');
const { getApp, getApps, initializeApp } = require('firebase-admin/app');

const {
  amountMatches,
  getMidtransBaseUrl,
  getSnapBaseUrl,
  mapMidtransStatus,
  verifyNotificationSignature,
} = require('./payment-utils');

const PORT = Number(process.env.PORT ?? 8080);
const MAX_BODY_BYTES = 64 * 1024;
const MIDTRANS_ENV = process.env.MIDTRANS_ENV ?? 'sandbox';
const MIDTRANS_SERVER_KEY = process.env.MIDTRANS_SERVER_KEY;
const FIREBASE_PROJECT_ID = process.env.FIREBASE_PROJECT_ID;
const allowedOrigins = new Set(
  (process.env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean),
);

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error('PORT must be a valid TCP port.');
}
if (!['sandbox', 'production'].includes(MIDTRANS_ENV)) {
  throw new Error('MIDTRANS_ENV must be sandbox or production.');
}
if (!MIDTRANS_SERVER_KEY) {
  throw new Error('MIDTRANS_SERVER_KEY is required.');
}
if (!FIREBASE_PROJECT_ID) {
  throw new Error('FIREBASE_PROJECT_ID is required.');
}

const firebaseApp = getApps().length > 0
  ? getApp()
  : initializeApp({ projectId: FIREBASE_PROJECT_ID });
const db = getFirestore(firebaseApp);
const auth = getAuth(firebaseApp);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function sendJson(response, status, data) {
  response.writeHead(status, {
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  response.end(JSON.stringify(data));
}

function setCors(request, response) {
  const origin = request.headers.origin;
  if (!origin) return true;
  if (!allowedOrigins.has(origin)) return false;
  response.setHeader('access-control-allow-origin', origin);
  response.setHeader('vary', 'Origin');
  response.setHeader('access-control-allow-methods', 'GET, POST, OPTIONS');
  response.setHeader('access-control-allow-headers', 'Authorization, Content-Type');
  return true;
}

async function readJson(request) {
  const chunks = [];
  let size = 0;
  for await (const chunk of request) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) throw new HttpError(413, 'Request body is too large.');
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw new HttpError(400, 'Request body must be valid JSON.');
  }
}

async function requirePraktikan(request) {
  const authorization = request.headers.authorization;
  if (typeof authorization !== 'string' || !authorization.startsWith('Bearer ')) {
    throw new HttpError(401, 'Firebase sign-in is required.');
  }

  let decoded;
  try {
    decoded = await auth.verifyIdToken(authorization.slice('Bearer '.length), true);
  } catch {
    throw new HttpError(401, 'Firebase sign-in is invalid or expired.');
  }

  const userSnapshot = await db.collection('users').doc(decoded.uid).get();
  if (!userSnapshot.exists || userSnapshot.data().role !== 'praktikan') {
    throw new HttpError(403, 'Only praktikan accounts can pay fines.');
  }
  return { uid: decoded.uid, email: decoded.email };
}

function midtransAuthorization() {
  return `Basic ${Buffer.from(`${MIDTRANS_SERVER_KEY}:`).toString('base64')}`;
}

async function callMidtrans(url, options = {}) {
  const response = await fetch(url, {
    ...options,
    headers: {
      authorization: midtransAuthorization(),
      'content-type': 'application/json',
      ...options.headers,
    },
    signal: AbortSignal.timeout(15_000),
  });
  const text = await response.text();
  let data;
  try {
    data = text ? JSON.parse(text) : {};
  } catch {
    throw new Error('Midtrans returned an invalid response.');
  }
  if (!response.ok) {
    const error = new Error(`Midtrans request failed with status ${response.status}.`);
    error.status = response.status;
    throw error;
  }
  return data;
}

function isValidSnapUrl(value) {
  try {
    const url = new URL(value);
    return url.protocol === 'https:' && url.origin === getSnapBaseUrl(MIDTRANS_ENV);
  } catch {
    return false;
  }
}

async function createFinePayment(user, attendanceId) {
  if (!attendanceId || attendanceId.length > 200) {
    throw new HttpError(400, 'Invalid fine identifier.');
  }

  const fineRef = db.collection('lateFines').doc(attendanceId);
  const transactionId = randomUUID();
  const transactionRef = db.collection('paymentTransactions').doc(transactionId);

  const reservation = await db.runTransaction(async (transaction) => {
    const fineSnapshot = await transaction.get(fineRef);
    if (!fineSnapshot.exists || fineSnapshot.data().userId !== user.uid) {
      throw new HttpError(404, 'Fine was not found.');
    }

    const fine = fineSnapshot.data();
    if (fine.status === 'paid' || fine.paymentStatus === 'success') {
      throw new HttpError(409, 'Fine has already been paid.');
    }
    if (fine.status === 'waived') {
      throw new HttpError(409, 'This fine has been waived.');
    }
    if (!Number.isSafeInteger(fine.amount) || fine.amount < 1) {
      throw new HttpError(409, 'Fine amount is invalid.');
    }
    if (typeof fine.sessionId !== 'string' || !fine.sessionId) {
      throw new HttpError(409, 'Fine is missing its practicum session.');
    }

    if (typeof fine.activeTransactionId === 'string') {
      const activeRef = db.collection('paymentTransactions').doc(fine.activeTransactionId);
      const activeSnapshot = await transaction.get(activeRef);
      if (activeSnapshot.exists && activeSnapshot.data().status === 'pending') {
        const active = activeSnapshot.data();
        if (typeof active.paymentUrl === 'string') {
          return {
            reused: true,
            transactionId: activeSnapshot.id,
            orderId: active.orderId,
            paymentUrl: active.paymentUrl,
            snapToken: active.snapToken ?? null,
          };
        }
        throw new HttpError(409, 'Payment is being prepared. Please retry shortly.');
      }
    }

    const orderId = `labora_${randomUUID().replaceAll('-', '')}`;
    transaction.create(transactionRef, {
      orderId,
      attendanceId,
      sessionId: fine.sessionId,
      userId: user.uid,
      amount: fine.amount,
      status: 'pending',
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

    return { reused: false, transactionId, orderId, amount: fine.amount };
  });

  if (reservation.reused) return reservation;

  try {
    const snap = await callMidtrans(
      `${getSnapBaseUrl(MIDTRANS_ENV)}/snap/v1/transactions`,
      {
        method: 'POST',
        body: JSON.stringify({
          transaction_details: {
            order_id: reservation.orderId,
            gross_amount: reservation.amount,
          },
          item_details: [{
            id: attendanceId,
            price: reservation.amount,
            quantity: 1,
            name: 'Denda praktikum',
          }],
          customer_details: user.email ? { email: user.email } : undefined,
        }),
      },
    );

    if (typeof snap.token !== 'string' || !isValidSnapUrl(snap.redirect_url)) {
      throw new Error('Midtrans response did not contain a valid Snap URL.');
    }

    const paymentUrl = snap.redirect_url;
    await db.runTransaction(async (transaction) => {
      const [fineSnapshot, transactionSnapshot] = await Promise.all([
        transaction.get(fineRef),
        transaction.get(transactionRef),
      ]);
      if (!fineSnapshot.exists || !transactionSnapshot.exists) {
        throw new Error('Payment reservation no longer exists.');
      }

      transaction.update(transactionRef, {
        snapToken: snap.token,
        paymentUrl,
        updatedAt: FieldValue.serverTimestamp(),
      });
    });

    return {
      transactionId: reservation.transactionId,
      orderId: reservation.orderId,
      snapToken: snap.token,
      paymentUrl,
      reused: false,
    };
  } catch (error) {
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
        fineSnapshot.data().activeTransactionId === reservation.transactionId
      ) {
        transaction.update(fineRef, {
          activeTransactionId: FieldValue.delete(),
          paymentStatus: 'failed',
        });
      }
    });
    console.error('Unable to create Midtrans transaction:', error.message);
    throw new HttpError(502, 'Payment provider could not create the transaction.');
  }
}

async function applyVerifiedStatus(paymentTransaction, statusResponse) {
  const mappedStatus = mapMidtransStatus(statusResponse);
  if (!mappedStatus) {
    console.warn('Ignoring unsupported Midtrans status:', statusResponse.transaction_status);
    return;
  }

  const transactionRef = db.collection('paymentTransactions').doc(paymentTransaction.id);
  const fineRef = db.collection('lateFines').doc(paymentTransaction.attendanceId);
  const notification = await db.runTransaction(async (transaction) => {
    const [paymentSnapshot, fineSnapshot] = await Promise.all([
      transaction.get(transactionRef),
      transaction.get(fineRef),
    ]);
    if (!paymentSnapshot.exists || !fineSnapshot.exists) {
      throw new Error('Payment transaction or fine is missing.');
    }

    const currentPayment = paymentSnapshot.data();
    const fine = fineSnapshot.data();
    const finalStatus = currentPayment.status === 'success' ? 'success' : mappedStatus;
    const changed = currentPayment.status !== finalStatus;
    const update = {
      status: finalStatus,
      midtransTransactionId: statusResponse.transaction_id ?? null,
      midtransStatus: statusResponse.transaction_status,
      paymentType: statusResponse.payment_type ?? null,
      updatedAt: FieldValue.serverTimestamp(),
    };
    if (typeof statusResponse.transaction_time === 'string') {
      update.midtransTransactionTime = statusResponse.transaction_time;
    }
    if (typeof statusResponse.settlement_time === 'string') {
      update.settlementTime = statusResponse.settlement_time;
    }

    transaction.update(transactionRef, update);
    if (fine.status === 'waived') {
      transaction.update(transactionRef, { reviewRequired: finalStatus === 'success' });
    } else {
      transaction.update(fineRef, {
        paymentStatus: finalStatus,
        ...(finalStatus === 'success'
          ? { status: 'paid', paidAt: FieldValue.serverTimestamp() }
          : { status: 'unpaid' }),
        ...(finalStatus !== 'pending' &&
          fine.activeTransactionId === paymentTransaction.id
          ? { activeTransactionId: FieldValue.delete() }
          : {}),
      });
    }

    if (changed && (finalStatus === 'success' || finalStatus === 'failed')) {
      const succeeded = finalStatus === 'success';
      const eventId = encodeURIComponent(`payment_${paymentTransaction.id}_${finalStatus}`);
      const notificationRef = db.collection('users')
        .doc(paymentTransaction.userId)
        .collection('notifications')
        .doc(eventId);
      transaction.set(notificationRef, {
        title: succeeded ? 'Pembayaran berhasil' : 'Pembayaran gagal',
        body: succeeded
          ? `Pembayaran denda sebesar Rp${paymentTransaction.amount.toLocaleString('id-ID')} berhasil diverifikasi.`
          : 'Pembayaran denda gagal atau kedaluwarsa. Kamu dapat mencoba kembali dari halaman tagihan.',
        type: succeeded ? 'payment_success' : 'payment_failed',
        destination: 'praktikan/jadwal',
        createdAt: FieldValue.serverTimestamp(),
      });
      return {
        userId: paymentTransaction.userId,
        title: succeeded ? 'Pembayaran berhasil' : 'Pembayaran gagal',
        body: succeeded
          ? `Pembayaran denda sebesar Rp${paymentTransaction.amount.toLocaleString('id-ID')} berhasil diverifikasi.`
          : 'Pembayaran denda gagal atau kedaluwarsa. Kamu dapat mencoba kembali dari halaman tagihan.',
        data: {
          type: succeeded ? 'payment_success' : 'payment_failed',
          destination: 'praktikan/jadwal',
        },
      };
    }
    return null;
  });
  if (notification) {
    try {
      await sendPaymentPush(notification);
    } catch (error) {
      console.error('Payment push notification failed:', error);
    }
  }
}

async function sendPaymentPush(notification) {
  const tokensSnapshot = await db.collection('users')
    .doc(notification.userId)
    .collection('pushTokens')
    .get();
  const targets = tokensSnapshot.docs.flatMap((tokenDoc) => {
    const data = tokenDoc.data();
    return data.provider === 'fcm' && typeof data.token === 'string'
      ? [{ token: data.token, ref: tokenDoc.ref }]
      : [];
  });

  for (let offset = 0; offset < targets.length; offset += 500) {
    const batch = targets.slice(offset, offset + 500);
    const result = await getMessaging(firebaseApp).sendEachForMulticast({
      tokens: batch.map(({ token }) => token),
      notification: { title: notification.title, body: notification.body },
      data: notification.data,
      android: {
        priority: 'high',
        notification: { channelId: 'default' },
      },
      apns: { payload: { aps: { sound: 'default' } } },
    });
    await Promise.all(result.responses.map((response, index) => {
      const code = response.error?.code;
      if (
        code === 'messaging/registration-token-not-registered' ||
        code === 'messaging/invalid-registration-token'
      ) {
        return batch[index].ref.delete();
      }
      return Promise.resolve();
    }));
  }
}

async function handleMidtransNotification(notification) {
  if (!verifyNotificationSignature(notification, MIDTRANS_SERVER_KEY)) {
    throw new HttpError(401, 'Midtrans notification signature is invalid.');
  }

  const candidates = await db.collection('paymentTransactions')
    .where('orderId', '==', notification.order_id)
    .limit(1)
    .get();
  if (candidates.empty) throw new HttpError(404, 'Payment transaction was not found.');

  const document = candidates.docs[0];
  const paymentTransaction = { id: document.id, ...document.data() };
  if (
    !amountMatches(paymentTransaction.amount, notification.gross_amount) ||
    notification.currency !== 'IDR'
  ) {
    throw new HttpError(400, 'Notification amount or currency does not match.');
  }

  const statusResponse = await callMidtrans(
    `${getMidtransBaseUrl(MIDTRANS_ENV)}/v2/${encodeURIComponent(paymentTransaction.orderId)}/status`,
    { method: 'GET', headers: { 'content-type': 'application/json' } },
  );
  if (
    statusResponse.order_id !== paymentTransaction.orderId ||
    !amountMatches(paymentTransaction.amount, String(statusResponse.gross_amount)) ||
    statusResponse.currency !== 'IDR'
  ) {
    throw new HttpError(400, 'Verified Midtrans status does not match the transaction.');
  }
  await applyVerifiedStatus(paymentTransaction, statusResponse);
}

async function routeRequest(request, response) {
  const url = new URL(request.url, 'http://localhost');
  if (request.method === 'GET' && url.pathname === '/healthz') {
    return sendJson(response, 200, { status: 'ok' });
  }

  if (request.method === 'POST' && url.pathname === '/v1/midtrans/notifications') {
    const notification = await readJson(request);
    await handleMidtransNotification(notification);
    return sendJson(response, 200, { status: 'ok' });
  }

  const paymentMatch = url.pathname.match(/^\/v1\/fines\/([^/]+)\/transactions$/);
  if (request.method === 'POST' && paymentMatch) {
    const user = await requirePraktikan(request);
    const attendanceId = decodeURIComponent(paymentMatch[1]);
    const result = await createFinePayment(user, attendanceId);
    return sendJson(response, result.reused ? 200 : 201, result);
  }

  return sendJson(response, 404, { error: 'Route not found.' });
}

const server = http.createServer(async (request, response) => {
  if (!setCors(request, response)) {
    return sendJson(response, 403, { error: 'Origin is not allowed.' });
  }
  if (request.method === 'OPTIONS') {
    response.writeHead(204);
    return response.end();
  }

  try {
    await routeRequest(request, response);
  } catch (error) {
    const status = error instanceof HttpError ? error.status : 500;
    if (status >= 500) console.error('Payment API request failed:', error);
    if (!response.headersSent) {
      sendJson(response, status, {
        error: status >= 500 ? 'Payment service is temporarily unavailable.' : error.message,
      });
    }
  }
});

server.listen(PORT, '0.0.0.0', () => {
  console.log(`Labora payment API listening on port ${PORT}.`);
});

function shutdown() {
  server.close((error) => {
    if (error) {
      console.error('Payment API shutdown failed:', error);
      process.exitCode = 1;
    }
  });
}
process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);
