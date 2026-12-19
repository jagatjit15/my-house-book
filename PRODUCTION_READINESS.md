# MyHouseBook production readiness

## Local verification on 19 December 2026

**Hold deployment for device and rollout checks.** These results supersede the original observations below. All data was synthetic. No production records were inspected or changed in this pass.

- The readiness script passed 25 tests with no skips, lint, the Vite production build and the npm production audit. The full npm audit following dependency updates reported zero known vulnerabilities. SheetJS is pinned to the vendor tarball. Installation under Node 22.12 emitted engine warnings. Use Node 24.12 or newer. A clean dependency install and verification passed locally under Node 25.5 before the final changes. The final workspace passed the readiness script.
- In 390px Chrome against local Auth and Firestore, all six tabs fit. A text PDF produced the expected transaction. A denied CSV save retained the preview, retry verified two older rows, reload showed them, and duplicate selection defaulted to zero. A synthetic XLSX round trip passed in Node. Only selected rows should sync.
- Two accounts recorded and accepted a payment. Both parties saw All settled up after reload. With long names, the settlement control was visible and passed hit testing at 320, 360, 390, 420, 430 and 768 CSS pixels. Additional browser checks passed for blocked admin action, double-click expense submission, vault sync failure and recovery, private record reload and household erasure.
- New expense allocations persist across role changes. Legacy entries without snapshots cannot reliably reconstruct past contributor lists. Settlements use all dates. Spending retains the selected period. Firestore requires the recipient to consume the matching pending request when recording a settlement.
- Zoom and navigation labels were corrected. Parsers and the spending chart load on demand. The main bundle is 954 KB (287 KB gzip) and triggers the Vite chunk warning.

- Browser checks against synthetic CSV files verified 61 rows after a 20-minute interruption and 91 rows after a 25-minute interruption. The preview stayed open in each case. Retry and duplicate checks passed. Browser reload warnings are best effort. No process eviction was simulated.
- Tests cover concurrent settlement requests, stale approvals, stale vault updates and deletes, currency formats, Excel dates and paise conservation. Browser checks covered a simulated year change and repeated submission of a manual entry. Timed rebuilds ran under seven timezone settings. The long-running browser session was interrupted before its planned endpoint.

## Remediation verification on 19 December 2026

- Emulator tests covered seven and eight participant splits, unauthorized allocations, a viewer-only split, role invalidation, deletion after a confirmed import page, immutable payments, rejection of incorrect reversal amounts and one accepted offset per payment. The client chooses all active contributors for viewer-only splits. Rules verify eligibility but do not prove that the submitted fallback includes every active contributor.
- Mobile-sized Chrome verified settlement visibility at six widths, both balances after reload, a two-party reversal, and local recovery followed by scoped removal and a cloud reload. A separate synthetic guest key remained intact. Plain and legacy masked formats were exercised in unit tests. JSON downloads are unencrypted and optional.
- Parser regressions cover transaction references preceding DR or CREDIT, trailing negative signs, invalid CSV monetary fields, and dotted year-first dates. The success receipt no longer claims a specific active period. Retry conflicts require a fresh review. The preview and committed-row markers do not survive process eviction.
- For staging, include a manual check of the historical split confirmation and exported JSON. Check that restoring the current release rules and client together preserves access to existing entries. Never use permissive rules as a rollback.

## Before release

1. Verify a clean install and stage the new rules and client together. Old clients also lack allocationIds and atomic index invalidation for membership changes. Old clients cannot send new requests without the pair key and paymentId or accept payments without requestId. Ensure old installations refresh before enabling the rules. Test an installed PWA updating from the previous version, stale tabs, simultaneous requests from two devices, and a rollback.
2. On physical Android, repeat imports of over 30 rows, background and resume, interrupt connectivity, reopen, and reconcile against synthetic originals. An unfinished preview is memory-only. Never clear browser data as a recovery step. Legacy data migration is unresolved.
3. Check representative redacted bank layouts, TalkBack and large files. The file limit is 10 MB, PDF limit 100 pages and preview limit 5,000 transactions. These limits do not bound decompressed workbook memory. Verify large vault performance and recovery from backup.
4. Verify real authentication providers and hosting configuration in staging. Review legacy pending payments and measure the extra transactions needed to populate the role index for larger groups. No security certification is implied.

## Original assessment before fixes (historical)

**Decision on 19 December 2026 - hold the next release.** This review covers local main at a49aa0c plus the pending Personal Vault importer, its UI and tests. A passing build does not clear the financial, recovery and dependency blockers below. No production changes were made for this assessment.

## Mobile experience

Estimated scores for the entry screen and six ledger tabs, out of 10. The audience is a household using an Android PWA. Public search visibility matters only for the entry page.

| Area | Score | Evidence and next action |
| --- | ---: | --- |
| Search | 8 | One 11-character title and one sign-in H1, no HTML meta description. Add a short description for the public page only. |
| Content | 6 | The uploader suggests broad bank coverage and PDF support. One valid synthetic PDF returned zero rows. Explain supported layouts and provide a meaningful error when no rows are recognized. |
| Task completion | 5 | Clear sign-in and import actions. No visible support route for recovery. A settled debt still invited another payment. |
| Accessibility | 2 | Zoom disabled in index.html, four icon-only navigation buttons without visible names or aria-labels across History and Calendar, and login labels without input associations. Enable zoom, label previous and next period controls, associate labels and inputs, and test modal focus and keyboard use. |
| Technical basics | 7 | Charset, language and viewport exist. All six tabs fit 390 CSS pixels in the synthetic case. The manifest declares a 512-square icon but the PNG is 1254-square. Generate accurate regular and maskable icons. |

## Release blockers

