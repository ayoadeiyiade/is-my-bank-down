// GET /api/status: fetch every source in parallel, normalise, cache at the edge for a minute.
import { SOURCES, aggregate } from "../lib/normalize.js";

const TIMEOUT_MS = 6000;

async function fetchJson(url) {
  const r = await fetch(url, { headers: { "User-Agent": "is-my-bank-down (+https://github.com/ayoadeiyiade/is-my-bank-down)" }, signal: AbortSignal.timeout(TIMEOUT_MS) });
  if (!r.ok) throw new Error(`HTTP ${r.status}`);
  return r.json();
}

export async function collect() {
  const ids = Object.keys(SOURCES);
  const results = await Promise.allSettled(ids.map(id => fetchJson(SOURCES[id].feed)));
  const raw = {};
  ids.forEach((id, i) => { raw[id] = results[i].status === "fulfilled" ? results[i].value : { error: String(results[i].reason?.message || results[i].reason) }; });
  return aggregate(raw, new Date());
}

export default async function handler(req, res) {
  try {
    const body = await collect();
    res.setHeader("Cache-Control", "public, s-maxage=60, stale-while-revalidate=240");
    res.status(200).json(body);
  } catch (e) {
    res.setHeader("Cache-Control", "no-store");
    res.status(502).json({ error: "Could not build status", detail: String(e?.message || e) });
  }
}
