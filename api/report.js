// POST /api/report  {country, bank, kind}  -> count one problem report
import { storeFromEnv } from "../lib/store.js";
import { validate, addReport, hashIp } from "../lib/reports.js";

export default async function handler(req, res) {
  res.setHeader("Cache-Control", "no-store");
  if (req.method !== "POST") return res.status(405).json({ error: "POST only" });
  const store = storeFromEnv();
  if (!store) return res.status(503).json({ error: "Reports are not switched on yet" });
  let input;
  try {
    const body = typeof req.body === "string" ? JSON.parse(req.body || "{}") : (req.body || {});
    input = validate(body);
  } catch (e) {
    return res.status(400).json({ error: e.message });
  }
  const ip = String(req.headers["x-forwarded-for"] || req.socket?.remoteAddress || "").split(",")[0].trim();
  const who = hashIp(ip || "unknown", process.env.REPORT_SALT || "is-my-bank-down", Date.now());
  try {
    const r = await addReport(store, input, who, Date.now());
    if (!r.ok) return res.status(r.reason === "already" ? 409 : 429).json({ error: r.reason === "already" ? "You've already reported this bank in the last 30 minutes." : "Too many reports from you this hour." });
    return res.status(200).json({ ok: true });
  } catch (e) {
    return res.status(502).json({ error: "Could not save the report" });
  }
}
