import { createRemoteJWKSet, jwtVerify } from 'jose';

import {
  beginTransaction,
  commitCreates,
  getCollection,
  getDocuments,
  rollbackTransaction,
} from './firestore.js';

const firebaseKeys = createRemoteJWKSet(
  new URL('https://www.googleapis.com/service_accounts/v1/jwk/securetoken@system.gserviceaccount.com'),
);
const FIRESTORE_SCOPE = 'https://www.googleapis.com/auth/datastore';
let cachedAccessToken;

class RequestError extends Error {
  constructor(status, reason) {
    super(reason);
    this.status = status;
    this.reason = reason;
  }
}

function corsHeaders(request, env) {
  const origin = request.headers.get('origin');
  const allowedOrigins = (env.ALLOWED_ORIGINS ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);

  if (origin && allowedOrigins.length && !allowedOrigins.includes(origin)) {
    throw new RequestError(403, 'unauthorized');
  }

  const headers = new Headers({
    'content-type': 'application/json; charset=utf-8',
    'cache-control': 'no-store',
  });
  if (origin && allowedOrigins.includes(origin)) {
    headers.set('access-control-allow-origin', origin);
    headers.set('vary', 'Origin');
    headers.set('access-control-allow-methods', 'POST, OPTIONS');
    headers.set('access-control-allow-headers', 'Authorization, Content-Type');
  }
  return headers;
}

function jsonResponse(data, status, headers) {
  return new Response(JSON.stringify(data), { status, headers });
}

function decodeBase64Url(value) {
  const base64 = value.replace(/-/g, '+').replace(/_/g, '/');
  const binary = atob(base64 + '='.repeat((4 - base64.length % 4) % 4));
  return Uint8Array.from(binary, (char) => char.charCodeAt(0));
}

function encodeBase64Url(value) {
  const bytes = typeof value === 'string' ? new TextEncoder().encode(value) : value;
  let binary = '';
  for (const byte of bytes) binary += String.fromCharCode(byte);
  return btoa(binary).replace(/=/g, '').replace(/\+/g, '-').replace(/\//g, '_');
}

async function getGoogleAccessToken(env) {
  if (
    cachedAccessToken &&
    cachedAccessToken.expiresAt > Date.now() + 60_000
  ) {
    return cachedAccessToken.value;
  }

  if (!env.FIREBASE_SERVICE_ACCOUNT_EMAIL || !env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY) {
    throw new Error('Firestore service account secrets are not configured.');
  }

  const now = Math.floor(Date.now() / 1000);
  const header = encodeBase64Url(JSON.stringify({ alg: 'RS256', typ: 'JWT' }));
  const claims = encodeBase64Url(JSON.stringify({
    iss: env.FIREBASE_SERVICE_ACCOUNT_EMAIL,
    scope: FIRESTORE_SCOPE,
    aud: 'https://oauth2.googleapis.com/token',
    iat: now,
    exp: now + 3600,
  }));
  const signingInput = `${header}.${claims}`;
  const pem = env.FIREBASE_SERVICE_ACCOUNT_PRIVATE_KEY.replace(/\\n/g, '\n');
  const base64 = pem
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s/g, '');
  const key = await crypto.subtle.importKey(
    'pkcs8',
    decodeBase64Url(base64.replace(/\+/g, '-').replace(/\//g, '_')),
    { name: 'RSASSA-PKCS1-v1_5', hash: 'SHA-256' },
    false,
    ['sign'],
  );
  const signature = await crypto.subtle.sign(
    'RSASSA-PKCS1-v1_5',
    key,
    new TextEncoder().encode(signingInput),
  );
  const assertion = `${signingInput}.${encodeBase64Url(new Uint8Array(signature))}`;
  const response = await fetch('https://oauth2.googleapis.com/token', {
    method: 'POST',
    headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({
      grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer',
      assertion,
    }),
  });
  if (!response.ok) {
    throw new Error(`Google OAuth token request failed with HTTP ${response.status}.`);
  }
  const payload = await response.json();
  if (typeof payload.access_token !== 'string' || typeof payload.expires_in !== 'number') {
    throw new Error('Google OAuth returned an invalid access token response.');
  }
  cachedAccessToken = {
    value: payload.access_token,
    expiresAt: Date.now() + payload.expires_in * 1000,
  };
  return cachedAccessToken.value;
}

async function verifyPraktikan(request, projectId) {
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    throw new RequestError(401, 'unauthorized');
  }

  let payload;
  try {
    ({ payload } = await jwtVerify(
      authorization.slice('Bearer '.length),
      firebaseKeys,
      {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      },
    ));
  } catch {
    throw new RequestError(401, 'unauthorized');
  }

  if (
    typeof payload.sub !== 'string' ||
    !payload.sub ||
    payload.firebase?.sign_in_provider === 'anonymous'
  ) {
    throw new RequestError(401, 'unauthorized');
  }
  return payload.sub;
}

async function verifyUser(request, projectId) {
  const authorization = request.headers.get('authorization') ?? '';
  if (!authorization.startsWith('Bearer ')) {
    throw new RequestError(401, 'unauthorized');
  }
  try {
    const { payload } = await jwtVerify(
      authorization.slice('Bearer '.length),
      firebaseKeys,
      {
        issuer: `https://securetoken.google.com/${projectId}`,
        audience: projectId,
      },
    );
    if (typeof payload.sub !== 'string' || !payload.sub) {
      throw new RequestError(401, 'unauthorized');
    }
    return payload.sub;
  } catch (error) {
    if (error instanceof RequestError) throw error;
    throw new RequestError(401, 'unauthorized');
  }
}

function normalizeLabName(value) {
  return value
    .replace(/\([^)]*\)/g, ' ')
    .replace(/\./g, '')
    .trim()
    .replace(/\s+/g, ' ')
    .toLowerCase();
}

