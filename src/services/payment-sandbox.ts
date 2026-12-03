type SandboxPaymentStatus =
  | 'initiating'
  | 'pending'
  | 'success'
  | 'failed'
  | 'refunded';

export type SandboxPaymentTransaction = {
  id: string;
  billId: string;
  orderId: string;
  amount: number;
  currency: 'IDR';
  status: SandboxPaymentStatus;
  midtransStatus?: string;
  createdAt: string | null;
  updatedAt: string | null;
};

type SandboxCheckoutResponse = {
  orderId: string;
  billId: string;
  amount: number;
  currency: 'IDR';
  redirectUrl: string;
  environment: 'sandbox';
};

const PAYMENT_API_BASE_URL =
  process.env.EXPO_PUBLIC_PAYMENT_API_URL?.trim() ||
  'https://payment-api-ruddy.vercel.app';

async function getResponseData<T>(response: Response): Promise<T> {
  const data = await response.json().catch(() => null);
  if (!response.ok) {
    const message =
      data && typeof data.error === 'string'
        ? data.error
        : 'Layanan pembayaran Sandbox sedang tidak tersedia.';
    throw new Error(message);
  }

  return data as T;
}

export async function createSandboxCheckout(idToken: string) {
  const response = await fetch(`${PAYMENT_API_BASE_URL}/api/sandbox-checkout`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${idToken}`,
      Accept: 'application/json',
    },
  });

  return getResponseData<SandboxCheckoutResponse>(response);
}

export async function listSandboxPaymentTransactions(idToken: string) {
  const response = await fetch(
    `${PAYMENT_API_BASE_URL}/api/sandbox-transactions`,
    {
      headers: {
        Authorization: `Bearer ${idToken}`,
        Accept: 'application/json',
      },
    },
  );
  const data = await getResponseData<{
    transactions: SandboxPaymentTransaction[];
  }>(response);

  return data.transactions;
}
