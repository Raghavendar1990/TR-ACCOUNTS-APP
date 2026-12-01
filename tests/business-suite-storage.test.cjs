const assert = require("node:assert/strict");
const fs = require("node:fs");
const vm = require("node:vm");

const source = fs.readFileSync("business-suite.js", "utf8");
const KEY = "tr_accounts_business_suite_v1";
const BACKUP = "tr_accounts_business_suite_backup_v1";
const FORMAT = "TR-BUSINESS-ENC-1";

function createHarness(initial, failEncrypt = false) {
  const values = new Map(Object.entries(initial || {}));
  const localStorage = {
    getItem(key) { return values.has(key) ? values.get(key) : null; },
    setItem(key, value) { values.set(key, String(value)); },
    removeItem(key) { values.delete(key); },
    key(index) { return [...values.keys()][index] || null; },
    get length() { return values.size; }
  };
  const events = [];
  const window = {
    addEventListener() {},
    dispatchEvent(event) { events.push(event); },
    TRStorage: {
      async encryptObject(value) {
        if (failEncrypt) throw new Error("mock encryption failure");
        return { format: "MOCK-ENC", payload: Buffer.from(JSON.stringify(value)).toString("base64") };
      },
      async decryptObject(envelope) {
        assert.equal(envelope?.format, "MOCK-ENC");
        return JSON.parse(Buffer.from(envelope.payload, "base64").toString("utf8"));
      }
    }
  };
  const document = {
    addEventListener() {},
    getElementById() { return null; },
    querySelector() { return null; },
    querySelectorAll() { return []; }
  };
  const context = { window, document, localStorage, console, CustomEvent: class { constructor(type, init) { this.type = type; this.detail = init?.detail; } }, setTimeout, clearTimeout };
  vm.runInNewContext(source, context, { filename: "business-suite.js" });
  return { values, window, events };
}

function businessData() {
  return {
    customers: [{ id: 1, name: "Private Customer" }],
    suppliers: [{ id: 2, name: "Private Supplier" }],
    inventory: [{ id: 3, name: "Private Item", qty: 5 }],
    sales: [{ id: 4, invoice: "INV-1", customer: "Private Customer", total: 250 }],
    purchases: [], expenses: [], payments: [], employees: [], payroll: [],
    cashAccounts: [{ name: "Cash", opening: 10 }],
    cashTransactions: [],
    settings: { businessName: "Private Shop", address: "Private Address", phone: "", gstin: "", currency: "INR" },
    settingsByBusiness: { "Private Shop": { businessName: "Private Shop", logoData: "private-logo" } },
    cashAccountsByBusiness: { "Private Shop": [{ name: "Cash", opening: 10 }] }
  };
}
function mockEnvelope(data) {
  return { format: "TR-BUSINESS-ENC-1", envelope: { format: "MOCK-ENC", payload: Buffer.from(JSON.stringify(data)).toString("base64") } };
}
function decodeStored(raw) {
  const record = JSON.parse(raw);
  assert.equal(record.format, FORMAT);
  assert.equal(record.envelope.format, "MOCK-ENC");
  return JSON.parse(Buffer.from(record.envelope.payload, "base64").toString("utf8"));
}

(async () => {
  // Legacy plaintext must be encrypted and replaced in both primary and backup keys.
  const legacy = businessData();
  const migrated = createHarness({ [KEY]: JSON.stringify(legacy), [BACKUP]: JSON.stringify(legacy) });
  assert.equal(await migrated.window.TRBusinessReady, true);
  assert.deepEqual(JSON.parse(JSON.stringify(decodeStored(migrated.values.get(KEY)))), legacy);
  assert.deepEqual(JSON.parse(JSON.stringify(decodeStored(migrated.values.get(BACKUP)))), legacy);
  assert.ok(!migrated.values.get(KEY).includes("Private Customer"), "primary store must not contain plaintext records");
  assert.ok(!migrated.values.get(BACKUP).includes("Private Customer"), "backup store must not contain plaintext records");

  // If primary is damaged, a valid encrypted backup is recovered and rewrites both stores.
  const recovery = createHarness({ [KEY]: "{damaged", [BACKUP]: JSON.stringify(mockEnvelope(legacy)) });
  assert.equal(await recovery.window.TRBusinessReady, true);
  assert.deepEqual(JSON.parse(JSON.stringify(decodeStored(recovery.values.get(KEY)))), legacy);
  assert.deepEqual(JSON.parse(JSON.stringify(decodeStored(recovery.values.get(BACKUP)))), legacy);

  // If encryption fails during legacy migration, keep the plaintext source intact rather than overwrite it.
  const blocked = createHarness({ [KEY]: JSON.stringify(legacy), [BACKUP]: JSON.stringify(legacy) }, true);
  assert.equal(await blocked.window.TRBusinessReady, false);
  assert.equal(blocked.values.get(KEY), JSON.stringify(legacy));
  assert.equal(blocked.values.get(BACKUP), JSON.stringify(legacy));

  console.log("Business Suite encrypted-storage migration tests passed.");
})().catch(error => { console.error(error); process.exitCode = 1; });
