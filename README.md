# Is my bank down?

[![test](https://github.com/ayoadeiyiade/is-my-bank-down/actions/workflows/test.yml/badge.svg)](https://github.com/ayoadeiyiade/is-my-bank-down/actions/workflows/test.yml)
![License](https://img.shields.io/badge/license-MIT-green)

Transfer failed? Is it your bank, your app, or the whole country's transfer
system? This site answers that in seconds for Nigeria, Ghana, Kenya and South
Africa, and in Nigeria it tells you when a failed transaction should have been
reversed and writes the complaint for you.

## Where the status comes from

The answer already exists, scattered across status pages built for
developers. Every minute or so, `api/status.js` reads:

| Source | Feed | What it tells us |
|---|---|---|
| Mono | Statuspage | whether Mono can log in to each bank's app and online banking: 37 Nigerian banks and apps, 7 in Kenya (M-Pesa, KCB, Equity...), 7 in Ghana (MTN MoMo...) |
| Paystack | Instatus | transfers and bank payments per country (Nigeria, Ghana, Kenya, South Africa) |
| Flutterwave | Statuspage | incidents tagged by currency, e.g. "[GHS] Processing Delays on Payouts (GhIPSS)" |
| Kuda | Statuspage | Kuda's own app, login and transfer status |
| Paga | Statuspage | transfers to banks |

`lib/normalize.js` merges them into one view per country:

The **transfer system** for a country is "disrupted" when two or more
companies report transfer trouble at once (very likely NIBSS, GhIPSS and so
on, not your bank), and "one company reports problems" when only one does.

Each **bank or app** gets the worst status across its signals, with every
signal labelled by source. A Mono-only problem is described as a login or app
problem, because Mono measures its own connection to the bank, not transfers.

**Stale incidents.** Several status pages leave incidents open for months
(one Mono incident was 900+ days old). Incidents not updated in 7 days are
shown separately and don't count.

Bank names are merged across sources ("GTB Corporate", "GTBank" and "GTCO"
are one bank).

## One-tap reports from people

Anyone can tap to report that a bank's transfers, app, USSD, card or ATM
isn't working. `api/report.js` counts it and `api/reports.js` returns the last
hour per country, cached for 20 seconds at the edge.

Counts live in Redis sorted sets, one per country per 5-minute window, so
reading the last hour is a single pipelined request and old windows expire on
their own. Only real banks and apps from a fixed list (`lib/banks.js`) are
accepted, so the counter can't be filled with invented names.

No name, number or IP address is stored. To stop one person flooding the
count, a salted SHA-256 of the IP and the date is kept for 30 minutes per
bank, and capped at 20 reports an hour. The salt changes the hash every day.

When people at three or more different banks report failed transfers within
30 minutes, the country verdict says it points to the national system.

Banks that no company publishes a status for (PalmPay, Capitec, GCB and
others) still appear, with people's reports as their only signal.

Storage is Upstash Redis on its free tier, connected from the Vercel
project's Storage tab, which sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`
(or the `UPSTASH_REDIS_REST_*` pair). Set `REPORT_SALT` to any random string.
Without storage the site still works; the report buttons are hidden.

## Failed transaction helper (Nigeria)

Picks the Central Bank of Nigeria timeline for the type of transaction (24
hours for failed instant transfers; instantly or within 24 hours at your own
bank's ATM; 48 hours at another bank's ATM; 72 hours for POS and online card
payments), shows whether it has passed, and drafts two letters: the complaint
to the bank, and the escalation to the CBN Consumer Protection Department
(cpd@cbn.gov.ng) for when the bank doesn't acknowledge within 3 days or
resolve within 2 weeks. It all runs in the browser; nothing typed is sent
anywhere.

## Running it

No dependencies. Node 20+.

```
node --test          # tests against saved copies of the real feeds and an in-memory Redis
npx vercel dev       # site and API locally
```

```
api/status.js        Vercel function: fetch sources, aggregate, cache 60 s at the edge
api/report.js        POST one problem report
api/reports.js       GET the last hour of reports for a country
lib/normalize.js     parsing, bank-name merging, staleness, country verdicts
lib/reports.js       validation, rate limits, 5-minute windows, crowd verdict
lib/store.js         tiny Upstash Redis REST client
lib/banks.js         banks and apps people can report, per country
public/index.html    the site
test/                node:test, with fixtures captured from each feed
```

Not affiliated with any bank, payment company or the CBN.

## Author

[Ayoade Victor Iyiade](https://ayoadeiyiade.vercel.app) ·
[GitHub](https://github.com/ayoadeiyiade) ·
[LinkedIn](https://www.linkedin.com/in/ayoadeiyiade/)

MIT licence.
