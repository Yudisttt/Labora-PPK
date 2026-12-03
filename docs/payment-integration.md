# Payment integration

## Current flow

- `attendance-worker/` creates `lateFines/{attendanceId}` when a late
  attendance record creates a fine. It also creates an in-app notification at
  `users/{userId}/notifications/fine_{attendanceId}`.
- `src/app/praktikan/pembayaran.tsx` reads the signed-in user's fines and
  payment transactions from Firestore. It does not create or update payment
  status itself.
- `POST /api/v1/fines/{attendanceId}/transactions` in `payment-api/` checks
  the Firebase ID token, praktikan role, fine ownership and stored amount. It
  creates a Midtrans Sandbox checkout and records the transaction.
- `POST /api/webhook` validates Midtrans's signature and current Sandbox
  status before updating `lateFines` and `paymentTransactions`. Verified
  success/failure also creates an in-app notification.

The mobile app never receives Midtrans secret keys and never decides whether a
payment succeeded. Returning from the checkout page is not proof of payment.

## Deploying the payment API

Deploy `payment-api/` as a separate Vercel project with `payment-api` as its
Root Directory. Select `feature/payment-gateway` as its production branch after
the implementation has been pushed to GitHub. Keep the application project
separate.

Set these Vercel environment variables using Sandbox credentials:

- `FIREBASE_PROJECT_ID`
- `FIREBASE_CLIENT_EMAIL`
- `FIREBASE_PRIVATE_KEY`
- `MIDTRANS_SERVER_KEY` (Sandbox checkout/write key)
- `MIDTRANS_STATUS_SERVER_KEY` (Sandbox status/read key)
- `MIDTRANS_SIGNATURE_SECRET_KEY` (Sandbox notification signature secret)

Set the Midtrans Sandbox notification URL to
`https://<payment-api-domain>/api/webhook`. Set the app's
`EXPO_PUBLIC_PAYMENT_API_URL` to `https://<payment-api-domain>` (no `/api`).
Rebuild/restart the Expo app after changing its environment value.

Do not put secrets in the repository, app configuration, or chat. Do not
configure production Midtrans credentials for this flow.

## Before testing

1. Confirm the attendance Worker is deployed and its Firebase service account
   can create `lateFines` and user notification documents.
2. Confirm the payment API's Firebase service account can read/write
   `lateFines`, `paymentTransactions`, and `users/{userId}/notifications`.
3. Confirm Vercel is deploying the payment feature branch, not `main`.
4. Use an existing unpaid fine owned by the signed-in praktikan.
5. Complete a Sandbox checkout, then confirm the verified webhook updates the
   fine, transaction history and in-app notification.

No payment API deployment or Midtrans transaction is performed by this code
change.
