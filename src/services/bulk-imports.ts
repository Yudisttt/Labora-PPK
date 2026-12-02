import {
  collection,
  doc,
  deleteDoc,
  getDocs,
  onSnapshot,
  query,
  updateDoc,
  where,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import { addLabMembersToLab, resolveLabMemberCandidates } from '@/services/lab-members';
import type {
  BulkImport,
  BulkImportRow,
  BulkImportRowStatus,
  LabGroup,
  LabMemberRole,
} from '@/types';
import type { SpreadsheetRow } from '@/utils/spreadsheet';

const STATUS_VALUES: BulkImportRowStatus[] = [
  'pending',
  'accepted',
  'denied',
  'incomplete',
];

function parseRow(
  importId: string,
  id: string,
  data: Record<string, unknown>,
): BulkImportRow | null {
  if (typeof data.identityNumber !== 'string') {
    return null;
  }

  const status =
    typeof data.status === 'string' &&
    (STATUS_VALUES as string[]).includes(data.status)
      ? (data.status as BulkImportRowStatus)
      : 'pending';

  return {
    id,
    importId,
    lineNumber: typeof data.lineNumber === 'number' ? data.lineNumber : 0,
    name: typeof data.name === 'string' ? data.name : '',
    identityNumber: data.identityNumber,
    userId: typeof data.userId === 'string' ? data.userId : null,
    status,
    errors: Array.isArray(data.errors)
      ? data.errors.filter((item): item is string => typeof item === 'string')
      : [],
    reviewedBy: typeof data.reviewedBy === 'string' ? data.reviewedBy : undefined,
    reviewedAt: typeof data.reviewedAt === 'string' ? data.reviewedAt : undefined,
  };
}

function parseImport(id: string, data: Record<string, unknown>): BulkImport | null {
  if (
    typeof data.course !== 'string' ||
    typeof data.labGroupId !== 'string' ||
    typeof data.labName !== 'string' ||
    typeof data.className !== 'string'
  ) {
    return null;
  }

  return {
    id,
    course: data.course,
    labGroupId: data.labGroupId,
    labName: data.labName,
    className: data.className,
    kind: data.kind === 'asprak' ? 'asprak' : 'praktikan',
    createdBy: typeof data.createdBy === 'string' ? data.createdBy : undefined,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    rowCount: typeof data.rowCount === 'number' ? data.rowCount : 0,
  };
}

/**
 * Membuat sesi bulk insert: baris hasil tempelan Excel disimpan sebagai daftar
 * menunggu dan blm masuk ke lab. Aslab bisa memutuskan per baris
 */
export async function createBulkImport(
  lab: LabGroup,
  kind: LabMemberRole,
  rows: SpreadsheetRow[],
  createdBy?: string,
): Promise<{ importId: string; rows: BulkImportRow[] }> {
  if (rows.length === 0) {
    throw new Error('Belum ada baris yang bisa diimpor.');
  }

  const db = getFirebaseDb();
  const importRef = doc(collection(db, 'bulkImports'));
  const importId = importRef.id;

  const { resolved, errors } = await resolveLabMemberCandidates(rows, kind);
  const resolvedByIdentity = new Map(
    resolved.map((item) => [item.identityNumber.trim().toUpperCase(), item]),
  );

  const errorByLine = new Map<number, string>();
  errors.forEach((message) => {
    const match = message.match(/^Baris (\d+):\s*(.*)$/);
    if (match) {
      errorByLine.set(Number(match[1]), match[2]);
    }
  });

  const batch = writeBatch(db);
  const createdAt = new Date().toISOString();
  const created: BulkImportRow[] = [];

  batch.set(importRef, {
    course: lab.course,
    labGroupId: lab.id,
    labName: lab.name,
    className: lab.className,
    kind,
    createdBy: createdBy ?? null,
    createdAt,
    rowCount: rows.length,
  });

  rows.forEach((row, index) => {
    const lineNumber = row.lineNumber ?? index + 1;
    const identityKey = row.identityNumber.trim().toUpperCase();
    const match = resolvedByIdentity.get(identityKey);
    const rowError = errorByLine.get(lineNumber);
    const rowRef = doc(collection(importRef, 'rows'));

    const status: BulkImportRowStatus = match ? 'pending' : 'incomplete';

    const parsedRow: BulkImportRow = {
      id: rowRef.id,
      importId,
      lineNumber,
      name: match?.name ?? row.name.trim(),
      identityNumber: row.identityNumber.trim(),
      userId: match?.userId ?? null,
      status,
      errors: match ? [] : [rowError ?? 'Data belum lengkap.'],
    };

    batch.set(rowRef, {
      lineNumber: parsedRow.lineNumber,
      name: parsedRow.name,
      identityNumber: parsedRow.identityNumber,
      userId: parsedRow.userId,
      status: parsedRow.status,
      errors: parsedRow.errors,
    });

    created.push(parsedRow);
  });

  await batch.commit();
  return { importId, rows: created };
}

export function subscribeBulkImportRows(
  importId: string,
  onData: (rows: BulkImportRow[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'bulkImports', importId, 'rows'),
    (snapshot) => {
      onData(
        snapshot.docs
          .flatMap((item) => {
            const parsed = parseRow(importId, item.id, item.data());
            return parsed ? [parsed] : [];
          })
          .sort((a, b) => a.lineNumber - b.lineNumber),
      );
    },
    (error) => {
      console.warn('Gagal berlangganan baris bulk insert:', error);
      onData([]);
      onError?.(error);
    },
  );
}

/** Mengambil sesi import terakhir untuk sebuah lab, bila ada. */
export async function fetchLatestBulkImport(
  labGroupId: string,
  kind: LabMemberRole,
): Promise<BulkImport | null> {
  const snapshot = await getDocs(
    query(
      collection(getFirebaseDb(), 'bulkImports'),
      where('labGroupId', '==', labGroupId),
    ),
  );

  return (
    snapshot.docs
      .map((item) => parseImport(item.id, item.data()))
      .filter((item): item is BulkImport => item !== null)
      .filter((item) => item.kind === kind)
      .sort((a, b) => (b.createdAt ?? '').localeCompare(a.createdAt ?? ''))[0] ??
    null
  );
}

/**
 * Menerima satu baris. Baris yang belum punya akun tetap boleh diterima, NIM
 * dipakai sebagai identitas
 */
export async function acceptBulkRow(
  row: BulkImportRow,
  lab: LabGroup,
  kind: LabMemberRole,
  reviewedBy?: string,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const identityNumber = row.identityNumber.trim();

  if (!identityNumber) {
    return {
      ok: false,
      message: 'NIM kosong. Lengkapi NIM lebih dulu sebelum menerima baris ini.',
    };
  }

  const userId = row.userId ?? `nim_${identityNumber.replace(/\s/g, '').toUpperCase()}`;

  const result = await addLabMembersToLab(
    lab.id,
    lab.course,
    [
      {
        userId,
        name: row.name || identityNumber,
        identityNumber,
      },
    ],
    kind,
    reviewedBy,
  );

  if (result.added === 0) {
    return {
      ok: false,
      message: result.errors[0] ?? 'Baris tidak dapat diterima.',
    };
  }

  await updateDoc(doc(getFirebaseDb(), 'bulkImports', row.importId, 'rows', row.id), {
    status: 'accepted',
    errors: [],
    reviewedBy: reviewedBy ?? null,
    reviewedAt: new Date().toISOString(),
  });

  return { ok: true };
}

export async function denyBulkRow(
  row: BulkImportRow,
  reviewedBy?: string,
): Promise<void> {
  await updateDoc(doc(getFirebaseDb(), 'bulkImports', row.importId, 'rows', row.id), {
    status: 'denied',
    reviewedBy: reviewedBy ?? null,
    reviewedAt: new Date().toISOString(),
  });
}

/** Melengkapi/memperbarui data baris lalu mencocokkan ulang NIM-nya. */
export async function updateBulkRow(
  row: BulkImportRow,
  next: { name: string; identityNumber: string },
  kind: LabMemberRole,
): Promise<{ ok: true } | { ok: false; message: string }> {
  const { resolved, errors } = await resolveLabMemberCandidates(
    [{ name: next.name, identityNumber: next.identityNumber }],
    kind,
  );

  const match = resolved[0];

  await updateDoc(doc(getFirebaseDb(), 'bulkImports', row.importId, 'rows', row.id), {
    name: match?.name ?? next.name.trim(),
    identityNumber: next.identityNumber.trim(),
    userId: match?.userId ?? null,
    status: match ? 'pending' : 'incomplete',
    errors: match ? [] : errors.slice(0, 1),
  });

  return match
    ? { ok: true }
    : { ok: false, message: errors[0] ?? 'NIM belum punya akun.' };
}

export async function clearBulkImport(importId: string): Promise<void> {
  const db = getFirebaseDb();
  const rows = await getDocs(collection(db, 'bulkImports', importId, 'rows'));
  const batch = writeBatch(db);

  rows.docs.forEach((item) => batch.delete(item.ref));
  batch.delete(doc(db, 'bulkImports', importId));
  await batch.commit();
}

export async function deleteBulkRow(row: BulkImportRow): Promise<void> {
  await deleteDoc(
    doc(getFirebaseDb(), 'bulkImports', row.importId, 'rows', row.id),
  );
}
