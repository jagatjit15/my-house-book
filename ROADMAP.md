# MyHouseBook release plan

## 1. Protect existing households before rollout

This branch changes access for every household. Deploying rules alone locks out existing users. Deploying the UI alone leaves the existing permissions in place.

1. Back up Firestore and verify a restore in an isolated project. Inventory household IDs using member records as legacy households may have no parent document. Audit existing member roles, pending requests, expense authors and historic settlements. The old rules allowed unauthenticated writes, so independently confirm ownership.
2. Enable Firebase Authentication with Google in staging, authorize the hosting domain and check the web config. Have each verified household admin sign in and privately supply the Firebase UID shown on the join screen. Verify the UID against the account in Firebase Authentication.
3. In a maintenance window freeze client writes and block public reads. Use trusted administrative access to set the existing households/{house} document fields owner (verified UID) and firstMember (existing member ID), merge uid and isAdmin=true into that member and set households/{house}/access/{uid} with memberId. Clear unverified legacy uid and admin assignments. Preserve expense IDs, amounts and dates. Reconcile totals against the backup.
4. Deploy the rules and client together in staging. The admin can use a saved profile or HOUSE-MEMBER code. Other users sign in and share the displayed UID privately. The admin selects Link account on the correct member, then shares the QR code. Relinking invalidates the old membership. Never use a code alone as proof of identity.
5. Test with two real Google accounts and an outsider. Check revocation, account switching, mobile QR entry, CSV, concurrent reminder confirmations and UPI handoff. Repeat the verified migration in production only after every household has an approved admin. If verification fails, keep access closed and restore the backup under restricted rules.

## 2. Improve everyday use

- Replace manual UID exchange with expiring one-use invitations and verified account approval. Track join completion and failed sign-ins.
- Show category budgets, budget history and optional notifications. Monthly limits currently repeat until changed. Alerts appear on the dashboard at 80% and 100%.
- Add recurring schedules, skipped months, end dates and catch-up review. Current reminders start the following month, use the last valid day and require confirmation. Edit the original expense to stop them.
- Add filtered CSV, printable PDF and XLSX reports. The current CSV includes all dates and settlement rows. Exclude settlement rows for spending totals.
- Split the chart bundle and measure mobile startup. Test keyboard navigation and accessible contrasts.

## 3. Financial integrity and payment verification

- Move allocation validation and recurring posting to a trusted backend before unattended posting. Validate participant membership and amounts in paise, preserve historical contributor status and keep an audit trail of corrections.
- Select a payment provider after confirming India onboarding, fees and webhook support. Store provider transaction IDs, verify signed callbacks server-side and reconcile duplicates, failures and refunds. UPI links currently open an external app. They provide no bank confirmation. Only accept requests after checking receipt.
- Release gate for automatic reconciliation is zero duplicate postings across retries and no credit for failed or unverified payments.

## Local checks

Run npm ci, npm run lint, npm run build and node tests/finance.test.js.
Run the Firestore emulator on 127.0.0.1 port 8182 with project demo-ledger and this branch's firestore.rules, then run node tests/access.mjs. Expected denied operations log permission errors. The final line must say Access checks passed.
