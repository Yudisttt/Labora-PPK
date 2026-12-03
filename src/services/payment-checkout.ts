import * as WebBrowser from 'expo-web-browser';

import type { PaymentService } from '@/services/payment-contract';
import type { PaymentCheckout } from '@/types/payment';

const MIDTRANS_CHECKOUT_HOSTS = new Set([
  'app.sandbox.midtrans.com',
  'app.midtrans.com',
]);

/**
 * Opens only a Midtrans-hosted HTTPS checkout URL returned by the backend.
 * The browser result is not proof of payment; use the verified Firestore
 * status delivered by the backend after Midtrans sends its notification.
 */
export async function openMidtransCheckout(redirectUrl: string) {
  let url: URL;

  try {
    url = new URL(redirectUrl);
  } catch {
    throw new Error('URL pembayaran dari server tidak valid.');
  }

  if (url.protocol !== 'https:' || !MIDTRANS_CHECKOUT_HOSTS.has(url.hostname)) {
    throw new Error('URL pembayaran bukan halaman resmi Midtrans.');
  }

  return WebBrowser.openBrowserAsync(url.toString(), {
    toolbarColor: '#354024',
    controlsColor: '#354024',
    showTitle: true,
  });
}

/**
 * Client-side part of checkout: asks the configured backend service to create
 * a transaction, then opens the returned Midtrans page. It deliberately does
 * not update any bill or payment status.
 */
export async function startPaymentCheckout(
  paymentService: PaymentService,
  billId: string,
): Promise<{ checkout: PaymentCheckout; browserResult: WebBrowser.WebBrowserResult }> {
  if (!billId.trim()) {
    throw new Error('ID tagihan tidak tersedia.');
  }

  const checkout = await paymentService.createCheckout(billId);
  if (!checkout.transactionId || !checkout.redirectUrl) {
    throw new Error('Backend tidak mengembalikan data checkout yang lengkap.');
  }

  const browserResult = await openMidtransCheckout(checkout.redirectUrl);
  return { checkout, browserResult };
}
