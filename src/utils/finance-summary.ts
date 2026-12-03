import type { Fine, FineStatus, Payment, Schedule, User } from '@/types';

export type FinanceSummary = {
  totalBilled: number;
  totalPaid: number;
  outstanding: number;
  countByStatus: Record<FineStatus, number>;
  /** Riwayat terbaru, digabung dengan info pembayaran. */
  timeline: FinanceTimelineItem[];
  perCourse: { course: string; billed: number; paid: number }[];
};

export type FinanceTimelineItem = {
  id: string;
  userId: string;
  name: string;
  course: string;
  className: string;
  labName: string;
  amount: number;
  status: FineStatus;
  createdAt: string | null;
  paidAt: string | null;
};

function formatRupiahValue(amount: number): string {
  return `Rp ${Math.round(amount).toLocaleString('id-ID')}`;
}

export function formatRupiah(amount: number): string {
  return formatRupiahValue(amount);
}

function emptyStatusCount(): Record<FineStatus, number> {
  return { unpaid: 0, pending: 0, paid: 0, failed: 0 };
}

/**
 * Melengkapi data tagihan denda dengan nama praktikan dan info jadwal terkait.
 */
export function enrichFines(
  fines: Fine[],
  getUser: (userId: string) => User | undefined,
  getScheduleForSession: (sessionId: string) => Schedule | undefined,
): Fine[] {
  return fines.map((fine) => {
    const user = fine.userId ? getUser(fine.userId) : undefined;
    const schedule = fine.sessionId
      ? getScheduleForSession(fine.sessionId)
      : undefined;

    return {
      ...fine,
      userName: fine.userName ?? user?.name,
      course: fine.course ?? schedule?.praktikum,
      className: fine.className ?? schedule?.kelas,
      labName: fine.labName ?? schedule?.ruang,
    };
  });
}

function resolveEffectiveStatus(
  fine: Fine,
  latestPayment: Payment | undefined,
): FineStatus {
  if (fine.status === 'paid') {
    return 'paid';
  }
  if (latestPayment?.status === 'success') {
    return 'paid';
  }
  if (latestPayment?.status === 'pending' || fine.status === 'pending') {
    return 'pending';
  }
  if (latestPayment?.status === 'failed' || fine.status === 'failed') {
    return 'failed';
  }
  return 'unpaid';
}

/**
 * Merangkum tagihan denda dan pembayaran untuk dashboard aslab
 */
export function buildFinanceSummary(
  fines: Fine[],
  payments: Payment[],
): FinanceSummary {
  const countByStatus = emptyStatusCount();
  const latestPaymentByFineId = new Map<string, Payment>();

  payments.forEach((payment) => {
    if (!payment.fineId) return;
    const existing = latestPaymentByFineId.get(payment.fineId);
    if (!existing) {
      latestPaymentByFineId.set(payment.fineId, payment);
      return;
    }
    const existingTime = existing.paidAt ?? existing.createdAt ?? '';
    const currentTime = payment.paidAt ?? payment.createdAt ?? '';
    if (currentTime.localeCompare(existingTime) >= 0) {
      latestPaymentByFineId.set(payment.fineId, payment);
    }
  });

  let totalBilled = 0;
  let totalPaid = 0;
  const perCourseMap = new Map<string, { billed: number; paid: number }>();
  const timeline: FinanceTimelineItem[] = [];

  fines.forEach((fine) => {
    const latestPayment = latestPaymentByFineId.get(fine.id);
    const status = resolveEffectiveStatus(fine, latestPayment);
    const paidAt =
      fine.paidAt ??
      (status === 'paid' ? (latestPayment?.paidAt ?? latestPayment?.createdAt ?? null) : null);

    totalBilled += fine.amount;
    countByStatus[status] = (countByStatus[status] ?? 0) + 1;

    const course = fine.course ?? 'Tanpa Mata Kuliah';
    const bucket = perCourseMap.get(course) ?? { billed: 0, paid: 0 };
    bucket.billed += fine.amount;
    if (status === 'paid') {
      totalPaid += fine.amount;
      bucket.paid += fine.amount;
    }
    perCourseMap.set(course, bucket);

    timeline.push({
      id: fine.id,
      userId: fine.userId,
      name: fine.userName ?? fine.userId,
      course,
      className: fine.className ?? '-',
      labName: fine.labName ?? '-',
      amount: fine.amount,
      status,
      createdAt: fine.createdAt ?? null,
      paidAt,
    });
  });

  timeline.sort((a, b) =>
    (b.createdAt ?? '').localeCompare(a.createdAt ?? '') ||
    b.id.localeCompare(a.id),
  );

  return {
    totalBilled,
    totalPaid,
    outstanding: Math.max(0, totalBilled - totalPaid),
    countByStatus,
    timeline,
    perCourse: [...perCourseMap.entries()]
      .map(([course, value]) => ({ course, ...value }))
      .sort((a, b) => b.billed - a.billed),
  };
}
