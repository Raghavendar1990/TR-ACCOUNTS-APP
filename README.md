# TR Accounts Book

Mobile-first person-wise and business accounting app. The security/play-readiness remediation is in pull request #2 and remains **not production-ready** until CI, external Firebase/Google setup, privacy review, and real-device tests are complete.

## Security work implemented in the remediation branch (static-code status)
- AES-256-GCM encryption for local ledger, Business Suite records, and proof data. Android uses a non-exportable Android Keystore key; browser/PWA uses WebCrypto/IndexedDB. Legacy plaintext Business Suite storage is migrated to encrypted local envelopes.
- Profile metadata uses encrypted local envelopes and a separate owner-only Firestore profileKey. Approved secondary devices cannot decrypt owner profile metadata. Legacy plaintext and older shared-key profile envelopes migrate on owner login; secondary access is blocked until migration. Device migration still needs testing.
- App/login/switching PIN hashes use salted PBKDF2-SHA256 (210,000 iterations), encrypted local hash envelopes, and legacy hash migration. Five-failure timed cooldowns are implemented; local lockouts are not a substitute for OS security.
- Cloud ledger sync and Google backup use AES-GCM with Gmail-authenticated key escrow. This is **not end-to-end encryption**; Firebase project administrators can access the escrowed key.
- Different-Gmail device approval requests, status checks, owner review, owner revocation, and approved-device self-revocation are implemented in code. Revocation resets the request state so the device can request again; disconnect/account deletion removes the request record where Firestore permits it. Approved devices sync ledger entries to the owner UID after server-side approval; Google backup chunks and profile writes remain owner-only. Firestore rules restrict approved-device UID updates and cloud-key rotation to the owner UID, except a device may remove only its own UID from the approved list.
- Legacy root-level plaintext ledger migration is owner-only; it preserves existing sync entries/tombstones, adds and verifies missing encrypted entries, then removes and verifies the legacy plaintext root field. Approved devices cannot create or update root-level plaintext data.
- Account/data deletion code re-authenticates with Google and deletes the user's Firestore parent/subcollections, Firebase Auth account, local IndexedDB/localStorage/Keystore data, and attempts app-managed backup-folder cleanup. Exported backups outside the app-managed folder are not deleted; cleanup failures are reported.
- Android workflow targets API 36, disables Android OS backup, removes unused legacy permissions, audits merged permissions, and separates debug signing from release signing. When keystore secrets exist, main builds signed APK/AAB and verifies package/signature/API/permissions. Public production release is blocked until Firebase OAuth SHA-1 matches; an unsigned-to-public debug release is never treated as production.
- A draft Privacy Notice and Play Data Safety checklist are included; neither is final nor submitted.

## Privacy and Play readiness
- [Draft Privacy Notice](privacy-policy.html)
- [Play Data Safety review checklist](PLAY_DATA_SAFETY.md)
Both documents are drafts. Final support/contact details, privacy review, Play Data Safety submission, and live/device verification are pending.

## Features
- Dashboard totals, person-wise ledgers, transaction add/edit, history filters, recycle-bin restore/delete
- Person-wise statements, date filtering, opening/running balance, print/PDF, WhatsApp sharing
- Local JSON backup/restore and proof attachments
- Business Mode: business ledgers, sales, purchases, inventory, customers, suppliers, expenses, payroll, cash/bank/UPI, reports and invoices
- Business profile, optional logo, office phone numbers, address, GSTIN, A4 invoice, item GST and optional signature
- Telugu/English labels, dark/light themes, PIN/recovery, optional fingerprint lock, Personal/Business mode switch
- Gmail/Google sign-in, cloud sync and backup

## Remaining blockers / verification gates
- PR #2 head `2b0cd2e9cd6bfe46cb5aabb804c6a9114395890d` (verified 1 December 2026): Validation run #810 **PASS**; Android Build #762 **PASS**. API 36 SDK setup, debug APK assembly, package/target SDK/manifest/permission audits, debug signature verification, `npm ci`, and high-severity dependency audit passed. Production APK/AAB signing and Firebase OAuth SHA-1 match steps were **SKIPPED** (release secrets not configured); publish job was skipped on the remediation PR.
- Latest PR debug artifact #15428587343 was fresh-downloaded and verified: ZIP SHA-256 `60b050e2d02dbf1abc631f4875a0432aaf554c8944aad331e4abf02412dc2ac8` matches GitHub artifact metadata; ZIP integrity passes. APK SHA-256 `54a9e2a207f7e1683c86f8df5e195b0a55760d2f52fdca8a2e62d40c7dd94976` (11,283,701 bytes); `jarsigner` verification exit 0. Debug certificate SHA-1 `41:AF:45:0E:6A:12:4D:8D:6D:81:1E:0F:54:FE:F3:2B:54:AE:C0:3D`. Debug artifact only, not a production release.
- Runtime dependency audit passed on Android build #734 (no high-severity runtime vulnerability reported).
- The Android build workflow keeps `contents: read` on the build job and limits publishing to the main-only job. Latest PR-head CI confirms the workflow refactor passes.
- Production signing secrets are not confirmed. A signed release APK and AAB have not been verified.
- Release certificate SHA-1 must be registered in Firebase/Google OAuth Console. The production workflow requires a FIREBASE_OAUTH_SHA1S secret populated from Firebase/Google OAuth Console and checks the release signer against it; the live Console still must be verified by the owner.
- Firestore rules must be deployed to the live Firebase project and verified; no live deployment has been confirmed.
- Test Gmail sign-in, multi-device sync, conflict preservation, cloud backup/restore, owner approval, account deletion, PIN/fingerprint/splash, and app switching on real Android devices.
- Final public Privacy Notice, support contact, Play Console Data Safety declaration, and account deletion policy must be reviewed/published.
- Full test coverage and Play Console testing are pending. Daily/weekly backup scheduling is not implemented.
- Final integration of the owner's original logo/photo is pending.

## Data and backup safety
Ledger and proof files are encrypted locally. Profile metadata and PIN hashes use the remediation-branch protections described above, but the migrations and runtime behavior are not yet device-tested. Cloud encryption uses Firebase-controlled key escrow, not end-to-end encryption. Use a separate backup and do not rely on the prototype as the only financial record.

## Firebase setup
See [FIREBASE_SETUP.md](FIREBASE_SETUP.md). Enable Google sign-in, register debug/release Android SHA-1 certificates in Firebase/Google OAuth, publish the updated Firestore rules, and verify sync/backup/restore/device approval with test accounts and two devices.

## Builds
- Debug APKs are debug-signed and must be treated as testing/prerelease artifacts, not Play Store releases.
- Production APK/AAB are only built when all Android release signing secrets are configured and the Firebase OAuth SHA-1 gate passes.
- No real-device or Play Console tests are claimed.

## Validation
GitHub Actions validation checks JavaScript syntax and static guardrails. Static checks do not replace build, live Firebase, privacy review, or device tests.


- Firestore rules are in `firestore.rules`. They require an authenticated owner or approved-device UID and allow only encrypted profile/ledger/backup data.
- `firebase.json` and `.firebaserc` now identify the Firestore rules file and configured Firebase project for a future authenticated deployment. Live rules deployment is not verified in this automation.
