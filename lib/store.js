// Minimal Upstash Redis REST client (the database Vercel's Storage tab sets up).
// Vercel's integration sets KV_REST_API_URL/TOKEN or UPSTASH_REDIS_REST_URL/TOKEN.
export function storeFromEnv(env = process.env) {
  const url = env.KV_REST_API_URL || env.UPSTASH_REDIS_REST_URL;
  const token = env.KV_REST_API_TOKEN || env.UPSTASH_REDIS_REST_TOKEN;
  if (!url || !token) return null;
  return {
    async pipeline(cmds) {
      const r = await fetch(url.replace(/\/$/, "") + "/pipeline", {
        method: "POST",
        headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json" },
        body: JSON.stringify(cmds),
        signal: AbortSignal.timeout(5000),
      });
      if (!r.ok) throw new Error(`store HTTP ${r.status}`);
      const out = await r.json();
      return out.map(o => { if (o.error) throw new Error(o.error); return o.result; });
    },
  };
}