1. **Accepted payments still appear payable.** src/HouseholdLedger.jsx lines 331 and 420 use a spending-only list for debt calculations. In two isolated Chrome sessions, A paid INR 100 split equally. B requested INR 50 and A accepted. After reload, B still saw INR 50 and Settle Now. The transaction prevents reusing a single request but a new one can be created. Keep expenses excluding transfers for spending charts. Include accepted payments exactly once in balances. Define carry-forward across months, then test full and partial payment, rejection, duplicate approval and payment in a later period. Until corrected, reconcile against actual payment history before sending money again.

2. **Statement reader dependencies require remediation.** The production dependency audit reported eight affected packages, one critical, six high and one moderate. These are package findings, not evidence of exploitation. pdfjs-dist 5.6.205 and xlsx 0.18.5 handle files directly. Review the [PDF.js advisory](https://github.com/advisories/GHSA-hq66-cqwq-w95j), [SheetJS parsing advisory](https://github.com/advisories/GHSA-4r6h-8v6p-xvw6) and [SheetJS performance advisory](https://github.com/advisories/GHSA-5pgg-2g8v-p4x9). Use a patched, verified source or replace the parser before enabling affected formats. The current npm xlsx channel offered no fix. Check browser reachability of transitive Firebase, gRPC, protobuf and websocket findings separately. Avoid automatic breaking upgrades. Recheck the lockfile, browser bundle and all import fixtures after updating.

3. **PDF import fails in Chrome.** src/utils/statementParser.js lines 277-299 and 812-827. A text PDF generated in Chrome logged a missing GlobalWorkerOptions.workerSrc and showed zero preview rows. Bundle the worker from the same patched library version locally. Stop parsing on PDF failure, distinguish password protection, image-only documents and unsupported formats, and never fall back to importing binary bytes as text. Add file, row and page limits before expensive processing. Confirm correct totals using synthetic fixtures on Android. This failure does not explain a preview that already contained transactions.

4. **Legacy local records can be erased before recovery.** src/components/JoinTab.jsx renders DeviceCleanup before authentication. src/components/PrivacyControls.jsx lines 7-27 remove matching keys across profiles after a confirmation. A warning is the only recovery step. Remove broad cleanup from the signed-out screen. Provide account-bound recovery, preview, conflict checks and verified transfer before offering scoped deletion. Keep unverified guest records separate. The original missing-vault incident remains unresolved.

5. **Financial dates and amounts can be misleading.** src/utils/statementParser.js lines 33-123 accepted 31/02/2026, converted 15012026 to 1501-20-26 and substituted today's date for invalid text. PersonalTab.jsx uses UTC for personal dates but local time for family shares. src/utils.js lines 64-82 and 164-183 advanced 31 January 2026 to 3 March, rounded INR 12.51 to INR 13, and returned no transfer for balances of plus and minus INR 1. Reject ambiguous or impossible dates for manual review, use a consistent local calendar, navigate from the first of each month, and reconcile integer paise including split remainders. Test at local midnight and year boundaries.

## Next priority

- **Deletion and restoration.** A revoked member can clear a detached profile link without anonymizing the old member. Review retention of that UID, name, spent invitation and claim token. Account erasure only checks the current link. Reconcile stale references and run a restore drill in an isolated project. Confirm actual backup retention and audit coverage before release.
- **Role and schema boundaries.** In firestore.rules lines 155-182 the expense shape does not require a nonempty split list, a valid calendar date or existing referenced members. Settlement creation does not verify a distinct, active receiver. The UI still offers write actions to viewers. Align controls with permissions and add negative emulator cases. Confirm role changes do not rewrite historical debts.
- **Import continuity.** The pending import plan lives in component state. Navigation, reload or Android process eviction can discard it. An interrupted import may already have saved some pages. Test leaving and returning, distinguish confirmed and pending rows, and preserve retry safety without persisting plaintext. Verify behavior beyond 30 rows on a physical device.
- **Mobile reliability.** Initial JS measured about 2.05 MB before compression and 626 KB gzip. Lazy-load parser and chart code. Test long names, large vaults, slow connections, app backgrounding and real installed-PWA updates. No offline guarantee is established.
- **Release hygiene.** The statement verification helper is a new file. Include it with PersonalTab.jsx and its tests. Run from a clean checkout before publishing. Default development mode points at the deployed Firebase project.

## Evidence and repeatable checks

1. Use a disposable demo-hk project on loopback. Start Firebase Auth on 9099 and Firestore on 8198 with the CLI command in README.md. The rules test replaces the local demo policy. Do not point it at live data.
2. Run `node scripts/check-readiness.mjs` with dependencies installed. This run passed 14 tests including emulator coverage, lint and Vite build. The command correctly exited nonzero on the npm production dependency audit. The audit sends package metadata to the configured registry.
3. In a second terminal run `npm.cmd run dev -- --mode emulator --host 127.0.0.1`. Use two isolated accounts. Test creation, invite expiry and replacement, join, revocation, recovery, viewer restrictions and both deletion workflows. Repeat the expense and payment scenario above, then compare dashboard, history and calendar.
4. Use fabricated statements only. Verified in a 390-pixel Chrome viewport that a simulated save denial retained the CSV preview, retry confirmed two older entries, reload showed both in All Time and repeat selection defaulted to zero. The emulator test also exercised a partial 31-row import and refused to overwrite an edited row. Verify PDF and spreadsheet imports separately.
5. Still unverified in this pass are physical Android installation, real Google sign-in, password-reset delivery, accessibility with TalkBack, production-environment permissions, sustained load, backup restore, incident history and real bank layouts. No customer records or credentials are needed for routine testing.

Release only after the blockers have fixes or documented scope decisions, repeated evidence and an explicit deployment request. Verify the actual rules and served assets after any authorized deployment.
