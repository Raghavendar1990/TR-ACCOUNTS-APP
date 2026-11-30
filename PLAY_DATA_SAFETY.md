# Play Data Safety — implementation review (prototype)

This is a draft internal checklist, not a submitted Play Console declaration.

## Data types observed in code
- Personal information: optional name, phone, date of birth, age, gender; Google account email and UID.
- Financial information / user-generated content: ledger transactions, business records, invoices, inventory, proofs/attachments.
- App activity: sync and backup metadata, account/device approval request records.
- No SMS/self-SMS/phone OTP; no contacts, location, camera, microphone, or advertising SDK use identified in the current source.

## Processing/storage
- Local ledger/proofs: AES-GCM encrypted; Android Keystore-backed key in native builds, WebCrypto key in browser builds.
- Cloud ledger and backup: AES-GCM encrypted before Firestore writes. Key recovery is Firebase-controlled escrow, so this is not end-to-end encryption.
- Profile metadata: remediation branch encrypts profile locally and in Firestore; legacy plaintext records migrate when read. Verify migration, cloud-key recovery, and cross-device profile reads.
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
