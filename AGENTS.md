# MyHouseBook project memory

## Product and priorities

HisabKhata is the repository name. MyHouseBook is the user-facing product. It is a React and Vite web app installed as a PWA on Android, with Firebase Authentication, Firestore and Firebase Hosting. Households share expenses and record settlements in INR. Each signed-in person has a separate Personal Vault for income, expenses, investments and statement imports. Treat privacy, recoverability and correct balances as release criteria.

Read the current code, [architecture.md](architecture.md), [PRIVACY_ASSESSMENT.md](PRIVACY_ASSESSMENT.md) and [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) before changing the relevant flows. Recheck dates and evidence. Update these notes when decisions change. Keep secrets, identity details, financial records and user-specific incident details out of project memory.

## Invariants

- Authorize in firestore.rules. Verify both the private profile link and active household membership. A household ID, device cache or email alone never grants access. Verification errors must not enable reassignment or destructive operations.
- Preserve owner continuity on role changes. Preserve prior allocations on departure. New splits must exclude inactive participants. Keep spending totals separate from net debt and count an accepted transfer exactly once. Test both parties after reload.
- Personal Vault data belongs to the account, even when household membership changes. Never include vault records in shared data. Never write plaintext as an encryption fallback. Firebase stores keys alongside protected scopes, so avoid claims of end-to-end encryption.
- Statement files stay on the device. Only selected rows may sync. Require server verification before success. Preserve the preview on failure, avoid overwriting edits on retry, and show imported dates. Distinguish preview rows, accepted writes, verified reads and filtered display totals.
- An empty view does not establish deletion. Check account, origin, active period, search, sync and deployment version. Avoid clearing device storage or uninstalling the PWA during recovery. Never merge guest records automatically. Use synthetic fixtures in tests and keep raw statements and financial logs out of Git.
- Account erasure, household deletion, device cleanup and sign-out are separate actions. Confirm destructive intent. Exercise interrupted and concurrent operations in isolation. Preserve only documented deletion markers.

## Development and release

- Start with git status and preserve existing work. Use npm.cmd on Windows. Check package.json and package-lock.json. Use npm.cmd ci in a clean checkout.
- Plain npm.cmd run dev uses the configured live project. For testing use the demo-hk emulators and npm.cmd run dev -- --mode emulator --host 127.0.0.1. See the readiness report for ports. Never seed live data for tests.
- Run `node scripts/check-readiness.mjs` with the dedicated Firestore emulator running. It reloads rules in demo-hk, runs tests, lint and build, and checks the production dependency tree. A skipped rules suite is insufficient for release. Use the manual checklist for UI and recovery.
- Git commit, GitHub push, production deployment and data migration are separate actions. Match scope to the current request. For a release, verify the project and site, rules/client compatibility, rollback and the actual served build. Never roll back to public access rules.
- Report what was tested, what remains unknown, and whether changes are local, pushed or deployed. Keep this file concise and durable. Put dated findings in the readiness report.
