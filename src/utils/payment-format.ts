import type { PaymentStatus } from '@/types/payment';

const idrFormatter = new Intl.NumberFormat('id-ID', {
  style: 'currency',
  currency: 'IDR',
  maximumFractionDigits: 0,
});

export function formatPaymentAmount(amount: number) {
  if (!Number.isFinite(amount) || amount < 0) return 'Nominal tidak valid';
  return idrFormatter.format(amount);
}

export function formatPaymentDate(value: string | null | undefined) {
  if (!value) return 'Belum tersedia';

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return 'Tanggal tidak valid';

  return new Intl.DateTimeFormat('id-ID', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

export function getPaymentStatusLabel(status: PaymentStatus) {
  switch (status) {
    case 'pending':
      return 'Menunggu pembayaran';
    case 'success':
      return 'Berhasil';
    case 'failed':
      return 'Gagal';
  }
}

export function getPaymentStatusTone(status: PaymentStatus) {
  switch (status) {
    case 'pending':
      return 'warning';
    case 'success':
      return 'success';
    case 'failed':
      return 'error';
  }
}
