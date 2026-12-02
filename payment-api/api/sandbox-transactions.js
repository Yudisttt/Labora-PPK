// Lists isolated sandbox records only; not the app's payment history.
import { getDatabase } from '../lib/firebase.js';
import { getTestToken, hasValidTestToken } from '../lib/sandbox-auth.js';

function sendJson(response, statusCode, body) {
  response.setHeader('Cache-Control', 'no-store');
  return response.status(statusCode).json(body);
}

export default async function handler(request, response) {
  if (request.method !== 'GET') {
    response.setHeader('Allow', 'GET');
    return sendJson(response, 405, { error: 'Method not allowed.' });
  }

  const testToken = getTestToken();
  if (!testToken) {
    return sendJson(response, 503, {
      error: 'Sandbox checkout is not configured.',
    });
  }
  if (!hasValidTestToken(request, testToken)) {
    return sendJson(response, 401, { error: 'Unauthorized.' });
  }

  try {
    const snapshot = await getDatabase()
      .collection('sandboxTransactions')
      .orderBy('createdAt', 'desc')
      .limit(25)
      .get();

    return sendJson(response, 200, {
      transactions: snapshot.docs.map((document) => ({
        id: document.id,
        ...document.data(),
      })),
    });
  } catch {
    return sendJson(response, 503, {
      error: 'Could not read sandbox test transactions.',
    });
  }
}
