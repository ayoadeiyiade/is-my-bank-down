// One-tap problem reports. Counts only: which bank, what kind of problem, which
// 5-minute window. No names, numbers or IP addresses are stored. To stop one
// person flooding the count we keep a salted daily hash of their IP for 30
// minutes per bank, and cap how many reports one hash can make in an hour.

import { createHash } from "node:crypto";
import { BANKS } from "./banks.js";
import { bankName } from "./normalize.js";

export const KINDS = {
  transfer: "Transfer failed",
  app: "App or login not working",
  ussd: "USSD not working",
  card: "Card or POS failed",
  atm: "ATM problem",
};
export const BUCKET_MIN = 5;
export const WINDOW_MIN = 60;
export const RECENT_MIN = 30;
export const PER_BANK_COOLDOWN_S = 30 * 60;
export const MAX_PER_HOUR = 20;
// a bank is "being reported" once this many separate people report it within RECENT_MIN
export const BANK_THRESHOLD = 3;
// the crowd points at the national system when this many different banks cross the threshold for transfers
export const SPREAD_THRESHOLD = 3;

export const bucketOf = t => Math.floor(t / (BUCKET_MIN * 60000));

export function validate(body) {
  const cc = String(body?.country || "").toUpperCase();
  if (!BANKS[cc]) throw new Error("unknown country");
  const compact = x => x.toLowerCase().replace(/[^a-z0-9]/g, "");
  const want = compact(bankName(String(body?.bank || "").slice(0, 60)));
  const name = BANKS[cc].find(n => compact(n) === want);
  if (!want || !name) throw new Error("unknown bank");
  const kind = String(body?.kind || "");
  if (!KINDS[kind]) throw new Error("unknown problem type");
  return { cc, bank: name, kind };
}

export function hashIp(ip, salt, now) {
  const day = new Date(now).toISOString().slice(0, 10);
  return createHash("sha256").update(`${salt}|${day}|${ip}`).digest("hex").slice(0, 24);
}

export async function addReport(store, { cc, bank, kind }, who, now) {
  const [first, count] = await store.pipeline([
    ["SET", `rl:${who}:${cc}:${bank}`, "1", "NX", "EX", String(PER_BANK_COOLDOWN_S)],
    ["INCR", `rg:${who}`],
    ["EXPIRE", `rg:${who}`, "3600"],
  ]);
  if (first !== "OK") return { ok: false, reason: "already" };
  if (Number(count) > MAX_PER_HOUR) return { ok: false, reason: "limit" };
  const key = `z:${cc}:${bucketOf(now)}`;
  await store.pipeline([
    ["ZINCRBY", key, "1", `${bank}|${kind}`],
    ["EXPIRE", key, String((WINDOW_MIN + BUCKET_MIN) * 60)],
  ]);
  return { ok: true };
}

export async function readReports(store, cc, now) {
  const b = bucketOf(now), n = WINDOW_MIN / BUCKET_MIN, recentN = RECENT_MIN / BUCKET_MIN;
  const res = await store.pipeline(Array.from({ length: n }, (_, i) => ["ZRANGE", `z:${cc}:${b - i}`, "0", "-1", "WITHSCORES"]));
  const banks = {};
  let total = 0;
  res.forEach((flat, i) => {
    for (let j = 0; j + 1 < (flat || []).length; j += 2) {
      const [bank, kind] = String(flat[j]).split("|");
      const c = Number(flat[j + 1]) || 0;
      const e = (banks[bank] ||= { bank, last_hour: 0, recent: 0, recent_transfer: 0, kinds: {} });
      e.last_hour += c;
      e.kinds[kind] = (e.kinds[kind] || 0) + c;
      if (i < recentN) { e.recent += c; if (kind === "transfer") e.recent_transfer += c; }
      total += c;
    }
  });
  const list = Object.values(banks).sort((a, b) => b.recent - a.recent || b.last_hour - a.last_hour);
  const spread = list.filter(e => e.recent_transfer >= BANK_THRESHOLD).map(e => e.bank);
  return {
    country: cc, window_min: WINDOW_MIN, recent_min: RECENT_MIN, threshold: BANK_THRESHOLD,
    total, banks: list,
    widespread_transfer_failures: spread.length >= SPREAD_THRESHOLD, spread_banks: spread,
  };
}
