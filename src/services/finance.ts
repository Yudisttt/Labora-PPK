import {
  collection,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import type { Fine, Payment } from '@/types';

export type FinanceFeed<T> = {
  items: T[];
  /** true bila koleksi belum ada atau aksesnya ditolak*/
  unavailable: boolean;
};

const FINE_STATUSES = ['unpaid', 'pending', 'paid', 'failed'] as const;
const PAYMENT_STATUSES = ['pending', 'success', 'failed'] as const;

function asStatus<T extends readonly string[]>(
  value: unknown,
  allowed: T,
  fallback: T[number],
): T[number] {
  return typeof value === 'string' && (allowed as readonly string[]).includes(value)
    ? (value as T[number])
    : fallback;
}

function parseFine(id: string, data: Record<string, unknown>): Fine | null {
  if (typeof data.amount !== 'number') {
    return null;
  }

  return {
    id,
    userId: typeof data.userId === 'string' ? data.userId : '',
    userName: typeof data.userName === 'string' ? data.userName : undefined,
    sessionId: typeof data.sessionId === 'string' ? data.sessionId : undefined,
    labId: typeof data.labId === 'string' ? data.labId : undefined,
    labName: typeof data.labName === 'string' ? data.labName : undefined,
    course: typeof data.course === 'string' ? data.course : undefined,
    className: typeof data.className === 'string' ? data.className : undefined,
    amount: data.amount,
    status: asStatus(data.status, FINE_STATUSES, 'unpaid'),
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    paidAt: typeof data.paidAt === 'string' ? data.paidAt : null,
  };
}

function parsePayment(id: string, data: Record<string, unknown>): Payment | null {
  if (typeof data.amount !== 'number') {
    return null;
  }

  return {
    id,
    fineId: typeof data.fineId === 'string' ? data.fineId : '',
    userId: typeof data.userId === 'string' ? data.userId : '',
    amount: data.amount,
    status: asStatus(data.status, PAYMENT_STATUSES, 'pending'),
    createdAt: typeof data.createdAt === 'string' ? data.createdAt : undefined,
    paidAt: typeof data.paidAt === 'string' ? data.paidAt : null,
  };
}

function reportUnavailable(kind: string, error: Error) {
  const code = 'code' in error ? String(error.code) : '';
  const expected = code === 'permission-denied' || code === 'not-found';

  if (expected) {
    console.info(
      `Koleksi "${kind}" belum tersedia atau belum dapat dibaca role ini. Ringkasan keuangan akan tampil kosong sampai data tersedia.`,
    );
    return;
  }

  console.warn(`Gagal berlangganan "${kind}":`, error.message);
}

/**
 * Tagihan denda.
 */
export function subscribeFines(
  onData: (feed: FinanceFeed<Fine>) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'fines'),
    (snapshot) => {
      const items = snapshot.docs.flatMap((item) => {
        const parsed = parseFine(item.id, item.data());
        return parsed ? [parsed] : [];
      });

      onData({ items, unavailable: false });
    },
    (error) => {
      reportUnavailable('fines', error);
      onData({ items: [], unavailable: true });
    },
  );
}

/**
 * Pemabayaran
 */
export function subscribePayments(
  onData: (feed: FinanceFeed<Payment>) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'payments'),
    (snapshot) => {
      const items = snapshot.docs.flatMap((item) => {
        const parsed = parsePayment(item.id, item.data());
        return parsed ? [parsed] : [];
      });

      onData({ items, unavailable: false });
    },
    (error) => {
      reportUnavailable('payments', error);
      onData({ items: [], unavailable: true });
    },
  );
}
