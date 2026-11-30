# Firebase / Google Cloud setup for TR Accounts

## 1. Firebase and Google sign-in
1. Open Firebase Console using the account that will own TR Accounts cloud data.
2. Select the TR Accounts Firebase project.
3. Enable Google sign-in and add the hosted app domain to authorized domains if needed.
4. Register the Android package and both debug/release SHA-1 signing certificates in Firebase/Google OAuth Console.
5. Do not enable Firebase Phone Auth; SMS, self-SMS, SIM selection, and OTP are not used by the app.

## 2. Firestore rules and live deployment
1. Create Firestore in production mode and choose a suitable region.
2. Review and publish firestore.rules.
3. `firebase.json` and `.firebaserc` now point to the app's configured project and reviewed rules file.
4. Verify live rules in Firebase Console or with authenticated Firebase CLI tooling. Repository static validation does not prove deployment.
5. Deployment credentials/tools are not available in this automation run, so no live deployment is claimed.

## 3. Encryption and profile migration
- Local ledger and proof data use AES-GCM. Android native builds use Android Keystore; web builds use WebCrypto/IndexedDB.
- Profile metadata is encrypted locally and in Firestore with a separate owner-only profileKey. Approved secondary devices cannot read the key or decrypt the profile; access to parent documents is blocked until legacy plaintext/profile envelopes are migrated by the owner. Older profile envelopes encrypted with the shared ledger key are re-encrypted on owner login. Test migration and owner/secondary access on real devices before relying on it.
- App/login/switching PIN hashes use salted PBKDF2-SHA256 (210,000 iterations), encrypted local hash envelopes, and legacy hash migration. Five-failure cooldowns are implemented.
- Approved devices may sync ledger entries to the owner UID after server-side approval. Owners can revoke approved UIDs and the request is reset to rejected so it can be requested again; a device can self-revoke and remove its own request record. Profile writes and Google backup chunks remain owner-only. Approved-device cloud sync requires a live owner keyRecovery record; the owner should sync once before approving another device.
- Legacy root-level plaintext ledger migration is owner-only. It preserves existing sync entries/tombstones, adds missing encrypted entries, verifies newly written entries, then deletes and verifies removal of the old root-level plaintext data field. Approved devices cannot create or update the legacy root data field.
- Cloud sync/backup data use AES-GCM. A keyRecovery/dataKey record is Firebase-controlled key escrow, not end-to-end encryption. Firebase project administrators may access the escrowed key and data.

## 4. Backup and restore
- Android app-managed backups are stored under Documents/.TRAccounts/Backup.
- Browser backups use a user-selected folder where supported.
- Gmail-authenticated encrypted backups can be restored on a new device after live rules are published and key recovery is verified. Local-key backups require the original device key.
- Exported files outside the app-managed folder remain user-managed and are not removed by account deletion.

## 5. Account deletion
- In-app deletion re-authenticates with Google, removes Firestore user subcollections and Firebase Authentication account, clears local app data/keys, and attempts backup-folder cleanup.
- Verify all deletion paths, backup-folder permission behavior, Firebase Auth deletion, and cleanup warnings on real devices.

## 6. Production signing and OAuth certificate
- Configure all four GitHub Actions signing secrets: ANDROID_KEYSTORE_BASE64, ANDROID_KEYSTORE_PASSWORD, ANDROID_KEY_ALIAS, ANDROID_KEY_PASSWORD.
- Configure FIREBASE_OAUTH_SHA1S as a comma/space-separated list of the release signing SHA-1 fingerprints copied from Firebase/Google OAuth Console (Android OAuth client registration). Do not invent or reuse debug fingerprints for release.
- The Android build workflow separates debug and release signing. When the four keystore secrets exist, it builds and verifies a signed production APK/AAB on main. It prints the release certificate SHA-1 for Firebase setup; the production public release is blocked until the `FIREBASE_OAUTH_SHA1S` secret is populated with the matching Firebase Console OAuth SHA-1. A signed verification artifact is retained when that match is missing.
- The workflow compares the release signing SHA-1 against FIREBASE_OAUTH_SHA1S, a repository secret that must be populated from Firebase/Google OAuth Console. The google-services.json package is also checked. This cannot independently verify the live Console; the owner must confirm the SHA-1 is registered there.
- Keep debug APKs as prerelease/test artifacts only. Do not distribute them as production releases.

## 7. Testing and privacy
- Test Gmail sign-in, sync, conflict handling, backup/restore, device approval, and deletion with test accounts on at least two real Android devices.
- Verify Android target API 36, final merged permissions, package ID, release signature, Firebase OAuth SHA-1, APK/AAB build, and installation.
- Finalize and publish the Privacy Notice with a support contact. Review and submit the Play Console Data Safety declaration based on the production app and Firebase configuration.
- These live/device/Play Console tests have not yet been completed.
