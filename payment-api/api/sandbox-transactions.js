// Lists isolated sandbox records only; not the app's payment history.
import { getDatabase } from '../lib/firebase.js';
import { resolveSandboxIdentity } from '../lib/sandbox-auth.js';

function sendJson(response, statusCode, body) {
  response.setHeader('Cache-Control', 'no-store');
  return response.status(statusCode).json(body);
}

export default async function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const identity = await resolveSandboxIdentity(request);
  if (!identity) {
    return sendJson(response, 401, { error: 'Unauthorized.' });
  }

  try {
    const transactions = getDatabase().collection('sandboxTransactions');
    const snapshot = identity.isManualTest
      ? await transactions.orderBy('createdAt', 'desc').limit(25).get()
      : await transactions.where('userId', '==', identity.userId).get();
    const documents = [...snapshot.docs];
    if (!identity.isManualTest) {
      documents.sort(
        (left, right) =>
          (right.data().createdAt?.toMillis?.() ?? 0) -
          (left.data().createdAt?.toMillis?.() ?? 0),
      );
    }

    return sendJson(response, 200, {
      transactions: documents.slice(0, 25).map((document) => ({
        id: document.id,
        ...document.data(),
        createdAt: document.data().createdAt?.toDate?.().toISOString() ?? null,
        updatedAt: document.data().updatedAt?.toDate?.().toISOString() ?? null,
      })),
    });
  } catch {
    return sendJson(response, 503, {
      error: 'Could not read sandbox test transactions.',
    });
  }
}
