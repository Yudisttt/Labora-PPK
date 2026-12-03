function encodeValue(value) {
  if (value === null) return { nullValue: null };
  if (typeof value === 'string') return { stringValue: value };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (Number.isInteger(value)) return { integerValue: String(value) };
  if (typeof value === 'number') return { doubleValue: value };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) {
    return { arrayValue: { values: value.map(encodeValue) } };
  }
  if (typeof value === 'object') {
    return { mapValue: { fields: encodeFields(value) } };
  }
  throw new TypeError(`Unsupported Firestore value: ${typeof value}`);
}

function encodeFields(data) {
  return Object.fromEntries(
    Object.entries(data).map(([key, value]) => [key, encodeValue(value)]),
  );
}

export function decodeValue(value) {
  if ('stringValue' in value) return value.stringValue;
  if ('booleanValue' in value) return value.booleanValue;
  if ('integerValue' in value) return Number(value.integerValue);
  if ('doubleValue' in value) return value.doubleValue;
  if ('timestampValue' in value) return new Date(value.timestampValue);
  if ('nullValue' in value) return null;
  if ('arrayValue' in value) return (value.arrayValue.values ?? []).map(decodeValue);
  if ('mapValue' in value) return decodeFields(value.mapValue.fields ?? {});
  return undefined;
}

function decodeFields(fields = {}) {
  return Object.fromEntries(
    Object.entries(fields).map(([key, value]) => [key, decodeValue(value)]),
  );
}

function documentName(projectId, collectionName, documentId) {
  const documentPath = [...collectionName.split('/'), documentId]
    .map(encodeURIComponent)
    .join('/');
  return `projects/${projectId}/databases/(default)/documents/${documentPath}`;
}

function documentUrl(projectId, collectionName, documentId, transactionId) {
  const path = `projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${collectionName.split('/').map(encodeURIComponent).join('/')}/${encodeURIComponent(documentId)}`;
  const url = new URL(`https://firestore.googleapis.com/v1/${path}`);
  if (transactionId) url.searchParams.set('transaction', transactionId);
  return url;
}

function decodeDocument(document) {
  return document
    ? { id: document.name.split('/').at(-1), ...decodeFields(document.fields) }
    : null;
}

function assertSuccessful(response, operation) {
  if (response.ok) return;
  const error = new Error(`${operation} failed with HTTP ${response.status}.`);
  error.status = response.status;
  throw error;
}

export async function beginTransaction(projectId, accessToken) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:beginTransaction`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ options: { readWrite: {} } }),
  });
  assertSuccessful(response, 'Starting Firestore transaction');
  const payload = await response.json();
  if (typeof payload.transaction !== 'string') {
    throw new Error('Firestore did not return a transaction ID.');
  }
  return payload.transaction;
}

export async function getDocuments(projectId, accessToken, transactionId, paths) {
  return Promise.all(paths.map(async ([collectionName, id]) => {
    const response = await fetch(
      documentUrl(projectId, collectionName, id, transactionId),
      { headers: { authorization: `Bearer ${accessToken}` } },
    );
    if (response.status === 404) return null;
    assertSuccessful(response, `Reading Firestore document ${collectionName}/${id}`);
    return decodeDocument(await response.json());
  }));
}

export async function getCollection(projectId, accessToken, collectionName) {
  const url = new URL(
    `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents/${encodeURIComponent(collectionName)}`,
  );
  url.searchParams.set('pageSize', '1000');
  const documents = [];
  let pageToken;
  do {
    if (pageToken) url.searchParams.set('pageToken', pageToken);
    const response = await fetch(url, {
      headers: { authorization: `Bearer ${accessToken}` },
    });
    assertSuccessful(response, `Reading Firestore collection ${collectionName}`);
    const payload = await response.json();
    documents.push(...(payload.documents ?? []).map(decodeDocument));
    pageToken = payload.nextPageToken;
  } while (pageToken);
  return documents;
}

export async function commitCreates(projectId, accessToken, transactionId, documents) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:commit`;
  const response = await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      transaction: transactionId,
      writes: documents.map(({ collection: collectionName, id, fields }) => ({
        update: {
          name: documentName(projectId, collectionName, id),
          fields: encodeFields(fields),
        },
        currentDocument: { exists: false },
      })),
    }),
  });
  assertSuccessful(response, 'Committing Firestore attendance');
  return response.json();
}

export async function rollbackTransaction(projectId, accessToken, transactionId) {
  const url = `https://firestore.googleapis.com/v1/projects/${encodeURIComponent(projectId)}/databases/(default)/documents:rollback`;
  await fetch(url, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${accessToken}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({ transaction: transactionId }),
  });
}
