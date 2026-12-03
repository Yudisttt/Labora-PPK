import {
  Timestamp,
  collection,
  doc,
  getDocs,
  onSnapshot,
  query,
  runTransaction,
  serverTimestamp,
  setDoc,
  getDoc,
  where,
  type DocumentData,
  type QuerySnapshot,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseAuth, getFirebaseDb } from '@/services/firebase';
import { fetchLaboratories, resolveLaboratoryForRoom } from '@/services/laboratories';
import { getPracticumWindowState } from '@/utils/practicum-window';

import type {
  AttendanceRecord,
  CheckInLocation,
  CheckInFailureReason,
  CheckInResult,
  LaboratoryLocation,
  LateFine,
  Session,
  SessionStatus,
} from '@/types';

type SessionDocument = {
  scheduleId?: unknown;
  status?: unknown;
  openedAt?: unknown;
  closedAt?: unknown;
};

export async function getLaboratoryForRoom(
  roomName: string,
): Promise<LaboratoryLocation | null> {
  const laboratories = await fetchLaboratories();
  const laboratory = resolveLaboratoryForRoom(laboratories, roomName);
  if (!laboratory) return null;
  return {
    id: laboratory.id,
    name: laboratory.name,
    latitude: laboratory.latitude,
    longitude: laboratory.longitude,
    radius: laboratory.radius,
  };
}

type AttendanceDocument = {
  sessionId?: unknown;
  userId?: unknown;
  status?: unknown;
  checkedInAt?: unknown;
  excusedAt?: unknown;
  permissionRequestId?: unknown;
  manualReason?: unknown;
  manualBy?: unknown;
  manualAt?: unknown;
  punctuality?: unknown;
};

function toIsoString(value: unknown): string | null {
  if (value instanceof Timestamp) {
    return value.toDate().toISOString();
  }

  if (typeof value === 'string' && value.length > 0) {
    return value;
  }

  return null;
}

function toSessionStatus(value: unknown): SessionStatus {
  if (value === 'open' || value === 'closed') {
    return value;
  }

  return 'scheduled';
}

function toSession(id: string, data: SessionDocument): Session {
  return {
    id,
    scheduleId: typeof data.scheduleId === 'string' ? data.scheduleId : '',
    status: toSessionStatus(data.status),
    openedAt: toIsoString(data.openedAt),
    closedAt: toIsoString(data.closedAt),
  };
}

function toAttendance(
  id: string,
  data: AttendanceDocument,
): AttendanceRecord | null {
  const sessionId = typeof data.sessionId === 'string' ? data.sessionId : '';
  const userId = typeof data.userId === 'string' ? data.userId : '';
  const checkedInAt = toIsoString(data.checkedInAt);
  const status = data.status === 'excused' || data.status === 'absent'
    ? data.status
    : 'present';
  const excusedAt = toIsoString(data.excusedAt);
  const manualAt = toIsoString(data.manualAt);

  if (!sessionId || !userId || (status === 'present' && !checkedInAt)) {
    return null;
  }

  return {
    id,
    sessionId,
    userId,
    status,
    checkedInAt,
    excusedAt,
    permissionRequestId:
      typeof data.permissionRequestId === 'string'
        ? data.permissionRequestId
        : null,
    manualReason: data.manualReason === 'izin' || data.manualReason === 'sakit' ? data.manualReason : null,
    manualBy: typeof data.manualBy === 'string' ? data.manualBy : null,
    manualAt,
    punctuality: data.punctuality === 'late' || data.punctuality === 'on-time' ? data.punctuality : null,
  };
}

function collectAttendance(
  snapshot: QuerySnapshot<DocumentData, DocumentData>,
): AttendanceRecord[] {
  return snapshot.docs
    .map((item) => toAttendance(item.id, item.data() as AttendanceDocument))
    .filter((item): item is AttendanceRecord => item !== null)
    .sort((a, b) =>
      (a.checkedInAt ?? a.excusedAt ?? '').localeCompare(
        b.checkedInAt ?? b.excusedAt ?? '',
      ),
    );
}

