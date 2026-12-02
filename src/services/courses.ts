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
export async function saveCourse(name: string, id?: string): Promise<string> {
  const db = getFirebaseDb();
  const trimmed = name.trim().replace(/\s+/g, ' ');

  if (!trimmed) {
    throw new Error('Nama mata kuliah tidak boleh kosong.');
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
