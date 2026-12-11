// Turn public status pages from African payment companies into one view:
// per country, is the shared transfer system having trouble, and is a given
// bank or app having trouble?
//
// Every signal keeps its source, because none of these companies is the bank
// itself (except Kuda for Kuda). Mono, for example, reports whether *Mono* can
// connect to a bank's app, which is a good early sign the bank's app is down
// but not proof that transfers fail.

export const STALE_DAYS = 7; // open incidents not updated for this long are shown as stale, not counted

export const COUNTRIES = {
  NG: { name: "Nigeria", currency: "NGN", rail: "NIBSS (the national transfer switch)" },
  GH: { name: "Ghana", currency: "GHS", rail: "GhIPSS (the national transfer switch)" },
  KE: { name: "Kenya", currency: "KES", rail: "Pesalink and M-Pesa" },
  ZA: { name: "South Africa", currency: "ZAR", rail: "the national payment system" },
};

const RANK = { operational: 0, maintenance: 1, degraded: 2, partial: 3, major: 4, unknown: -1 };
export const worst = (a, b) => (RANK[b] > RANK[a] ? b : a);

export function normStatus(s) {
  const t = String(s || "").toLowerCase().replace(/[\s_-]/g, "");
  if (t === "operational" || t === "up") return "operational";
  if (t.includes("maintenance")) return "maintenance";
  if (t.includes("degraded")) return "degraded";
  if (t.includes("partial")) return "partial";
  if (t.includes("major") || t === "down") return "major";
  return "unknown";
}

// ---- bank names ---------------------------------------------------------------

const ALIASES = [
  [/^(gtbank|gtb|gtco|guaranty trust)/, "GTBank"],
  [/^(uba|united bank for africa)/, "UBA"],
  [/^(alat|wema)/, "Wema Bank (ALAT)"],
  [/^stanbic ibtc/, "Stanbic IBTC"],
  [/^fcmb/, "FCMB"],
  [/^first bank/, "First Bank"],
  [/^kuda/, "Kuda"],
  [/^opay/, "OPay"],
  [/^moniepoint/, "Moniepoint"],
  [/^providus/, "Providus Bank"],
  [/^eco ?bank/, "Ecobank"],
  [/^access/, "Access Bank"],
  [/^zenith/, "Zenith Bank"],
  [/^fidelity/, "Fidelity Bank"],
  [/^sterling/, "Sterling Bank"],
  [/^union bank/, "Union Bank"],
  [/^polaris/, "Polaris Bank"],
  [/^keystone/, "Keystone Bank"],
  [/^heritage/, "Heritage Bank"],
  [/^unity/, "Unity Bank"],
  [/^jaiz/, "Jaiz Bank"],
  [/^globus/, "Globus Bank"],
  [/^standard chartered/, "Standard Chartered"],
  [/^(m-?pesa)/, "M-Pesa"],
  [/^(momo|mtn momo|mtn mobile money)/, "MTN MoMo"],
  [/^airtel ?tigo/, "AirtelTigo Money"],
  [/^kcb/, "KCB Bank"],
  [/^ncba/, "NCBA Bank"],
  [/^equity/, "Equity Bank"],
  [/^co-?operative/, "Co-operative Bank"],
  [/^absa/, "Absa Bank"],
  [/^stanbic bank/, "Stanbic Bank"],
  [/^paga/, "Paga"],
  [/^pocket/, "Pocket (PiggyVest)"],
  [/^piggyvest/, "PiggyVest"],
];

export function bankName(raw) {
  const s = String(raw).trim().toLowerCase();
  for (const [re, name] of ALIASES) if (re.test(s)) return name;
  return String(raw).trim().replace(/\s+/g, " ");
}

// ---- Atlassian Statuspage (Mono, Flutterwave, Kuda, Paga) ---------------------

function spGroups(summary) {
  const groups = {};
  for (const c of summary.components || []) if (c.group) groups[c.id] = c.name;
  return groups;
}

export function spComponents(summary) {
  const groups = spGroups(summary);
  return (summary.components || []).filter(c => !c.group).map(c => ({
    name: c.name, group: groups[c.group_id] || "", status: normStatus(c.status),
  }));
}

