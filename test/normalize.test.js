import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import * as N from "../lib/normalize.js";

const fx = f => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const NOW = new Date("2026-12-11T03:45:00Z");
const RAW = {
  mono: fx("mono_co_api_v2_summary_json"),
  paystack: fx("paystack_com_v2_components_json"),
  flutterwave: fx("flutterwave_com_api_v2_summary_json"),
  kuda: fx("kuda_com_api_v2_summary_json"),
  paga: fx("paga_com_api_v2_summary_json"),
};

test("status words map to one scale", () => {
  assert.equal(N.normStatus("operational"), "operational");
  assert.equal(N.normStatus("OPERATIONAL"), "operational");
  assert.equal(N.normStatus("degraded_performance"), "degraded");
  assert.equal(N.normStatus("PARTIALOUTAGE"), "partial");
  assert.equal(N.normStatus("major_outage"), "major");
  assert.equal(N.normStatus("UNDERMAINTENANCE"), "maintenance");
  assert.equal(N.worst("degraded", "major"), "major");
  assert.equal(N.worst("major", "operational"), "major");
});

test("bank names from different sources merge", () => {
  assert.equal(N.bankName("GTB Corporate"), "GTBank");
  assert.equal(N.bankName("GTBank"), "GTBank");
  assert.equal(N.bankName("United Bank for Africa"), "UBA");
  assert.equal(N.bankName("ALAT by WEMA"), "Wema Bank (ALAT)");
  assert.equal(N.bankName("Wema Bank"), "Wema Bank (ALAT)");
  assert.equal(N.bankName("Stanbic IBTC Bank"), "Stanbic IBTC");
  assert.equal(N.bankName("Momo"), "MTN MoMo");
  assert.equal(N.bankName("Some New Bank"), "Some New Bank");
});

test("Flutterwave currency tags pick the country", () => {
  assert.equal(N.currencyCountry("[GHS] Service Alert: Processing Delays on Payouts (GhIPSS)"), "GH");
  assert.equal(N.currencyCountry("[NGN] Delays"), "NG");
  assert.equal(N.currencyCountry("[XAF] Orange Cameroon"), null);
  assert.equal(N.currencyCountry("Multi-Currency Onboarding Unavailable"), null);
});

test("Paystack groups resolve by id, so Nigeria transfers and Nigeria transactions stay apart", () => {
  const paths = N.instatusTree(RAW.paystack).map(c => c.path.join(" > "));
  assert.ok(paths.includes("Transfers > NIGERIA > Bank"));
  assert.ok(paths.includes("Transactions > NIGERIA > Bank Transfer"));
});

test("aggregate on real feeds", () => {
  const a = N.aggregate(RAW, NOW);
  assert.equal(a.sources.filter(s => s.ok).length, 5);
  const ng = a.countries.NG;
  assert.ok(ng.banks.length >= 30);
  const names = ng.banks.map(b => b.name);
  assert.equal(new Set(names).size, names.length, "no duplicate banks");
  for (const b of ng.banks) {
    const keys = b.signals.map(x => x.source + "|" + x.what);
    assert.equal(new Set(keys).size, keys.length, `duplicate checks for ${b.name}`);
  }
  assert.equal(ng.banks.find(b => b.name === "Wema Bank (ALAT)").status, "major");
  assert.equal(ng.banks.find(b => b.name === "Zenith Bank").status, "operational");
  const kuda = ng.banks.find(b => b.name === "Kuda");
  assert.ok(kuda.signals.some(s => s.official));
  assert.ok(ng.rails.some(r => r.source === "Paystack") && ng.rails.some(r => r.source === "Paga"));
  assert.ok(!ng.rails.some(r => /pay with bank|direct debit/i.test(r.what)));
  assert.equal(ng.rail_status, "operational");
  assert.ok(a.countries.KE.banks.some(b => b.name === "M-Pesa"));
  assert.ok(a.countries.GH.banks.some(b => b.name === "MTN MoMo"));
});

test("old open incidents are stale and don't count against a bank", () => {
  const a = N.aggregate(RAW, NOW);
  const gt = a.countries.NG.incidents.find(i => /GTBank Mobile/.test(i.title));
  assert.equal(gt.stale, true);
  assert.equal(a.countries.NG.banks.find(b => b.name === "GTBank").status, "operational");
  const alat = a.countries.NG.incidents.find(i => /Alat/.test(i.title));
  assert.equal(alat.stale, false);
  // fresh incidents sort first
  const firstStale = a.countries.NG.incidents.findIndex(i => i.stale);
  assert.ok(a.countries.NG.incidents.slice(firstStale).every(i => i.stale));
});

test("a fresh incident marks its bank even when the component says operational", () => {
  const mono = structuredClone(RAW.mono);
  mono.incidents.push({ name: "Zenith Bank Downtime", status: "investigating", impact: "major",
    created_at: "2026-12-11T02:00:00Z", updated_at: "2026-12-11T03:00:00Z", components: [{ name: "Zenith Bank" }] });
  const a = N.aggregate({ ...RAW, mono }, NOW);
  assert.equal(a.countries.NG.banks.find(b => b.name === "Zenith Bank").status, "major");
});

test("two companies reporting transfer trouble means a wider problem; one means maybe", () => {
  const paga = structuredClone(RAW.paga);
  paga.components.find(c => /Money Transfer To Bank/.test(c.name)).status = "major_outage";
  let a = N.aggregate({ ...RAW, paga }, NOW);
  assert.equal(a.countries.NG.rail_status, "degraded");
  const fw = structuredClone(RAW.flutterwave);
  fw.incidents.push({ name: "[NGN] Delays on transfers (NIBSS)", status: "investigating", impact: "major",
    created_at: "2026-12-11T03:00:00Z", updated_at: "2026-12-11T03:30:00Z", components: [] });
  a = N.aggregate({ ...RAW, paga, flutterwave: fw }, NOW);
  assert.equal(a.countries.NG.rail_status, "major");
  assert.deepEqual(a.countries.NG.rail_reporters.sort(), ["Flutterwave", "Paga"]);
});

test("a source that fails is reported, the rest still work", () => {
  const a = N.aggregate({ ...RAW, mono: { error: "HTTP 503" } }, NOW);
  assert.equal(a.sources.find(s => s.id === "mono").ok, false);
  assert.equal(a.countries.NG.banks.find(b => b.name === "Kuda").status, "operational");
  assert.ok(a.countries.NG.rails.length > 0);
});