function labCoreName(value) {
  let core = normalizeLabName(value);
  const prefix = /^(laboratorium|ruang praktikum|ruang|lab)\s+/;
  while (prefix.test(core)) core = core.replace(prefix, '');
  return core;
}

const LAB_ALIASES = {
  a: ['komputer a'],
  'komputer a': ['a'],
  b: ['komputer b'],
  'komputer b': ['b'],
  c: ['komputer c'],
  'komputer c': ['c'],
  d: ['multimedia'],
  multimedia: ['d'],
};

function findLaboratory(laboratories, roomName) {
  const core = labCoreName(roomName);
  const acceptable = new Set([core, ...(LAB_ALIASES[core] ?? [])]);
  return laboratories.find((laboratory) =>
    typeof laboratory.name === 'string' &&
    acceptable.has(labCoreName(laboratory.name)),
  );
}

function haversineDistanceMeters(first, second) {
  const radians = (degrees) => degrees * Math.PI / 180;
  const latitudeDifference = radians(second.latitude - first.latitude);
  const longitudeDifference = radians(second.longitude - first.longitude);
  const value = Math.min(1, Math.sin(latitudeDifference / 2) ** 2 +
    Math.cos(radians(first.latitude)) *
    Math.cos(radians(second.latitude)) *
    Math.sin(longitudeDifference / 2) ** 2);
  return 6_371_000 * 2 * Math.atan2(Math.sqrt(value), Math.sqrt(1 - value));
}

function parseScheduleDateTime(dateValue, timeValue) {
  if (
    typeof dateValue !== 'string' ||
    !/^\d{4}-\d{2}-\d{2}/.test(dateValue) ||
    typeof timeValue !== 'string' ||
    !/^([01]\d|2[0-3]):[0-5]\d$/.test(timeValue)
  ) {
    return null;
  }
  const [year, month, day] = dateValue.slice(0, 10).split('-').map(Number);
  const [hours, minutes] = timeValue.split(':').map(Number);
  const daysInMonth = month >= 1 && month <= 12
    ? new Date(Date.UTC(year, month, 0)).getUTCDate()
    : 0;
  if (!year || day < 1 || day > daysInMonth) return null;
  return Date.UTC(year, month - 1, day, hours - 7, minutes);
}

