const assert = require("node:assert/strict");

(async () => {
  const { deleteFirestoreSubcollections } = await import("../account-deletion.mjs");

  function fakeFirestore({ count = 0, failCommit = false, residual = 0 } = {}) {
    const records = new Map();
    for (let i = 0; i < count; i++) records.set(`doc-${i}`, { id: `doc-${i}`, ref: { id: `doc-${i}` } });
    const collection = (_db, root, uid, name) => ({ root, uid, name });
    const getDocs = async ref => {
      const docs = Array.from(records.values());
      return { docs, size: docs.length };
    };
    const batchSizes = [];
    const writeBatch = () => {
      const deletions = [];
      return {
        delete: ref => deletions.push(ref),
        commit: async () => {
          if (failCommit) throw new Error("simulated batch failure");
          batchSizes.push(deletions.length);
          deletions.forEach(ref => records.delete(ref.id));
          if (residual > 0) {
            for (let i = 0; i < residual; i++) records.set(`left-${i}`, { id: `left-${i}`, ref: { id: `left-${i}` } });
          }
        }
      };
    };
    return { db: {}, collection, getDocs, writeBatch, batchSizes, records };
  }

  const large = fakeFirestore({ count: 405 });
  const ok = await deleteFirestoreSubcollections({ ...large, uid: "owner-uid", names: ["syncEntries"] });
  assert.equal(ok.complete, true, "all records should delete and verify empty");
  assert.deepEqual(ok.warnings, []);
  assert.deepEqual(large.batchSizes, [400, 5], "large collection should use safe batch chunks");
  assert.equal(large.records.size, 0);

  const failed = fakeFirestore({ count: 3, failCommit: true });
  const no = await deleteFirestoreSubcollections({ ...failed, uid: "owner-uid", names: ["syncEntries"] });
  assert.equal(no.complete, false, "failed batch must block parent-document deletion");
  assert.match(no.warnings[0], /simulated batch failure/);
  assert.equal(failed.records.size, 3, "failed commit should preserve records for retry");

  const residual = fakeFirestore({ count: 2, residual: 1 });
  const verify = await deleteFirestoreSubcollections({ ...residual, uid: "owner-uid", names: ["syncEntries"] });
  assert.equal(verify.complete, false, "read-back residual documents must block parent deletion");
  assert.match(verify.warnings[0], /still has 1 document/);
  console.log("Account-deletion subcollection cleanup tests passed (chunking, failed commit, read-back residual).");
})().catch(error => { console.error(error); process.exitCode = 1; });
