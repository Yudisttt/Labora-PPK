import {
  Timestamp,
  collection,
  onSnapshot,
  query,
  where,
  type DocumentData,
  type Unsubscribe,
} from 'firebase/firestore';

import { getFirebaseAuth, getFirebaseDb } from '@/services/firebase';
import type { PaymentTransaction } from '@/types';

type PaymentApiResponse = {
  paymentUrl?: unknown;
  error?: unknown;
};

function getPaymentApiUrl() {
  const url = process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim().replace(/\/+$/, '');
  if (!url) {
    throw new Error('Backend pembayaran belum dikonfigurasi.');
  }
  return url;
}

function toIsoString(value: unknown): string | null {
  if (value instanceof Timestamp) return value.toDate().toISOString();
  return typeof value === 'string' && value.length > 0 ? value : null;
}

function toPaymentTransaction(
  id: string,
  data: DocumentData,
): PaymentTransaction | null {
  if (
    typeof data.attendanceId !== 'string' ||
    typeof data.sessionId !== 'string' ||
    typeof data.amount !== 'number' ||
    !['pending', 'success', 'failed'].includes(data.status)
  ) {
    return null;
  }

  return {
    id,
    attendanceId: data.attendanceId,
    sessionId: data.sessionId,
    amount: data.amount,
    status: data.status,
    billCreatedAt: toIsoString(data.billCreatedAt),
    createdAt: toIsoString(data.createdAt),
    transactionTime: toIsoString(data.midtransTransactionTime),
    paymentType: typeof data.paymentType === 'string' ? data.paymentType : null,
  };
}

export async function createFinePayment(attendanceId: string): Promise<string> {
  const user = getFirebaseAuth().currentUser;
  if (!user) throw new Error('Masuk kembali untuk melanjutkan pembayaran.');

  const token = await user.getIdToken();
  const response = await fetch(
    `${getPaymentApiUrl()}/api/v1/fines/${encodeURIComponent(attendanceId)}/transactions`,
    {
      method: 'POST',
      headers: {
        authorization: `Bearer ${token}`,
        'content-type': 'application/json',
      },
      body: JSON.stringify({}),
    },
  );

  let payload: PaymentApiResponse;
  try {
    payload = await response.json() as PaymentApiResponse;
  } catch {
    throw new Error('Backend pembayaran mengirim respons yang tidak valid.');
  }
  if (!response.ok) {
    throw new Error(
      typeof payload.error === 'string'
        ? payload.error
        : 'Tidak dapat membuat transaksi pembayaran.',
    );
  }

  if (
    typeof payload.paymentUrl !== 'string' ||
    !payload.paymentUrl.startsWith('https://')
  ) {
    throw new Error('Tautan pembayaran dari backend tidak valid.');
  }
  return payload.paymentUrl;
}

export function subscribeToPaymentTransactionsForUser(
  userId: string,
  onData: (transactions: PaymentTransaction[]) => void,
  onError: (error: Error) => void,
): Unsubscribe {
  return onSnapshot(
    query(
      collection(getFirebaseDb(), 'paymentTransactions'),
      where('userId', '==', userId),
    ),
    (snapshot) => {
      const transactions = snapshot.docs
        .map((item) => toPaymentTransaction(item.id, item.data()))
        .filter((item): item is PaymentTransaction => item !== null)
        .sort((left, right) =>
          (right.createdAt ?? '').localeCompare(left.createdAt ?? ''),
        );
      onData(transactions);
    },
    onError,
  );
}
