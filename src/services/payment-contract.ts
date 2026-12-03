import type {
  FineBill,
  PaymentCheckout,
  PaymentTransaction,
} from '@/types/payment';

/**
 * Contract for the payment data source.
 *
 * A future Cloud Functions adapter can implement this interface. Do not
 * implement createCheckout by writing to Firestore from the mobile client:
 * the backend must create the Midtrans transaction and verify its webhook.
 */
export type PaymentService = {
  listBills(userId: string): Promise<FineBill[]>;
  subscribeToBills(
    userId: string,
    onBills: (bills: FineBill[]) => void,
    onError: (error: Error) => void,
  ): () => void;
  createCheckout(billId: string): Promise<PaymentCheckout>;
  listTransactions(userId: string): Promise<PaymentTransaction[]>;
  subscribeToTransactions(
    userId: string,
    onTransactions: (transactions: PaymentTransaction[]) => void,
    onError: (error: Error) => void,
  ): () => void;
};
