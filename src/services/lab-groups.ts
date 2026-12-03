import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  writeBatch,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import type { LabGroup } from '@/types';

export type LabGroupInput = {
  course: string;
  className: string;
  name: string;
  description?: string;
  /** Batas toleransi keterlambatan dalam menit */
  gracePeriodMinutes?: number;
};

type ValidatedLabGroup = {
  course: string;
  className: string;
  name: string;
  gracePeriodMinutes: number;
};

export const DEFAULT_GRACE_PERIOD_MINUTES = 15;
export const MIN_GRACE_PERIOD_MINUTES = 0;
export const MAX_GRACE_PERIOD_MINUTES = 120;

function normalize(value: string): string {
  return value.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

/**
 * Lab kelas adalah mata kuliah + kelas + nama lab */
export function labGroupKey(course: string, className: string, name: string): string {
  return `${normalize(course)}::${normalize(className)}::${normalize(name)}`;
}

function parseLabGroup(id: string, data: Record<string, unknown>): LabGroup | null {
  if (
    typeof data.course !== 'string' ||
    typeof data.className !== 'string' ||
    typeof data.name !== 'string' ||
    !data.course.trim() ||
    !data.className.trim() ||
    !data.name.trim()
  ) {
    return null;
  }

  return {
    id,
    course: data.course.trim(),
    className: data.className.trim(),
    name: data.name.trim(),
    description: typeof data.description === 'string' ? data.description : undefined,
    gracePeriodMinutes:
      typeof data.gracePeriodMinutes === 'number'
        ? data.gracePeriodMinutes
        : DEFAULT_GRACE_PERIOD_MINUTES,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    updatedAt: typeof data.updatedAt === 'string' ? data.updatedAt : undefined,
  };
}

function validateLabGroupInput(input: LabGroupInput): ValidatedLabGroup {
  const course = input.course.trim().replace(/\s+/g, ' ');
  const className = input.className.trim().replace(/\s+/g, ' ');
  const name = input.name.trim().replace(/\s+/g, ' ');
  const gracePeriodMinutes =
    input.gracePeriodMinutes === undefined
      ? DEFAULT_GRACE_PERIOD_MINUTES
      : Number(input.gracePeriodMinutes);

  if (!course) {
    throw new Error('Mata kuliah harus dipilih.');
  }

  if (!className) {
    throw new Error('Kelas harus diisi.');
  }

  if (!name) {
    throw new Error('Nama laboratorium tidak boleh kosong.');
  }

  if (
    !Number.isFinite(gracePeriodMinutes) ||
    !Number.isInteger(gracePeriodMinutes) ||
    gracePeriodMinutes < MIN_GRACE_PERIOD_MINUTES ||
    gracePeriodMinutes > MAX_GRACE_PERIOD_MINUTES
  ) {
    throw new Error(
      `Toleransi keterlambatan harus bilangan bulat antara ${MIN_GRACE_PERIOD_MINUTES} dan ${MAX_GRACE_PERIOD_MINUTES} menit.`,
    );
  }

  return { course, className, name, gracePeriodMinutes };
}

async function getExistingLabGroupKeys(exceptId?: string): Promise<Set<string>> {
  const snapshot = await getDocs(collection(getFirebaseDb(), 'labGroups'));
  const keys = new Set<string>();

  snapshot.docs.forEach((item) => {
    if (item.id === exceptId) return;
    const parsed = parseLabGroup(item.id, item.data());
    if (parsed) {
      keys.add(labGroupKey(parsed.course, parsed.className, parsed.name));
    }
  });

  return keys;
}

export function subscribeLabGroups(
  callback: (labGroups: LabGroup[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'labGroups'),
    (snapshot) => {
      const labGroups = snapshot.docs
        .map((item) => parseLabGroup(item.id, item.data()))
        .filter((item): item is LabGroup => item !== null)
        .sort((a, b) =>
          `${a.course} ${a.className} ${a.name}`.localeCompare(
            `${b.course} ${b.className} ${b.name}`,
          ),
        );

      callback(labGroups);
    },
    (error) => {
      console.warn('Gagal berlangganan data lab kelas:', error);
      callback([]);
      onError?.(error);
    },
  );
}

/**
 * Single insert lab kelas
 */
export async function saveLabGroup(
  input: LabGroupInput,
  id?: string,
): Promise<string> {
  const db = getFirebaseDb();
  const { course, className, name, gracePeriodMinutes } = validateLabGroupInput(input);
  const existingKeys = await getExistingLabGroupKeys(id);

  if (existingKeys.has(labGroupKey(course, className, name))) {
    throw new Error(
      `Lab "${name}" sudah ada di kelas ${className} untuk mata kuliah ${course}.`,
    );
  }

  const labGroupId = id ?? `labgroup-${Date.now()}`;
  const payload: Record<string, unknown> = {
    course,
    className,
    name,
    gracePeriodMinutes,
    updatedAt: new Date().toISOString(),
  };

  if (input.description !== undefined) {
    payload.description = input.description.trim();
  }

  if (!id) {
    payload.createdAt = new Date().toISOString();
  }

  await setDoc(doc(db, 'labGroups', labGroupId), payload, { merge: true });
  return labGroupId;
}

/**
 * Bulk insert lab kelas untuk satu mata kuliah + satu kelas.
 * Seluruh baris divalidasi lebih dulu, lalu ditulis dalam satu batch.
 */
export async function createLabGroupsBulk(
  inputs: LabGroupInput[],
): Promise<string[]> {
  if (inputs.length === 0) {
    throw new Error('Belum ada lab yang diisi.');
  }

  const db = getFirebaseDb();
  const existingKeys = await getExistingLabGroupKeys();
  const seenKeys = new Set<string>();
  const now = new Date().toISOString();

  const rows = inputs.map((input, index) => {
    let validated: ValidatedLabGroup;

    try {
      validated = validateLabGroupInput(input);
    } catch (error) {
      const message = error instanceof Error ? error.message : 'Data tidak valid.';
      throw new Error(`Baris ${index + 1}: ${message}`);
    }

    const key = labGroupKey(validated.course, validated.className, validated.name);

    if (seenKeys.has(key)) {
      throw new Error(`Baris ${index + 1}: lab "${validated.name}" ditulis lebih dari sekali.`);
    }

    if (existingKeys.has(key)) {
      throw new Error(
        `Baris ${index + 1}: lab "${validated.name}" sudah ada di kelas ${validated.className} untuk mata kuliah ${validated.course}.`,
      );
    }

    seenKeys.add(key);

    const payload: Record<string, unknown> = {
      course: validated.course,
      className: validated.className,
      name: validated.name,
      gracePeriodMinutes: validated.gracePeriodMinutes,
      createdAt: now,
      updatedAt: now,
    };

    if (input.description !== undefined) {
      payload.description = input.description.trim();
    }

    return {
      ref: doc(collection(db, 'labGroups')),
      payload,
    };
  });

  const batch = writeBatch(db);
  rows.forEach(({ ref, payload }) => batch.set(ref, payload));
  await batch.commit();

  return rows.map(({ ref }) => ref.id);
}

export async function deleteLabGroup(id: string): Promise<void> {
  await deleteDoc(doc(getFirebaseDb(), 'labGroups', id));
}
