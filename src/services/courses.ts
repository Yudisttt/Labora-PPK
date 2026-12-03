import {
  collection,
  deleteDoc,
  doc,
  getDocs,
  onSnapshot,
  setDoc,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import type { Course } from '@/types';

export const DEFAULT_COURSE_MEETING_COUNT = 12;
export const MIN_COURSE_MEETING_COUNT = 1;
export const MAX_COURSE_MEETING_COUNT = 200;

export function normalizeCourseName(name: string): string {
  return name.trim().replace(/\s+/g, ' ').toLocaleLowerCase();
}

function parseCourse(id: string, data: Record<string, unknown>): Course | null {
  if (typeof data.name !== 'string' || !data.name.trim()) {
    return null;
  }

  return {
    id,
    name: data.name.trim(),
    meetingCount:
      typeof data.meetingCount === 'number' &&
      Number.isInteger(data.meetingCount) &&
      data.meetingCount >= MIN_COURSE_MEETING_COUNT &&
      data.meetingCount <= MAX_COURSE_MEETING_COUNT
        ? data.meetingCount
        : undefined,
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
  };
}

export function subscribeCourses(
  callback: (courses: Course[]) => void,
  onError?: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'courses'),
    (snapshot) => {
      const courses = snapshot.docs
        .map((item) => parseCourse(item.id, item.data()))
        .filter((item): item is Course => item !== null)
        .sort((a, b) => a.name.localeCompare(b.name));

      callback(courses);
    },
    (error) => {
      console.warn('Gagal mengikuti daftar mata kuliah:', error);
      callback([]);
      onError?.(error);
    },
  );
}

/**
 * Menambah atau mengubah mata kuliah. Nama mata kuliah unik.
 */
export async function saveCourse(
  name: string,
  id?: string,
  meetingCount?: number,
): Promise<string> {
  const db = getFirebaseDb();
  const trimmed = name.trim().replace(/\s+/g, ' ');

  if (!trimmed) {
    throw new Error('Nama mata kuliah tidak boleh kosong.');
  }

  if (
    meetingCount !== undefined &&
    (!Number.isFinite(meetingCount) ||
      !Number.isInteger(meetingCount) ||
      meetingCount < MIN_COURSE_MEETING_COUNT ||
      meetingCount > MAX_COURSE_MEETING_COUNT)
  ) {
    throw new Error(
      `Jumlah pertemuan harus bilangan bulat antara ${MIN_COURSE_MEETING_COUNT} dan ${MAX_COURSE_MEETING_COUNT}.`,
    );
  }

  const snapshot = await getDocs(collection(db, 'courses'));
  const duplicate = snapshot.docs.some(
    (item) =>
      item.id !== id &&
      typeof item.data().name === 'string' &&
      normalizeCourseName(String(item.data().name)) === normalizeCourseName(trimmed),
  );

  if (duplicate) {
    throw new Error(`Mata kuliah "${trimmed}" sudah ada.`);
  }

  const courseId = id ?? `course-${Date.now()}`;
  const payload: Record<string, unknown> = {
    name: trimmed,
    ...(meetingCount !== undefined ? { meetingCount } : {}),
    updatedAt: new Date().toISOString(),
  };

  if (!id) {
    payload.createdAt = new Date().toISOString();
  }

  await setDoc(doc(db, 'courses', courseId), payload, { merge: true });
  return courseId;
}

export async function deleteCourse(id: string): Promise<void> {
  await deleteDoc(doc(getFirebaseDb(), 'courses', id));
}