export function subscribeToSessions(
  onData: (sessions: Session[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'sessions'),
    (snapshot) => {
      onData(
        snapshot.docs.map((item) =>
          toSession(item.id, item.data() as SessionDocument),
        ),
      );
    },
    (error) => onError(error),
  );
}

export function subscribeToAttendanceForSession(
  sessionId: string,
  onData: (records: AttendanceRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(getFirebaseDb(), 'attendance'), where('sessionId', '==', sessionId)),
    (snapshot) => onData(collectAttendance(snapshot)),
    (error) => onError(error),
  );
}

export function subscribeToAttendanceForUser(
  userId: string,
  onData: (records: AttendanceRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(getFirebaseDb(), 'attendance'), where('userId', '==', userId)),
    (snapshot) => onData(collectAttendance(snapshot)),
    (error) => onError(error),
  );
}

export async function openSession(sessionId: string): Promise<void> {
  const db = getFirebaseDb();
  const sessionRef = doc(db, 'sessions', sessionId);

  await runTransaction(db, async (transaction) => {
    const sessionSnapshot = await transaction.get(sessionRef);

    if (!sessionSnapshot.exists()) {
      throw new Error('Sesi tidak ditemukan.');
    }

    if (toSessionStatus(sessionSnapshot.data().status) === 'open') {
      throw new Error('Sesi sudah dibuka.');
    }

    const scheduleId = sessionSnapshot.data().scheduleId;

    if (typeof scheduleId !== 'string' || !scheduleId) {
      throw new Error('Sesi tidak memiliki jadwal yang valid.');
    }

    const scheduleSnapshot = await transaction.get(
      doc(db, 'schedules', scheduleId),
    );

    if (!scheduleSnapshot.exists()) {
      throw new Error('Jadwal sesi tidak ditemukan.');
    }

    const scheduleData = scheduleSnapshot.data();
    const date = scheduleData.date;
    const startTime = scheduleData.startTime;
    const endTime = scheduleData.endTime;

    if (
      typeof date !== 'string' ||
      typeof startTime !== 'string' ||
      typeof endTime !== 'string'
    ) {
      throw new Error('Jadwal sesi tidak lengkap.');
    }

    const window = getPracticumWindowState({ date, startTime, endTime });

    if (window.phase === 'before') {
      throw new Error(
        `Sesi belum dapat dibuka. Praktikum dimulai pukul ${startTime}.`,
      );
    }

    if (window.phase === 'after') {
      throw new Error(
        `Waktu praktikum sudah berakhir pukul ${endTime}. Sesi tidak dapat dibuka.`,
      );
    }

    if (window.phase === 'invalid') {
      throw new Error('Jadwal sesi tidak valid sehingga sesi tidak dapat dibuka.');
    }

    const session = sessionSnapshot.data();
    const labGroupId =
      typeof scheduleData.labGroupId === 'string'
        ? scheduleData.labGroupId.trim()
        : '';
    const policy = session.startedAt
      ? null
      : await transaction.get(doc(db, 'settings', 'attendancePolicy'));
    const labGroup =
      !session.startedAt && labGroupId.length > 0
        ? await transaction.get(doc(db, 'labGroups', labGroupId))
        : null;
    const labGroupGrace = labGroup?.exists()
      ? labGroup.data()?.gracePeriodMinutes
      : undefined;
    const gracePeriodMinutes =
      typeof labGroupGrace === 'number'
        ? labGroupGrace
        : (policy?.data()?.gracePeriodMinutes ?? 5);
    const fineAmount = policy?.data()?.fineAmount ?? 5000;
    if (!session.startedAt && (
      !Number.isSafeInteger(gracePeriodMinutes) || gracePeriodMinutes < 0 ||
      !Number.isSafeInteger(fineAmount) || fineAmount <= 0
    )) {
      throw new Error('Kebijakan toleransi atau nominal denda tidak valid.');
    }

    transaction.update(sessionRef, {
      ...(!session.startedAt ? {
        startedAt: session.openedAt instanceof Timestamp ? session.openedAt : serverTimestamp(),
        gracePeriodMinutes,
        fineAmount,
      } : {}),
      status: 'open',
      openedAt: serverTimestamp(),
      closedAt: null,
    });
  });
}


