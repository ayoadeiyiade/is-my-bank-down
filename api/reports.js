// GET /api/reports?c=NG  -> problem reports in the last hour, per bank
import { storeFromEnv } from "../lib/store.js";
import { readReports } from "../lib/reports.js";
import { BANKS } from "../lib/banks.js";

export default async function handler(req, res) {
  const cc = String((req.query && req.query.c) || new URL(req.url, "http://x").searchParams.get("c") || "NG").toUpperCase();
  if (!BANKS[cc]) return res.status(400).json({ error: "unknown country" });
  const store = storeFromEnv();
  if (!store) { res.setHeader("Cache-Control", "public, s-maxage=300"); return res.status(200).json({ enabled: false, banks: BANKS[cc] }); }
  try {
    const data = await readReports(store, cc, Date.now());
    res.setHeader("Cache-Control", "public, s-maxage=20, stale-while-revalidate=40");
    return res.status(200).json({ enabled: true, ...data, banks_allowed: BANKS[cc] });
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    return res.status(200).json({ enabled: true, error: "Could not read reports", banks: [], banks_allowed: BANKS[cc] });
  }
}
