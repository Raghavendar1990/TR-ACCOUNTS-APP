# Play Data Safety — implementation review (prototype)

This is a draft internal checklist, not a submitted Play Console declaration.

## Data types observed in code
- Personal information: full name, phone number, date of birth, and gender are required during local registration; age is calculated from date of birth. Google account email and UID are processed for sign-in. Phone number is not SMS-verified.
- Financial information / user-generated content: ledger transactions, business records, invoices, inventory, proofs/attachments.
- App activity: sync and backup metadata, account/device approval request records.
- No SMS/self-SMS/phone OTP; no contacts, location, camera, microphone, or advertising SDK use identified in the current source.

## Processing/storage
- Local ledger, Business Suite records, and proofs: AES-GCM encrypted; Android Keystore-backed key in native builds, WebCrypto key in browser builds. Legacy plaintext Business Suite records are migrated to encrypted local envelopes.
- Cloud ledger and backup: AES-GCM encrypted before Firestore writes. Key recovery is Firebase-controlled escrow, so this is not end-to-end encryption.
- Profile metadata: local encryption and a separate owner-only Firestore profileKey; approved secondary devices cannot read/decrypt the key. Legacy plaintext and older shared-ledger-key envelopes migrate on owner login; secondary parent reads are blocked until migration. Verify migration on devices.
- PIN security: app, login, and Personal/Business switching hashes use salted PBKDF2-SHA256 (210,000 iterations) and encrypted local envelopes. Five-failure cooldowns are implemented; local lockout is not a substitute for OS/device security.
- Approved devices: owner-approved secondary Gmail accounts can sync ledger entries to the owner UID; owners can revoke UIDs. Profile writes and Google backup chunks remain owner-only. Verify on two real devices.
- Authentication: Google/Firebase Authentication.
- Service provider: Firebase/Google services for authentication and Firestore sync/backup.

## Required before Play submission
- In-app account/data deletion is implemented in the remediation branch; verify Google re-authentication, all Firestore subcollections, local IndexedDB/Keystore, app-managed backup-folder cleanup, and exported-backup limitations on a real device.
- Verify all data types, purposes, optionality, retention, and sharing against production Firebase configuration.
- Confirm no unused Phone Auth/SMS SDK components remain.
- Finalize and publish privacy notice at a stable public URL.
- Submit accurate Data Safety declaration and verify it against APK/manifest/network behavior.
- Test account deletion, sync, backup/restore, and sign-in on real devices.
- Review Android permissions and API 36 target on the release build.
- This draft is not a substitute for legal review or a Play Console declaration.
