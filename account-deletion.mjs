/**
 * Delete and read-back verify direct Firestore subcollections before deleting the owner document.
 * Firestore write batches are limited to 500 operations; use 400 to leave room for future additions.
 */
export async function deleteFirestoreSubcollections({ db, uid, names, collection, getDocs, writeBatch, batchSize = 400 }) {
  if (!db || !uid || !Array.isArray(names) || typeof collection !== "function" || typeof getDocs !== "function" || typeof writeBatch !== "function") {
    throw new TypeError("Firestore deletion dependencies and owner UID are required.");
  }
  if (!Number.isInteger(batchSize) || batchSize < 1 || batchSize > 400) {
    throw new RangeError("Deletion batch size must be between 1 and 400.");
  }

  let complete = true;
  const warnings = [];
  for (const name of names) {
    try {
      const ref = collection(db, "trAccountsUsers", uid, name);
      const initial = await getDocs(ref);
      const docs = Array.from(initial.docs || []);
      for (let offset = 0; offset < docs.length; offset += batchSize) {
        const batch = writeBatch(db);
        docs.slice(offset, offset + batchSize).forEach(doc => batch.delete(doc.ref));
        await batch.commit();
      }

      // read-after-write verification is required before the parent owner document is removed.
      const remaining = await getDocs(ref);
      const count = Number.isFinite(remaining.size) ? remaining.size : Array.from(remaining.docs || []).length;
      if (count !== 0) {
        complete = false;
        warnings.push(`Firestore subcollection ${name} still has ${count} document(s) after deletion verification.`);
      }
    } catch (error) {
      complete = false;
      warnings.push(`Firestore subcollection ${name} could not be fully deleted or verified: ${error?.message || error}`);
    }
  }
  return { complete, warnings };
}