function checkedInWithinSchedule(schedule, now) {
  const start = parseScheduleDateTime(schedule.date, schedule.startTime);
  const end = parseScheduleDateTime(schedule.date, schedule.endTime);
  return start !== null && end !== null && end > start && now >= start && now < end;
}

function timestampMillis(value) {
  if (value instanceof Date) return value.getTime();
  return typeof value === 'string' ? Date.parse(value) : NaN;
}

function validateLocation(location) {
  if (
    !Number.isFinite(location?.latitude) ||
    location.latitude < -90 ||
    location.latitude > 90 ||
    !Number.isFinite(location?.longitude) ||
    location.longitude < -180 ||
    location.longitude > 180 ||
    !Number.isFinite(location?.accuracy) ||
    location.accuracy < 0
  ) {
    throw new RequestError(400, 'location-unavailable');
  }
  if (location.accuracy > 50) throw new RequestError(400, 'location-inaccurate');
}

function getSessionPolicy(sessionDocument) {
  const sessionStartMillis = timestampMillis(
    sessionDocument.startedAt ?? sessionDocument.openedAt,
  );
  const gracePeriodMinutes = sessionDocument.gracePeriodMinutes ?? 5;
  const fineAmount = sessionDocument.fineAmount ?? 5000;
  if (
    !Number.isFinite(sessionStartMillis) ||
    !Number.isSafeInteger(gracePeriodMinutes) ||
    gracePeriodMinutes < 0 ||
    !Number.isSafeInteger(fineAmount) ||
    fineAmount < 1
  ) {
    throw new RequestError(409, 'unknown-session');
  }
  return { sessionStartMillis, gracePeriodMinutes, fineAmount };
}

function isLateAt(checkedInAt, sessionDocument) {
  const { sessionStartMillis, gracePeriodMinutes } = getSessionPolicy(sessionDocument);
  return checkedInAt.getTime() >
    sessionStartMillis + gracePeriodMinutes * 60_000;
}

function resolveScheduleScope(schedule) {
  const classId = typeof schedule?.classId === 'string' ? schedule.classId.trim() : '';
  const labGroupId = typeof schedule?.labGroupId === 'string' ? schedule.labGroupId.trim() : '';
  return { classId, labGroupId };
}

function hasStudentEnrollment(scope, participantDoc, labMemberDoc) {
  const enrolledByClass = Boolean(scope.classId && participantDoc);
  const enrolledByLabGroup = Boolean(
    scope.labGroupId && labMemberDoc && labMemberDoc.role !== 'asprak',
  );
  return enrolledByClass || enrolledByLabGroup;
}

function hasAssistantAccess(schedule, scope, assistantId, labAsprakDoc) {
  if (schedule?.assistantId === assistantId) return true;
  return Boolean(
    scope.labGroupId && labAsprakDoc && labAsprakDoc.role === 'asprak',
  );
}

async function loadScheduleAccessDocs(
  projectId,
  accessToken,
  transactionId,
  scope,
  studentUserId,
  { assistantId, needsAsprakLookup = false, extraPaths = [] } = {},
) {
  const paths = [];
  const participantIdx = scope.classId
    ? paths.push(['participants', `${scope.classId}_${studentUserId}`]) - 1
    : -1;
  const labMemberIdx = scope.labGroupId
    ? paths.push(['labMembers', `${scope.labGroupId}_${studentUserId}`]) - 1
    : -1;
  const asprakIdx = needsAsprakLookup && scope.labGroupId && assistantId
    ? paths.push(['labMembers', `${scope.labGroupId}_${assistantId}`]) - 1
    : -1;
  const extraStart = paths.length;
  paths.push(...extraPaths);

  const docs = await getDocuments(projectId, accessToken, transactionId, paths);
  return {
    participantDoc: participantIdx >= 0 ? docs[participantIdx] : null,
    labMemberDoc: labMemberIdx >= 0 ? docs[labMemberIdx] : null,
    labAsprakDoc: asprakIdx >= 0 ? docs[asprakIdx] : null,
    extraDocs: docs.slice(extraStart),
  };
}