export function spIncidents(summary, source, now) {
  return (summary.incidents || []).filter(i => i.status !== "resolved" && i.status !== "postmortem").map(i => {
    const updated = new Date(i.updated_at || i.created_at);
    const last = (i.incident_updates || [])[0];
    return {
      source, title: i.name, status: i.status, impact: i.impact,
      started: i.started_at || i.created_at, updated: i.updated_at || i.created_at,
      stale: (now - updated) / 86400000 > STALE_DAYS,
      url: i.shortlink || null,
      note: last ? String(last.body || "").slice(0, 400) : "",
      components: (i.components || []).map(c => c.name),
    };
  });
}

// Which country does a Flutterwave incident concern? They tag titles "[NGN] ...".
export function currencyCountry(title) {
  const m = /\[([A-Z]{3})\]/.exec(title || "");
  if (!m) return null;
  return Object.keys(COUNTRIES).find(k => COUNTRIES[k].currency === m[1]) || null;
}

const TRANSFER_WORDS = /transfer|payout|nibss|nip\b|ghipss|pesalink|settlement|disburse|inward|outward|instant payment|eft/i;

// ---- Instatus (Paystack) --------------------------------------------------------

// Paystack nests: Transfers > NIGERIA > Bank Transfer ... Groups share names
// (NIGERIA under both Transactions and Transfers), so we walk ids, not names.
export function instatusTree(data) {
  const comps = data.components || data;
  const byId = Object.fromEntries(comps.map(c => [c.id, c]));
  const path = c => {
    const out = [c.name];
    let g = c.group;
    while (g) { out.unshift(g.name); g = byId[g.id]?.group; }
    return out;
  };
  return comps.map(c => ({ path: path(c), status: normStatus(c.status) }));
}

// ---- assemble -------------------------------------------------------------------

const MONO_COUNTRY_GROUPS = { "Data Connections - Nigeria": "NG", "Data Connections - Kenya": "KE", "Data Connections - Ghana": "GH" };
const MONO_NG_PRODUCT_GROUPS = {
  "Direct Debit connections": "direct debit through Mono",
  "Pay-with-bank connections": "pay with bank through Mono",
  "DirectPay Connections": "DirectPay through Mono",
};

function emptyCountry(code) {
  return { code, ...COUNTRIES[code], rails: [], banks: {}, incidents: [] };
}

function addBank(country, name, signal) {
  const key = bankName(name);
  const b = (country.banks[key] ||= { name: key, status: "operational", signals: [] });
  // GTBank's personal and corporate logins (and similar) merge into one bank: keep one line per check, worst status wins
  const same = b.signals.find(s => s.source === signal.source && s.what === signal.what);
  if (same) same.status = worst(same.status, signal.status);
  else b.signals.push(signal);
  b.status = worst(b.status, signal.status);
}

export const SOURCES = {
  mono: { name: "Mono", url: "https://status.mono.co", feed: "https://status.mono.co/api/v2/summary.json", kind: "statuspage" },
  paystack: { name: "Paystack", url: "https://status.paystack.com", feed: "https://status.paystack.com/v2/components.json", kind: "instatus" },
  flutterwave: { name: "Flutterwave", url: "https://status.flutterwave.com", feed: "https://status.flutterwave.com/api/v2/summary.json", kind: "statuspage" },
  kuda: { name: "Kuda", url: "https://status.kuda.com", feed: "https://status.kuda.com/api/v2/summary.json", kind: "statuspage" },
  paga: { name: "Paga", url: "https://status.paga.com", feed: "https://status.paga.com/api/v2/summary.json", kind: "statuspage" },
};

