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

## Phase 1 operating guide

### Account owner setup

Open [Google sign-in settings](https://console.firebase.google.com/project/household-ledger-6556b/authentication/providers). Select Get started if prompted, then Google, Enable, choose a support email and Save. In Authentication settings confirm myhousebook.web.app is authorized. Keep credentials, exports and owner records out of GitHub and chat.

### Rehearsal and migration

Use a private staging copy first. Run the checks below in a clean checkout with Node 24 and Java 21. The integration suite uses a new isolated demo project and writes synthetic fixtures only.

```sh
npm ci
npm run check
npx playwright install --with-deps chromium
npx --yes firebase-tools@15.40.0 emulators:exec --project demo-ledger --config firebase.test.json --only firestore,auth "npm run test:integration"
```

For existing data, use a trusted operator environment with Google Application Default Credentials for the selected project. A Firebase CLI login alone does not authenticate the Admin SDK. Confirm verified Google identities and household ownership independently. Use a private file outside the repository with one entry per household, for example

```json
[{"house":"ABC123","member":"MEM001","uid":"firebase-auth-user-id","email":"verified@example.org"}]
```

Run `node scripts/migrate.mjs PROJECT_ID /private/household-map.json` to preview. Every household must be covered, including missing parent documents. A conflict stops the run. After verifying the backup, rehearsal, access freeze and preview, append `--apply-PROJECT_ID` using the same project ID. Each household commits independently. A rerun recognizes completed links. This removes unverified admin and UID fields from other legacy members. It never edits expenses. Recheck totals, relink members and test the release before reopening access.

### Release gate

The GitHub workflow checks pull requests and branch pushes and uploads dist only after success. It does not deploy. Require a successful run, a staging restore and a physical phone check before publishing. On Android Chrome and iOS Safari verify Google popup completion, QR joining, permission revocation, session recovery and sign-out. Mobile Chromium emulation covers layout and session behavior only.