export {
  checkedInWithinSchedule,
  findLaboratory,
  hasAssistantAccess,
  hasStudentEnrollment,
  haversineDistanceMeters,
  isLateAt,
  parseScheduleDateTime,
  resolveScheduleScope,
};

async function handleCheckIn(request, env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not configured.');
  const userId = await verifyPraktikan(request, projectId);

  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > 8192) throw new RequestError(413, 'unknown-session');
  let input;
  try {
    input = await request.json();
  } catch {
    throw new RequestError(400, 'unknown-session');
  }
  if (
    typeof input.sessionId !== 'string' ||
    !input.sessionId ||
    input.sessionId.length > 200 ||
    input.sessionId.includes('/') ||
    (input.userId !== undefined && input.userId !== userId)
  ) {
    throw new RequestError(400, 'unknown-session');
  }
  validateLocation(input.location);
  if (input.attendanceCode !== undefined && typeof input.attendanceCode !== 'string') {
    throw new RequestError(400, 'invalid-qr');
  }

  const accessToken = await getGoogleAccessToken(env);
  const transactionId = await beginTransaction(projectId, accessToken);
  let transactionOpen = true;
  try {
    const sessionId = input.sessionId;
    const attendanceId = `${sessionId}_${userId}`;
    const [[userDocument, sessionDocument, attendanceDocument], laboratories] = await Promise.all([
      getDocuments(projectId, accessToken, transactionId, [
        ['users', userId],
        ['sessions', sessionId],
        ['attendance', attendanceId],
      ]),
      getCollection(projectId, accessToken, 'laboratories'),
    ]);

    if (!userDocument || userDocument.role !== 'praktikan') {
      throw new RequestError(403, 'invalid-role');
    }
    if (!sessionDocument) throw new RequestError(404, 'unknown-session');
    if (sessionDocument.status !== 'open') throw new RequestError(409, 'not-open');
    if (attendanceDocument) {
      throw new RequestError(409, attendanceDocument.status === 'excused'
        ? 'excused'
        : 'already-checked-in');
    }

    const scheduleId = sessionDocument.scheduleId;
    if (typeof scheduleId !== 'string' || !scheduleId || scheduleId.includes('/')) {
      throw new RequestError(404, 'unknown-session');
    }

    const [schedule] = await getDocuments(
      projectId,
      accessToken,
      transactionId,
      [['schedules', scheduleId]],
    );
    if (!schedule) throw new RequestError(404, 'unknown-session');
    const scope = resolveScheduleScope(schedule);
    if (!scope.classId && !scope.labGroupId) {
      throw new RequestError(404, 'unknown-session');
    }

    const { participantDoc, labMemberDoc, extraDocs } = await loadScheduleAccessDocs(
      projectId,
      accessToken,
      transactionId,
      scope,
      userId,
      {
        extraPaths: input.attendanceCode
          ? [[`sessions/${sessionId}/attendanceCodes`, input.attendanceCode]]
          : [],
      },
    );
    if (!hasStudentEnrollment(scope, participantDoc, labMemberDoc)) {
      throw new RequestError(403, 'unauthorized');
    }
    const [attendanceCode] = extraDocs;

    if (input.attendanceCode) {
      const code = attendanceCode;
      const sessionOpenedAt = timestampMillis(sessionDocument.openedAt);
      if (
        !code ||
        code.sessionId !== sessionId ||
        timestampMillis(code.openedAt) !== sessionOpenedAt
      ) {
        throw new RequestError(400, 'invalid-qr');
      }
    }

    if (!checkedInWithinSchedule(schedule, Date.now())) {
      throw new RequestError(400, 'outside-window');
    }

    const laboratory = findLaboratory(laboratories, schedule.ruang ?? '');
    if (
      !laboratory ||
      !Number.isFinite(laboratory.latitude) ||
      !Number.isFinite(laboratory.longitude) ||
      !Number.isFinite(laboratory.radius) ||
      laboratory.radius <= 0
    ) {
      throw new RequestError(409, 'laboratory-unconfigured');
    }
    if (input.location.accuracy > laboratory.radius) {
      throw new RequestError(400, 'location-inaccurate');
    }
    if (
      haversineDistanceMeters(input.location, laboratory) > laboratory.radius
    ) {
      throw new RequestError(403, 'outside-radius');
    }

    const checkedInAt = new Date();
    const { fineAmount } = getSessionPolicy(sessionDocument);
    const late = isLateAt(checkedInAt, sessionDocument);
    const attendanceFields = {
      sessionId,
      userId,
      status: 'present',
      checkedInAt,
      latitude: input.location.latitude,
      longitude: input.location.longitude,
      accuracy: input.location.accuracy,
      punctuality: late ? 'late' : 'on-time',
      ...(input.attendanceCode ? { attendanceCode: input.attendanceCode } : {}),
    };
    const documentsToCreate = [{
      collection: 'attendance',
      id: attendanceId,
      fields: attendanceFields,
    }];
    if (late) {
      documentsToCreate.push({
        collection: 'lateFines',
        id: attendanceId,
        fields: {
          attendanceId,
          sessionId,
          userId,
          amount: fineAmount,
          status: 'unpaid',
          createdAt: checkedInAt,
        },
      });
      documentsToCreate.push({
        collection: `users/${userId}/notifications`,
        id: `fine_${attendanceId}`,
        fields: {
          title: 'Tagihan denda baru',
          body: `Denda praktikum sebesar Rp${fineAmount.toLocaleString('id-ID')} telah diterbitkan.`,
          type: 'fine_bill_created',
          destination: 'praktikan/pembayaran',
          createdAt: checkedInAt,
        },
      });
    }

    await commitCreates(projectId, accessToken, transactionId, documentsToCreate);
    transactionOpen = false;
    return {
      ok: true,
      record: {
        id: attendanceId,
        sessionId,
        userId,
        status: 'present',
        checkedInAt: checkedInAt.toISOString(),
        excusedAt: null,
        permissionRequestId: null,
        manualReason: null,
        manualBy: null,
        manualAt: null,
        punctuality: late ? 'late' : 'on-time',
      },
      late,
    };
  } catch (error) {
    if (transactionOpen) {
      await rollbackTransaction(projectId, accessToken, transactionId).catch((rollbackError) => {
        console.warn('Firestore transaction rollback failed:', rollbackError);
      });
    }
    throw error;
  }
}

