import { test } from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const fx = f => JSON.parse(readFileSync(new URL(`./fixtures/${f}`, import.meta.url)));
const FEEDS = {
  "status.mono.co": fx("mono_co_api_v2_summary_json"),
  "status.paystack.com": fx("paystack_com_v2_components_json"),
  "status.flutterwave.com": fx("flutterwave_com_api_v2_summary_json"),
  "status.kuda.com": fx("kuda_com_api_v2_summary_json"),
};

test("handler serves the aggregate, caches at the edge, and survives a dead source", async () => {
  const real = globalThis.fetch;
  globalThis.fetch = async url => {
    const body = FEEDS[new URL(url).host];
    if (!body) return { ok: false, status: 503, json: async () => ({}) }; // Paga is down
    return { ok: true, status: 200, json: async () => body };
  };
  try {
    const { default: handler } = await import("../api/status.js");
    const headers = {}; let code, out;
    const res = { setHeader: (k, v) => { headers[k] = v; }, status: c => { code = c; return res; }, json: o => { out = o; } };
    await handler({}, res);
    assert.equal(code, 200);
    assert.match(headers["Cache-Control"], /s-maxage=60/);
    assert.equal(out.sources.find(s => s.id === "paga").ok, false);
    assert.match(out.sources.find(s => s.id === "paga").error, /503/);
    assert.ok(out.countries.NG.banks.length > 30);
  } finally {
    globalThis.fetch = real;
  }
});