export async function closeSession(sessionId: string): Promise<void> {
  const db = getFirebaseDb();
  const sessionRef = doc(db, 'sessions', sessionId);
  await runTransaction(db, async (transaction) => {
    const snapshot = await transaction.get(sessionRef);
    if (snapshot.data()?.status !== 'open') {
      throw new Error('Hanya sesi yang sedang berlangsung dapat ditutup.');
    }
    transaction.update(sessionRef, { status: 'closed', closedAt: serverTimestamp() });
  });
}

export async function markAttendanceManually(
  sessionId: string,
  userId: string,
  assistantId: string,
  status: 'present' | 'absent' | 'excused',
  manualReason?: 'izin' | 'sakit',
): Promise<void> {
  if (!sessionId || !userId || !assistantId) {
    throw new Error('Informasi sesi atau praktikan belum tersedia.');
  }
  if ((status === 'excused') !== (manualReason === 'izin' || manualReason === 'sakit')) {
    throw new Error('Pilih alasan izin atau sakit untuk status tersebut.');
  }

  const endpoint = process.env.EXPO_PUBLIC_ATTENDANCE_API_URL?.trim().replace(/\/+$/, '');
  if (!endpoint) throw new Error('Backend presensi belum dikonfigurasi.');
  const user = getFirebaseAuth().currentUser;
  if (!user || user.uid !== assistantId) {
    throw new Error('Sesi login Asprak tidak valid. Masuk kembali lalu coba lagi.');
  }

  const token = await user.getIdToken();
  const response = await fetch(`${endpoint}/v1/manual-attendance`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sessionId,
      userId,
      status,
      ...(manualReason ? { manualReason } : {}),
    }),
  });
  let payload: { error?: unknown };
  try {
    payload = await response.json() as { error?: unknown };
  } catch {
    throw new Error('Backend presensi mengirim respons yang tidak valid.');
  }
  if (!response.ok) {
    const messages: Record<string, string> = {
      unauthorized: 'Kamu tidak memiliki akses ke sesi atau praktikan tersebut.',
      'invalid-role': 'Hanya Asprak yang dapat mengelola presensi manual.',
      'not-open': 'Presensi manual hanya tersedia saat sesi dibuka.',
      'already-checked-in': 'Presensi praktikan sudah tercatat.',
      'unknown-session': 'Sesi, jadwal, atau peserta tidak ditemukan.',
    };
    const reason = typeof payload.error === 'string' ? payload.error : '';
    throw new Error(messages[reason] ?? 'Presensi manual gagal diproses backend.');
  }
}

export async function getOrCreateSessionQrCode(sessionId: string): Promise<string> {
  const db = getFirebaseDb();
  const sessionSnapshot = await getDoc(doc(db, 'sessions', sessionId));
  if (!sessionSnapshot.exists() || toSessionStatus(sessionSnapshot.data().status) !== 'open') {
    throw new Error('Buka sesi terlebih dahulu untuk menampilkan QR presensi.');
  }
  const openedAt = sessionSnapshot.data().openedAt;
  if (!(openedAt instanceof Timestamp)) {
    throw new Error('Waktu buka sesi belum tersinkron. Coba lagi sebentar.');
  }

  const codes = collection(db, 'sessions', sessionId, 'attendanceCodes');
  const activeCodes = await getDocs(query(codes, where('openedAt', '==', openedAt)));
  if (!activeCodes.empty) return activeCodes.docs[0].id;

  const codeRef = doc(codes);
  await setDoc(codeRef, {
    sessionId,
    openedAt,
    createdAt: serverTimestamp(),
  });
  return codeRef.id;
}

