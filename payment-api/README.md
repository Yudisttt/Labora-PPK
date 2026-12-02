# Labora Payment API

This folder is intended to be deployed as a separate Vercel project with
`payment-api` as its Root Directory. It is deliberately isolated from the Expo
application.

## Current endpoint

- `GET /api/health` returns a small status response to verify that the Vercel
  Function is reachable.

This is only a deployment smoke test. It does not create payments, access
Firestore, or receive Midtrans notifications.

## Local development

Install the Vercel CLI and run `vercel dev` from this directory. No environment
variables are required for the health endpoint.

## Before adding payment endpoints

- Confirm the Firestore bill schema with the owner of the billing feature.
- Store credentials only in Vercel Environment Variables; never commit them.
- Rotate any Midtrans credential previously exposed.
- Verify Midtrans notification signatures on the server before updating a
  payment status.