export function aggregate(raw, now = new Date()) {
  const countries = Object.fromEntries(Object.keys(COUNTRIES).map(k => [k, emptyCountry(k)]));
  const sources = [];

  for (const [id, meta] of Object.entries(SOURCES)) {
    const data = raw[id];
    sources.push({ id, name: meta.name, url: meta.url, ok: !!data && !data.error, error: data?.error || null });
    if (!data || data.error) continue;

    if (id === "mono") {
      for (const c of spComponents(data)) {
        const cc = MONO_COUNTRY_GROUPS[c.group];
        if (cc) addBank(countries[cc], c.name, { source: "Mono", what: "app and online banking login, as seen by Mono", status: c.status });
        else if (MONO_NG_PRODUCT_GROUPS[c.group]) addBank(countries.NG, c.name, { source: "Mono", what: MONO_NG_PRODUCT_GROUPS[c.group], status: c.status });
      }
      for (const inc of spIncidents(data, "Mono", now)) {
        // Mono incidents name a bank; file them under the country whose bank list has it
        const cc = ["NG", "GH", "KE"].find(k => inc.components.some(n => countries[k].banks[bankName(n)])) || "NG";
        inc.banks = inc.components.map(bankName).filter(n => countries[cc].banks[n]);
        countries[cc].incidents.push(inc);
      }
    }

    if (id === "flutterwave") {
      for (const inc of spIncidents(data, "Flutterwave", now)) {
        const cc = currencyCountry(inc.title);
        if (!cc) continue;
        inc.banks = [];
        countries[cc].incidents.push(inc);
        if (!inc.stale && TRANSFER_WORDS.test(inc.title + " " + inc.note)) {
          countries[cc].rails.push({ source: "Flutterwave", what: inc.title.replace(/^\[[A-Z]{3}\]\s*/, ""), status: inc.impact === "critical" || inc.impact === "major" ? "major" : "degraded" });
        }
      }
    }

    if (id === "paystack") {
      for (const c of instatusTree(data)) {
        const [top, country, product] = c.path;
        const cc = Object.keys(COUNTRIES).find(k => COUNTRIES[k].name.toUpperCase() === String(country || "").toUpperCase());
        if (!cc || !product) continue;
        if (top === "Transfers" || /^(bank transfer|pesalink|m-pesa|eft payments|mobile money|ussd)$/i.test(product)) {
          countries[cc].rails.push({ source: "Paystack", what: `${top === "Transfers" ? "transfers" : "payments"}: ${product}`, status: c.status });
        }
      }
    }

    if (id === "kuda") {
      for (const c of spComponents(data)) {
        if (/transfer|balance|login|mobile app|card transactions/i.test(c.group + " " + c.name)) {
          addBank(countries.NG, "Kuda", { source: "Kuda", what: `${c.group ? c.group + ": " : ""}${c.name}`, status: c.status, official: true });
        }
        if (/^transfers$/i.test(c.group) && /other banks|inter.?bank|outward|to bank/i.test(c.name)) {
          countries.NG.rails.push({ source: "Kuda", what: c.name, status: c.status });
        }
      }
      for (const inc of spIncidents(data, "Kuda", now)) { inc.banks = ["Kuda"]; countries.NG.incidents.push(inc); }
    }

    if (id === "paga") {
      for (const c of spComponents(data)) {
        if (/money transfer to bank/i.test(c.name)) countries.NG.rails.push({ source: "Paga", what: c.name, status: c.status });
      }
      for (const inc of spIncidents(data, "Paga", now)) { inc.banks = ["Paga"]; countries.NG.incidents.push(inc); }
    }
  }

  for (const c of Object.values(countries)) {
    // a fresh incident naming a bank counts against that bank even if the component looks fine
    for (const inc of c.incidents) {
      if (inc.stale) continue;
      for (const n of inc.banks || []) {
        const b = c.banks[n];
        if (b) b.status = worst(b.status, inc.impact === "critical" || inc.impact === "major" ? "major" : "degraded");
      }
    }
    const trouble = c.rails.filter(r => RANK[r.status] >= RANK.degraded);
    const reporters = [...new Set(trouble.map(r => r.source))];
    c.rail_status = reporters.length >= 2 ? "major" : reporters.length === 1 ? "degraded" : c.rails.length ? "operational" : "unknown";
    c.rail_reporters = reporters;
    c.banks = Object.values(c.banks).sort((a, b) => a.name.localeCompare(b.name));
    c.incidents.sort((a, b) => (a.stale - b.stale) || (new Date(b.updated) - new Date(a.updated)));
  }

  return { generated: now.toISOString(), stale_days: STALE_DAYS, sources, countries };
}
