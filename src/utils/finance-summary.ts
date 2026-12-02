import type { Fine, FineStatus, Payment } from '@/types';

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
 * Merangkum tagihan denda dan pembayaran untuk dashboard aslab
 */
export function buildFinanceSummary(
  fines: Fine[],
  payments: Payment[],
): FinanceSummary {
  const countByStatus = emptyStatusCount();
  const paidByFineId = new Map<string, number>();

  payments
    .filter((payment) => payment.status === 'success')
    .forEach((payment) => {
      paidByFineId.set(
        payment.fineId,
        (paidByFineId.get(payment.fineId) ?? 0) + payment.amount,
      );
    });

  let totalBilled = 0;
  const perCourseMap = new Map<string, { billed: number; paid: number }>();
  const timeline: FinanceTimelineItem[] = [];

  fines.forEach((fine) => {
    totalBilled += fine.amount;
    countByStatus[fine.status] = (countByStatus[fine.status] ?? 0) + 1;

    const course = fine.course ?? 'Tanpa Mata Kuliah';
    const bucket = perCourseMap.get(course) ?? { billed: 0, paid: 0 };
    bucket.billed += fine.amount;
    if (fine.status === 'paid') {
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
      status: fine.status,
      createdAt: fine.createdAt ?? null,
      paidAt: fine.paidAt ?? null,
    });
  });

  const totalPaid = fines
    .filter((fine) => fine.status === 'paid')
    .reduce((sum, fine) => sum + fine.amount, 0);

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