export async function createSession(scheduleId: string): Promise<void> {
  const db = getFirebaseDb();
  const sessionRef = doc(db, 'sessions', `session_${scheduleId}`);

  await runTransaction(db, async (transaction) => {
    const existing = await transaction.get(sessionRef);

    if (existing.exists()) {
      return;
    }

    transaction.set(sessionRef, {
      scheduleId,
      status: 'scheduled',
      openedAt: null,
      closedAt: null,
    });
  });
}
export async function checkInWithLocation(
  sessionId: string,
  userId: string,
  location: CheckInLocation,
  attendanceCode?: string,
): Promise<CheckInResult> {
  if (
    !Number.isFinite(location.latitude) || location.latitude < -90 || location.latitude > 90 ||
    !Number.isFinite(location.longitude) || location.longitude < -180 || location.longitude > 180 ||
    !Number.isFinite(location.accuracy) || location.accuracy < 0
  ) {
    return { ok: false, reason: 'location-unavailable' };
  }
  if (location.accuracy > 50) {
    return { ok: false, reason: 'location-inaccurate' };
  }

  const endpoint = process.env.EXPO_PUBLIC_ATTENDANCE_API_URL?.trim().replace(/\/+$/, '');
  if (!endpoint) {
    throw new Error('Backend presensi belum dikonfigurasi.');
  }
  const user = getFirebaseAuth().currentUser;
  if (!user || user.uid !== userId) {
    return { ok: false, reason: 'unauthorized' };
  }

  const token = await user.getIdToken();
  const response = await fetch(`${endpoint}/v1/check-in`, {
    method: 'POST',
    headers: {
      authorization: `Bearer ${token}`,
      'content-type': 'application/json',
    },
    body: JSON.stringify({
      sessionId,
      location,
      ...(attendanceCode ? { attendanceCode } : {}),
    }),
  });

  let payload: {
    error?: unknown;
    record?: AttendanceRecord;
  };
  try {
    payload = await response.json() as typeof payload;
  } catch {
    throw new Error('Backend presensi mengirim respons yang tidak valid.');
  }

  if (!response.ok) {
    const reasons: CheckInFailureReason[] = [
      'unknown-session',
      'not-open',
      'outside-window',
      'excused',
      'already-checked-in',
      'unauthorized',
      'invalid-role',
      'invalid-qr',
      'outside-radius',
      'location-unavailable',
      'location-inaccurate',
      'laboratory-unconfigured',
    ];
    if (typeof payload.error === 'string' && reasons.includes(payload.error as CheckInFailureReason)) {
      return { ok: false, reason: payload.error as CheckInFailureReason };
    }
    throw new Error('Backend presensi tidak dapat memproses permintaan.');
  }

  const record = payload.record;
  if (
    !record ||
    record.sessionId !== sessionId ||
    record.userId !== userId ||
    typeof record.checkedInAt !== 'string'
  ) {
    throw new Error('Backend presensi mengirim data presensi yang tidak valid.');
  }
  return { ok: true, record };
}

export function subscribeToAllAttendance(
  onData: (records: AttendanceRecord[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'attendance'),
    (snapshot) => onData(collectAttendance(snapshot)),
    (error) => onError(error),
  );
}


export function subscribeToLateFinesForUser(
  userId: string,
  onData: (fines: LateFine[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(collection(getFirebaseDb(), 'lateFines'), where('userId', '==', userId)),
    (snapshot) => onData(snapshot.docs.flatMap((item) => {
      const { amount, status, paymentStatus, sessionId, createdAt } = item.data();
      if (typeof amount !== 'number' || !['unpaid', 'paid', 'waived'].includes(status)) return [];
      const createdAtIso =
        createdAt instanceof Timestamp
          ? createdAt.toDate().toISOString()
          : typeof createdAt === 'string' && createdAt.length > 0
            ? createdAt
            : null;
      return [{
        attendanceId: item.id,
        ...(typeof sessionId === 'string' && sessionId.length > 0 ? { sessionId } : {}),
        amount,
        status,
        paymentStatus:
          paymentStatus === 'pending' || paymentStatus === 'success' || paymentStatus === 'failed'
            ? paymentStatus
            : null,
        createdAt: createdAtIso,
      }];
    })),
    onError,
  );
}