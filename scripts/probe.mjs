// One-off: which African payment status pages expose usable JSON? Saves hits as fixtures.
import { writeFileSync, mkdirSync } from "node:fs";
mkdirSync("test/fixtures", { recursive: true });
const hosts = ["status.mono.co","status.flutterwave.com","status.paystack.com","status.okra.ng","status.moniepoint.com",
  "status.monnify.com","status.squadco.com","status.korapay.com","status.kora.com","status.interswitchgroup.com",
  "status.opayweb.com","status.kuda.com","status.kudabank.com","status.chippercash.com","status.hubtel.com",
  "status.paga.com","status.nomba.com","status.fincra.com","status.anchor.africa","status.bloc.ng","status.budpay.com",
  "status.cellulant.io","status.mpesa.com","status.pesapal.com","status.dpogroup.com","status.yellowcard.io","status.mpesa.africa",
  "status.ozow.com","status.yoco.com","status.peach-payments.com","status.stitch.money","status.lenco.co","status.mansa.app"];
const paths = ["/api/v2/summary.json", "/summary.json", "/v2/components.json", "/api/v2/incidents.json"];
for (const h of hosts) {
  for (const p of paths) {
    try {
      const r = await fetch("https://" + h + p, { headers: { "User-Agent": "is-my-bank-down/0.1" }, signal: AbortSignal.timeout(15000) });
      const t = await r.text();
      let ok = false; try { JSON.parse(t); ok = r.ok; } catch {}
      console.log(`${r.status} ${ok ? "JSON" : "----"} ${h}${p} ${t.length}b acao=${r.headers.get("access-control-allow-origin")}`);
      if (ok) writeFileSync(`test/fixtures/${h.replace(/^status\./, "").replace(/\W/g, "_")}${p.replace(/\W/g, "_")}`, t);
    } catch (e) { console.log(`ERR  ${h}${p} ${e.cause?.code || e.name}`); break; }
  }
}
