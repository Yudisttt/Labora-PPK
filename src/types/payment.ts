/**
 * Data contract for the Sprint 4 payment flow.
 *
 * These types describe verified server data. The mobile app must not create
 * bills, mark payments as successful, or store Midtrans secret credentials.
 */
export type PaymentStatus = 'pending' | 'success' | 'failed';

export type FineBill = {
  id: string;
  userId: string;
  sessionId: string;
  attendanceId: string;
  amount: number;
  status: PaymentStatus;
  issuedAt: string;
};

export type PaymentTransaction = {
  id: string;
  billId: string;
  userId: string;
  orderId: string;
  amount: number;
  status: PaymentStatus;
  createdAt: string;
  updatedAt: string | null;
};

export type PaymentCheckout = {
  transactionId: string;
  redirectUrl: string;
};

export type PaymentNotificationEvent =
  | 'fine_bill_created'
  | 'payment_succeeded'
  | 'payment_failed';
