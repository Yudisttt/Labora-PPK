// Isolated sandbox-only checkout endpoint; not for mobile-client integration.
import { randomUUID } from 'node:crypto';
import { FieldValue } from 'firebase-admin/firestore';

import { getDatabase } from '../lib/firebase.js';
import { resolveSandboxIdentity } from '../lib/sandbox-auth.js';

const MIDTRANS_SNAP_SANDBOX_URL =
  'https://app.sandbox.midtrans.com/snap/v1/transactions';
const MIDTRANS_CHECKOUT_HOST = 'app.sandbox.midtrans.com';
const TEST_AMOUNT_IDR = 10_000;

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
      error: 'Sandbox checkout is not configured.',
    });
  }

  const identity = await resolveSandboxIdentity(request);
  if (!identity) {
    return sendJson(response, 401, { error: 'Unauthorized.' });
  }

  let db;
  try {
    db = getDatabase();
  } catch {
    return sendJson(response, 503, {
      error: 'Sandbox data storage is not configured.',
    });
  }

  const orderId = `labora-test-${randomUUID()}`;
  const billRef = db.collection('sandboxBills').doc(orderId);
  const transactionRef = db.collection('sandboxTransactions').doc(orderId);

  try {
    const batch = db.batch();
    batch.create(billRef, {
      userId: identity.userId,
      amount: TEST_AMOUNT_IDR,
      currency: 'IDR',
      status: 'unpaid',
      source: 'sandbox-test',
      issuedAt: FieldValue.serverTimestamp(),
    });
    batch.create(transactionRef, {
      billId: orderId,
      userId: identity.userId,
      orderId,
      amount: TEST_AMOUNT_IDR,
      currency: 'IDR',
      status: 'initiating',
      environment: 'sandbox',
      createdAt: FieldValue.serverTimestamp(),
      updatedAt: FieldValue.serverTimestamp(),
    });
    await batch.commit();
  } catch {
    return sendJson(response, 503, {
      error: 'Could not initialize the sandbox test record.',
    });
  }

  let midtransResponse;
  try {
    midtransResponse = await fetch(MIDTRANS_SNAP_SANDBOX_URL, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${Buffer.from(`${serverKey}:`).toString('base64')}`,
        'Content-Type': 'application/json',
        Accept: 'application/json',
      },
      body: JSON.stringify({
        transaction_details: {
          order_id: orderId,
          gross_amount: TEST_AMOUNT_IDR,
        },
        credit_card: { secure: true },
      }),
      signal: AbortSignal.timeout(8000),
    });
  } catch {
    await transactionRef.update({
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return sendJson(response, 502, {
      error: 'Could not reach Midtrans Sandbox.',
    });
  }

  if (!midtransResponse.ok) {
    await transactionRef.update({
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return sendJson(response, 502, {
      error: midtransResponse.status === 401
        ? 'Midtrans Sandbox rejected the Server Key (HTTP 401). Check that MIDTRANS_SERVER_KEY is the active Sandbox Server Key.'
        : `Midtrans Sandbox could not create the test checkout (HTTP ${midtransResponse.status}).`,
    });
  }

  let checkout;
  try {
    checkout = await midtransResponse.json();
  } catch {
    await transactionRef.update({
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return sendJson(response, 502, {
      error: 'Midtrans Sandbox returned an invalid response.',
    });
  }

  let redirectUrl;
  try {
    redirectUrl = new URL(checkout.redirect_url);
  } catch {
    await transactionRef.update({
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return sendJson(response, 502, {
      error: 'Midtrans Sandbox returned an invalid checkout URL.',
    });
  }

  if (
    typeof checkout.token !== 'string' ||
    redirectUrl.protocol !== 'https:' ||
    redirectUrl.hostname !== MIDTRANS_CHECKOUT_HOST
  ) {
    await transactionRef.update({
      status: 'failed',
      updatedAt: FieldValue.serverTimestamp(),
    });
    return sendJson(response, 502, {
      error: 'Midtrans Sandbox returned incomplete checkout data.',
    });
  }

  try {
    await db.runTransaction(async (transaction) => {
      const snapshot = await transaction.get(transactionRef);
      if (snapshot.data()?.status === 'initiating') {
        transaction.update(transactionRef, {
          status: 'pending',
          updatedAt: FieldValue.serverTimestamp(),
        });
      }
    });
  } catch {
    return sendJson(response, 503, {
      error: 'Checkout was created, but its test record could not be updated.',
    });
  }

  return sendJson(response, 201, {
    orderId,
    billId: orderId,
    amount: TEST_AMOUNT_IDR,
    currency: 'IDR',
    token: checkout.token,
    redirectUrl: redirectUrl.toString(),
    environment: 'sandbox',
  });
}
