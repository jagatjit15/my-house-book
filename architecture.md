# MyHouseBook architecture

The browser runs a React SPA. Vite builds static assets into dist. Firebase Hosting serves the app and rewrites navigation to index.html. The manifest supports standalone display. There is no registered service worker or guaranteed offline ledger. The Android install uses browser storage scoped to the original origin.

## Trust boundaries

| Component | Responsibility |
| --- | --- |
| src/firebase.js | Session-scoped auth, Google popup, email/password and Firestore. Development mode named emulator selects demo-hk. |
| src/App.jsx | Resolves the private profile from the server, checks the member UID, loads the household key and opens or creates the private key transactionally. Errors block entry. |
| src/components/JoinTab.jsx and MembersTab.jsx | Auth, household creation, expiring invitations, membership roles and revocation. QR invitations carry a bearer secret in the URL fragment. |
| firestore.rules | Enforces identity, linkage, administrative continuity, writer rights, deletion locks and owner-specific private records. Client UI checks alone are insufficient. |
| src/HouseholdLedger.jsx | Subscribes to members, shared expenses and requests. Renders Dashboard, Expenses, History, Calendar, Members and Personal. |
| src/utils.js | Date ranges, INR display, payment shares and greedy debt matching. Balances use integer paise, assign remainders by sorted member ID and include payments across periods. Spending excludes transfers. |
| src/privacy.js and components/PrivacyControls.jsx | Transactional role transfers, settlement decisions and account deletion initiation. Personal cleanup and Auth deletion finish separately. |
| src/crypto.js | AES-GCM field encryption and legacy decoding. Random v2 keys are scoped by Firestore permissions. The service can access key material. |

## Firestore model

- users/{uid} contains the current household and member pointers or an erasure marker. Its keys/personal document stores private key material. personalTransactions/{id} stores the encrypted payload for new records.
- households/{hid} contains accessVersion, ownerUid and fieldKey. A deletion freeze records deletingBy. Final deletion reserves the ID with a tombstone.
- members/{mid} contains a display name, color, contribution status, optional UID and access flags. Former members retain an anonymous accounting identity. invites/{mid} stores a token and issuance time. Admins can reissue invitations. A claim binds an unlinked member and private profile together.
- expenses/{id} contains amount, date, category, paidBy, splitAmong, author and encrypted description. New entries record allocationIds to preserve shares across role changes. Older entries may only include fallbackContributors. Amounts and membership metadata are visible inside the household.
- allocation/roles is a derived index for splits covering more than seven distinct IDs including the payer. Writers populate it on demand. Firestore validates one member per addition and checks the split against contributor and viewer lists. Invalidate the index atomically on role changes, removal, revocation and account erasure. Remove it in the final household wipe. Small splits validate directly against members.
- settlementRequests/{id} tracks a proposed transfer. New requests use fromId.toId as the document key, so concurrent attempts compete for one pending slot. Each new paymentId identifies a distinct transfer. Legacy pending requests without paymentId keep their original ID for acceptance. Acceptance checks the request in a Firestore transaction, writes a deterministic settlement expense with the matching requestId and deletes the request. Rejection deletes the request. Accepted payments are immutable outside household erasure. A recipient can request a matching reversal. The payer must approve the offsetting entry, keyed by the original settlement ID. This records a payment reported by users. It does not transfer money.

## Personal Vault

PersonalTab.jsx subscribes to the current user's private collection. Server confirmation and decryption gate changes. vaultMutation.js compares the version originally displayed to the current version inside a transaction before individual saves and deletes. The optional family share is computed locally. The parser reads a selected file in memory, statementReview.js flags possible duplicates and statementImport.js verifies encrypted pages after saving. Retry IDs and committed-row markers live in the open preview. A changed or missing committed entry stops retry for reconciliation. LegacyRecovery reads only the signed-in UID key on explicit request, and routes reviewed data through the same importer. Closing or reloading loses that in-memory plan. Compare the deployed revision before assuming this flow is live.

## Operations

See [AGENTS.md](AGENTS.md) for project conventions, [PRIVACY_ASSESSMENT.md](PRIVACY_ASSESSMENT.md) for migration and recovery precautions and [PRODUCTION_READINESS.md](PRODUCTION_READINESS.md) for release evidence.
