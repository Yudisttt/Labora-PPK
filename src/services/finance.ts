import {
  Timestamp,
  collection,
  onSnapshot,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseDb } from '@/services/firebase';
import type { Fine, FineStatus, Payment } from '@/types';

export type FinanceFeed<T> = {
  items: T[];
  /** true bila koleksi belum ada atau aksesnya ditolak */
  unavailable: boolean;
};

const PAYMENT_STATUSES = ['pending', 'success', 'failed'] as const;

function toIsoString(value: unknown): string | undefined {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function asPaymentStatus(
  value: unknown,
  fallback: Payment['status'],
): Payment['status'] {
  return typeof value === 'string' &&
    (PAYMENT_STATUSES as readonly string[]).includes(value)
    ? (value as Payment['status'])
    : fallback;
}

function resolveFineStatus(data: Record<string, unknown>): FineStatus | null {
  if (data.status === 'waived') {
    return null;
  }
  if (data.status === 'paid') {
    return 'paid';
  }
  if (data.paymentStatus === 'pending' || data.status === 'pending') {
    return 'pending';
  }
  if (data.paymentStatus === 'failed' || data.status === 'failed') {
    return 'failed';
  }
  return 'unpaid';
}

function parseFine(id: string, data: Record<string, unknown>): Fine | null {
  if (typeof data.amount !== 'number') {
    return null;
  }

  const status = resolveFineStatus(data);
  if (!status) {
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
    status,
    createdAt: toIsoString(data.createdAt),
    paidAt: toIsoString(data.paidAt) ?? null,
  };
}

function parsePayment(id: string, data: Record<string, unknown>): Payment | null {
  if (typeof data.amount !== 'number') {
    return null;
  }

  const fineId =
    typeof data.attendanceId === 'string'
      ? data.attendanceId
      : typeof data.fineId === 'string'
        ? data.fineId
        : '';

  return {
    id,
    fineId,
    userId: typeof data.userId === 'string' ? data.userId : '',
    amount: data.amount,
    status: asPaymentStatus(data.status, 'pending'),
    createdAt: toIsoString(data.createdAt),
    paidAt:
      toIsoString(data.midtransTransactionTime) ?? toIsoString(data.paidAt) ?? null,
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
 * Tagihan denda keterlambatan (`lateFines`).
 */
export function subscribeFines(
  onData: (feed: FinanceFeed<Fine>) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'lateFines'),
    (snapshot) => {
      const items = snapshot.docs.flatMap((item) => {
        const parsed = parseFine(item.id, item.data());
        return parsed ? [parsed] : [];
      });

      onData({ items, unavailable: false });
    },
    (error) => {
      reportUnavailable('lateFines', error);
      onData({ items: [], unavailable: true });
    },
  );
}

/**
 * Transaksi pembayaran denda (`paymentTransactions`).
 */
export function subscribePayments(
  onData: (feed: FinanceFeed<Payment>) => void,
): Unsubscribe {
  return onSnapshot(
    collection(getFirebaseDb(), 'paymentTransactions'),
    (snapshot) => {
      const items = snapshot.docs.flatMap((item) => {
        const parsed = parsePayment(item.id, item.data());
        return parsed ? [parsed] : [];
      });

      onData({ items, unavailable: false });
    },
    (error) => {
      reportUnavailable('paymentTransactions', error);
      onData({ items: [], unavailable: true });
    },
  );
}