async function handleManualAttendance(request, env) {
  const projectId = env.FIREBASE_PROJECT_ID;
  if (!projectId) throw new Error('FIREBASE_PROJECT_ID is not configured.');
  const assistantId = await verifyUser(request, projectId);

  let input;
  try {
    input = await request.json();
  } catch {
    throw new RequestError(400, 'unknown-session');
  }
  if (
    typeof input.sessionId !== 'string' ||
    !input.sessionId ||
    input.sessionId.includes('/') ||
    typeof input.userId !== 'string' ||
    !input.userId ||
    input.userId.includes('/') ||
    !['present', 'absent', 'excused'].includes(input.status) ||
    (input.status === 'excused' && !['izin', 'sakit'].includes(input.manualReason)) ||
    (input.status !== 'excused' && input.manualReason !== undefined)
  ) {
    throw new RequestError(400, 'unknown-session');
  }

  const accessToken = await getGoogleAccessToken(env);
  const transactionId = await beginTransaction(projectId, accessToken);
  let transactionOpen = true;
  try {
    const attendanceId = `${input.sessionId}_${input.userId}`;
    const [assistant, session, existingAttendance] = await getDocuments(
      projectId,
      accessToken,
      transactionId,
      [
        ['users', assistantId],
        ['sessions', input.sessionId],
        ['attendance', attendanceId],
      ],
    );
    if (!assistant || assistant.role !== 'asisten') {
      throw new RequestError(403, 'invalid-role');
    }
    if (!session || session.status !== 'open') {
      throw new RequestError(409, 'not-open');
    }
    if (existingAttendance) {
      throw new RequestError(409, 'already-checked-in');
    }
    if (typeof session.scheduleId !== 'string' || !session.scheduleId) {
      throw new RequestError(404, 'unknown-session');
    }

    const [schedule] = await getDocuments(
      projectId,
      accessToken,
      transactionId,
      [['schedules', session.scheduleId]],
    );
    if (!schedule) {
      throw new RequestError(403, 'unauthorized');
    }
    const scope = resolveScheduleScope(schedule);
    if (!scope.classId && !scope.labGroupId) {
      throw new RequestError(404, 'unknown-session');
    }

    const { participantDoc, labMemberDoc, labAsprakDoc } = await loadScheduleAccessDocs(
      projectId,
      accessToken,
      transactionId,
      scope,
      input.userId,
      {
        assistantId,
        needsAsprakLookup: schedule.assistantId !== assistantId,
      },
    );
    if (!hasAssistantAccess(schedule, scope, assistantId, labAsprakDoc)) {
      throw new RequestError(403, 'unauthorized');
    }
    if (!hasStudentEnrollment(scope, participantDoc, labMemberDoc)) {
      throw new RequestError(403, 'unauthorized');
    }

    const now = new Date();
    const fields = {
      sessionId: input.sessionId,
      userId: input.userId,
      status: input.status,
      checkedInAt: input.status === 'present' ? now : null,
      manualBy: assistantId,
      ...(input.status === 'absent' ? { manualAt: now } : {}),
      ...(input.status === 'excused'
        ? { excusedAt: now, manualReason: input.manualReason }
        : {}),
    };
    const documentsToCreate = [{
      collection: 'attendance',
      id: attendanceId,
      fields,
    }];
    let late = false;
    if (input.status === 'present') {
      late = isLateAt(now, session);
      if (late) {
        const { fineAmount } = getSessionPolicy(session);
        documentsToCreate[0].fields.punctuality = 'late';
        documentsToCreate.push({
          collection: 'lateFines',
          id: attendanceId,
          fields: {
            attendanceId,
            sessionId: input.sessionId,
            userId: input.userId,
            amount: fineAmount,
            status: 'unpaid',
            createdAt: now,
          },
        });
        documentsToCreate.push({
          collection: `users/${input.userId}/notifications`,
          id: `fine_${attendanceId}`,
          fields: {
            title: 'Tagihan denda baru',
            body: `Denda praktikum sebesar Rp${fineAmount.toLocaleString('id-ID')} telah diterbitkan.`,
            type: 'fine_bill_created',
            destination: 'praktikan/pembayaran',
            createdAt: now,
          },
        });
      } else {
        documentsToCreate[0].fields.punctuality = 'on-time';
      }
    }

    await commitCreates(projectId, accessToken, transactionId, documentsToCreate);
    transactionOpen = false;
    return { ok: true, late };
  } catch (error) {
    if (transactionOpen) {
      await rollbackTransaction(projectId, accessToken, transactionId).catch((rollbackError) => {
        console.warn('Firestore transaction rollback failed:', rollbackError);
      });
    }
    throw error;
  }
}

export default {
  async fetch(request, env) {
    let headers;
    try {
      headers = corsHeaders(request, env);
    } catch (error) {
      return jsonResponse({ error: error.reason }, error.status, new Headers({
        'content-type': 'application/json; charset=utf-8',
      }));
    }

    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers });
    const url = new URL(request.url);
    if (request.method === 'GET' && url.pathname === '/healthz') {
      return jsonResponse({ status: 'ok' }, 200, headers);
    }
    if (
      request.method !== 'POST' ||
      !['/v1/check-in', '/v1/manual-attendance'].includes(url.pathname)
    ) {
      return jsonResponse({ error: 'not-found' }, 404, headers);
    }

    try {
      const result = url.pathname === '/v1/check-in'
        ? await handleCheckIn(request, env)
        : await handleManualAttendance(request, env);
      return jsonResponse(result, 200, headers);
    } catch (error) {
      if (error instanceof RequestError) {
        return jsonResponse({ error: error.reason }, error.status, headers);
      }
      if (error.status === 409) {
        return jsonResponse({ error: 'already-checked-in' }, 409, headers);
      }
      console.error('Attendance Worker failed:', error);
      return jsonResponse({ error: 'service-unavailable' }, 500, headers);
    }
  },
};
