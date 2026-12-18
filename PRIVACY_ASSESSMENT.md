# HisabKhata privacy assessment and release plan

## Production review ? 19 December 2026

The deployed policy allowed public household access. The release closed public access before migration. A 30-day Cloud Logging query returned no matching Firestore Data Access entries. That result cannot establish whether unauthorized access occurred. Preserve available evidence and have the incident owner assess exposure, affected people and any notification obligations.

One household had no parent document. A private profile, its corresponding admin member and the verified Firebase Auth identity of the signed-in project operator agreed. The atomic migration restored the parent, retained only that verified administrator, kept unlinked members without access, removed redundant email fields and encrypted nonempty expense descriptions. The operator verified record counts, amounts and description round trips. A Windows user-protected recovery copy was checked before migration. Restrict it to recovery and retire it after recovery and incident review.

The deployed rules matched the tested source. Hosting served the release bundle with no-referrer and frame denial. Browser checks used isolated synthetic accounts. No production sign-in was performed.

## Procedure for future migrations

1. **Check production immediately.** The release owner should compare deployed rules with the repository history. The previous rules allowed public household reads and writes. If live, temporarily deny household access, preserve relevant logs and review the exposure window with the incident lead. Keep personal records owner-only. Never restore public rules as a rollback.
2. **Reconcile identities before enabling households.** During a write freeze, take a restricted recovery snapshot. Treat existing roles, links, invite documents and version markers as untrusted. Verify administrators independently and reconcile each Firebase UID with the intended member. Quarantine conflicts. Never infer identity from names, email prefixes, old QR codes or device storage.
3. **Migrate in staging first.** Use a trusted administrator process. Preserve household and member IDs used by existing records and field encryption. Remove stale invitations and shared email fields. Set explicit boolean roles and clear unverified UID bindings entirely. For each confirmed account write matching user householdId/memberId and member authUid. Require a verified admin. Set accessVersion to 2 last. Leave unresolved households locked. Reconcile record counts, totals and decryption. Reissue invitations for unlinked members. The client does not perform this migration.
4. **Verify each release.** Run the tests below and exercise two separate browser sessions with synthetic data. Test QR sign-in, expired and replaced invites, sign-out and back navigation, shared-device switching, revocation while open, offline refusal, statement previews and interrupted deletion. Confirm no financial records appear before server verification. Check network traffic for unexpected destinations. Record pass/fail evidence without customer data.
5. **Coordinate rollout.** Deploy restrictive rules before the compatible client. Monitor denied operations using counts only. Pause rollout if legitimate access fails or unauthorized access succeeds. Keep a restrictive maintenance ruleset available and restore only verified records. Assign an owner and due date to outstanding risks before sign-off.

## Data inventory and defaults

| Data | Purpose and recipients | Retention and controls |
| --- | --- | --- |
| Account credentials, email and display name | Firebase Authentication for sign-in. Google participates when selected. | Browser session persistence. Firebase account deletion is separate from ledger deletion. |
| UID, member name, roles, expenses and settlements | Household accounting in Firestore. Active members can read the shared ledger. | Admins manage access. Revocation preserves history. Contributors can change shared expenses. A deleted ledger retains a reserved ID. |
| Invitation | Admin issues a bearer code for one unlinked member. Share privately. | Reissuing replaces the previous code. Claim expires after 24 hours and binding prevents reuse. Expiry does not erase the invite document or spent claim value. |
| Statement file and personal transactions | Browser parses the file. Selected rows sync to owner-only Firestore records. | No new application transaction cache. Personal records persist separately until deleted. Family totals default off. |

## Controls and residual risks

- **Legacy devices.** The app ignores old browser mappings and offers explicit cleanup. Recover unsynced data before erasing old profiles. Cleanup is per browser. Review older sign-in sessions separately.
- **Encryption.** New personal transactions are encrypted as complete records. Household descriptions and payment methods use a separate random key. Keys are available to authorized Firestore readers of their respective scopes. This is not end-to-end encryption. Shared amounts, dates, categories and names remain visible to members. Test key rotation and restoration before replacing keys. Revoking access cannot recall downloaded copies.
- **Erasure.** Household deletion freezes writes and pages through known collections. The initiating admin must resume an interrupted deletion. Other accounts can retain stale links. Personal deletion requires recent sign-in, removes personal records, key, profile and sign-in, and anonymizes a linked non-admin member. Transfer admin responsibility first. Shared descriptions can contain names. Check for concurrent writes, partial account deletion, backups and residual identifiers before closing an erasure request.
- **Operations.** Establish retention and incident ownership, review audit coverage and cost, verify hosting regions and service providers, and test recovery quarterly. Reassess changes to access, data fields or integrations before release.

## Repeatable checks

Use a dedicated local Firestore emulator. The test replaces the rules for demo-hk only on loopback. Start it in one terminal with the emulator JAR path adjusted as needed.

```powershell
java -jar "$env:TEMP/hk-firestore.jar" --host 127.0.0.1 --port 8198 --project_id demo-hk --rules firestore.rules
```

In another terminal run the following. Require zero failures and zero skipped tests. Without the environment variable the emulator test skips.

```powershell
$env:FIRESTORE_EMULATOR_HOST = '127.0.0.1:8198'
node --test tests/*.test.js
npm.cmd run lint
npm.cmd run build
```
