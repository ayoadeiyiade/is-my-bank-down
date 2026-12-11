import { test } from "node:test";
import assert from "node:assert/strict";
import * as R from "../lib/reports.js";

// in-memory stand-in for the few Redis commands we use
function fakeStore() {
  const kv = new Map(), z = new Map();
  return {
    kv, z,
    async pipeline(cmds) {
      return cmds.map(([op, key, ...a]) => {
        if (op === "SET") { if (a.includes("NX") && kv.has(key)) return null; kv.set(key, a[0]); return "OK"; }
        if (op === "INCR") { const v = Number(kv.get(key) || 0) + 1; kv.set(key, String(v)); return v; }
        if (op === "EXPIRE") return 1;
        if (op === "ZINCRBY") { const m = z.get(key) || new Map(); m.set(a[1], (m.get(a[1]) || 0) + Number(a[0])); z.set(key, m); return m.get(a[1]); }
        if (op === "ZRANGE") { const m = z.get(key); return m ? [...m].flatMap(([k, v]) => [k, String(v)]) : []; }
        throw new Error("unexpected " + op);
      });
    },
  };
}
const T0 = Date.parse("2026-12-11T10:00:00Z");

test("validation accepts real banks under any of their names, rejects the rest", () => {
  assert.deepEqual(R.validate({ country: "ng", bank: "GTB Corporate", kind: "transfer" }), { cc: "NG", bank: "GTBank", kind: "transfer" });
  assert.equal(R.validate({ country: "NG", bank: "palmpay", kind: "app" }).bank, "PalmPay");
  assert.equal(R.validate({ country: "KE", bank: "mpesa", kind: "transfer" }).bank, "M-Pesa");
  assert.throws(() => R.validate({ country: "NG", bank: "My Uncle's Bank", kind: "transfer" }), /unknown bank/);
  assert.throws(() => R.validate({ country: "XX", bank: "GTBank", kind: "transfer" }), /country/);
  assert.throws(() => R.validate({ country: "NG", bank: "GTBank", kind: "rant" }), /problem type/);
});

test("ip hash is stable within a day, changes the next day, and isn't the ip", () => {
  const a = R.hashIp("1.2.3.4", "s", T0), b = R.hashIp("1.2.3.4", "s", T0 + 3600e3), c = R.hashIp("1.2.3.4", "s", T0 + 86400e3);
  assert.equal(a, b); assert.notEqual(a, c); assert.ok(!a.includes("1.2.3.4"));
});

test("one person counts once per bank per 30 minutes", async () => {
  const s = fakeStore();
  const r1 = await R.addReport(s, { cc: "NG", bank: "GTBank", kind: "transfer" }, "u1", T0);
  const r2 = await R.addReport(s, { cc: "NG", bank: "GTBank", kind: "app" }, "u1", T0 + 60e3);
  const r3 = await R.addReport(s, { cc: "NG", bank: "Zenith Bank", kind: "app" }, "u1", T0 + 60e3);
  assert.deepEqual([r1.ok, r2.ok, r2.reason, r3.ok], [true, false, "already", true]);
});

test("hourly cap per person", async () => {
  const s = fakeStore();
  const banks = (await import("../lib/banks.js")).BANKS.NG;
  let last;
  for (let i = 0; i <= R.MAX_PER_HOUR; i++) last = await R.addReport(s, { cc: "NG", bank: banks[i], kind: "app" }, "spammer", T0);
  assert.equal(last.ok, false); assert.equal(last.reason, "limit");
});

test("reading counts the last hour, splits out the last 30 minutes, and ignores older windows", async () => {
  const s = fakeStore();
  const add = (who, bank, kind, minsAgo) => R.addReport(s, { cc: "NG", bank, kind }, who, T0 - minsAgo * 60e3);
  await add("a", "GTBank", "transfer", 2);
  await add("b", "GTBank", "transfer", 10);
  await add("c", "GTBank", "app", 45);
  await add("d", "GTBank", "transfer", 90); // outside the hour
  await add("e", "OPay", "ussd", 5);
  const r = await R.readReports(s, "NG", T0);
  const gt = r.banks.find(b => b.bank === "GTBank");
  assert.equal(gt.last_hour, 3);
  assert.equal(gt.recent, 2);
  assert.equal(gt.recent_transfer, 2);
  assert.deepEqual(gt.kinds, { transfer: 2, app: 1 });
  assert.equal(r.total, 4);
  assert.equal(r.banks[0].bank, "GTBank");
  assert.equal(r.widespread_transfer_failures, false);
});

test("failed transfers reported at several banks at once point to the national system", async () => {
  const s = fakeStore();
  let n = 0;
  for (const bank of ["GTBank", "Access Bank", "Zenith Bank"]) for (let i = 0; i < R.BANK_THRESHOLD; i++) await R.addReport(s, { cc: "NG", bank, kind: "transfer" }, "p" + n++, T0 - 3 * 60e3);
  const r = await R.readReports(s, "NG", T0);
  assert.equal(r.widespread_transfer_failures, true);
  assert.equal(r.spread_banks.length, 3);
  // other countries are separate
  assert.equal((await R.readReports(s, "GH", T0)).total, 0);
});
