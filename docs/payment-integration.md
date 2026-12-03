# Payment integration status

## Current implementation

The payment feature currently contains client-side contracts and presentation
helpers only:

- `src/types/payment.ts` defines the expected bill, transaction, checkout, and
  payment-status types.
- `src/services/payment-contract.ts` defines the operations a future payment
  data source must provide.
- `src/services/payment-checkout.ts` opens an HTTPS checkout URL only when its
  hostname is an approved Midtrans checkout host. The browser result is not
  proof that a payment succeeded.
- `src/utils/payment-format.ts` formats payment amounts, dates, and statuses.
- `src/app/praktikan/pembayaran.tsx` currently shows a placeholder because no
  payment data source is connected.

These types are a provisional client contract. They do not establish the
Firestore collection names or the final bill schema.

## Required backend responsibilities

The mobile app must not contain the Midtrans Server Key or signature secret and
must not write a successful payment status directly to Firestore.

A trusted backend must:

1. Authenticate the caller and authorize access to the requested bill.
2. Create a Midtrans transaction using the amount from the trusted bill record,
   not an amount supplied by the client.
3. Return the transaction identifier and Midtrans redirect URL to the app.
4. Verify Midtrans's notification signature and validate the notification
   before changing transaction or bill status.
5. Persist verified status changes and make them available to the app.
6. Trigger payment notifications only after the verified state change.

Returning from the checkout page, closing the browser, or receiving a
client-side status must never be treated as confirmation of payment.

## Decisions needed before connecting data

- Agree with Andika on the bill document schema and how it references the
  practitioner, session, and attendance record.
- Agree on the backend hosting approach before adding endpoint code. Firebase
  Functions deployment currently requires a billing-enabled Firebase plan;
  Vercel was discussed as an alternative but has not been selected or set up.
- Use rotated Midtrans credentials. A credential previously shared in chat
  must be treated as exposed; do not reuse it.

Once these decisions are made, update the provisional types and implement the
data source and backend against the agreed schema and hosting environment.
