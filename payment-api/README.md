# Labora Payment API

This folder is intended to be deployed as a separate Vercel project with
`payment-api` as its Root Directory. It is deliberately isolated from the Expo
application.

## Current endpoint

- `GET /api/health` returns a small status response to verify that the Vercel
  Function is reachable.
- `POST /api/sandbox-checkout` creates a fixed-IDR-10,000 Sandbox bill and Midtrans
  checkout. It requires a bearer test token.
- `GET /api/sandbox-checkout-page` serves a small browser form for manually testing a
  checkout without Postman or browser developer tools.
- `POST /api/webhook` accepts Midtrans notifications, validates the signature
  and current Midtrans status, then updates the isolated test bill and
  transaction.
- `GET /api/sandbox-transactions` lists the 25 latest isolated test transactions.
  It requires the same bearer test token as the checkout endpoint.

This experiment writes only to `sandboxBills` and `sandboxTransactions`. It
does not read or write the app's real bills and does not use Andika's schema.
The checkout and transaction endpoints accept either the manual test bearer
token or a verified Firebase ID token. In the app, use Firebase ID tokens; never
put the manual test token in the mobile app.

Configure these Vercel Environment Variables before testing:

- `MIDTRANS_SERVER_KEY`: a **Sandbox** Server Key with **Snap Checkout: Write**
  permission, used to create test checkouts.
- `MIDTRANS_STATUS_SERVER_KEY`: a separate **Sandbox** Server Key with
  **Snap Checkout: Read** permission, used to verify transaction status. Midtrans
  grants one permission level per product per key, so checkout and status use
  separate least-privilege keys.
- `MIDTRANS_SIGNATURE_SECRET_KEY`: the **Sandbox Signature Secret Key** from
  Midtrans Access Keys. This is separate from a newly generated Server Key and
  is used only to verify notification signatures.
- `PAYMENT_SANDBOX_TEST_TOKEN`: a random secret of at least 32 characters.
- `FIREBASE_PROJECT_ID`, `FIREBASE_CLIENT_EMAIL`, and `FIREBASE_PRIVATE_KEY`:
  credentials for a Firebase service account with only the Firestore access
  this test needs.

Keep all these variables in Vercel only. Do not commit them or include them in
the mobile app. The manual bearer token is for browser/manual testing only. This
endpoint always calls the Midtrans Sandbox host; it has no production mode.

Call the endpoint with `POST /api/sandbox-checkout` and
`Authorization: Bearer <PAYMENT_SANDBOX_TEST_TOKEN>`. The response contains a
test order ID, amount, Snap token, and validated Sandbox redirect URL. Configure
the Midtrans Sandbox notification URL as
`https://<your-vercel-domain>/api/webhook`. Check the transaction status with
`GET /api/sandbox-transactions` using the same bearer token.

For a browser-based manual test, open
`https://<your-vercel-domain>/api/sandbox-checkout-page`, enter the test bearer
token in the password field, and submit. The page does not save the token in
browser storage.

The mobile payment screen also has a development-only Sandbox panel. It uses the
signed-in Firebase user's ID token and can list only that user's isolated test
transactions. This panel is not included in production app builds.

## Local development

Install the Vercel CLI and run `vercel dev` from this directory. No environment
variables are required for the health endpoint.

## Before implementing the real payment flow

- Store credentials only in Vercel Environment Variables; never commit them.
- Rotate any Midtrans credential previously exposed.
- Replace this isolated sandbox schema with the agreed bill schema; authenticate
  practitioners, check bill ownership and trusted amounts, and verify Midtrans
  notification signatures before updating real payment status.
