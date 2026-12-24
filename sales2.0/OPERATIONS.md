# Sales 2.0 operations guide

## Running locally

Use Node 24 with built-in SQLite. Follow the two-terminal instructions in README.md, including `npm install` inside sales2.0. Vite starts the operations API at `/sales2.0/operations` with both dev and preview. A static dist upload alone does not include the service. The proxy address defaults to `http://127.0.0.1:5002` and can be changed with `SALES_LOCAL_PROXY`.

Demo data stays in this browser. Connected operations use `%USERPROFILE%\.k95-sales2\operations.sqlite` on the machine running the Node process. Back it up before moving hosts. Reps need to use the same server to share records. This is a local pilot, with a single store per server. Before a rollout, host a protected application service with TLS, persistent storage, account policy checks, backups and monitoring. Do not expose the Vite dev server to the public internet.

The original live order, visit, stock, attendance and access forms retain their existing production write paths. To experiment without production writes, use the isolated demo. The sales reports and new console never issue database mutations to Supabase.

## Setting up the territory

1. In **Outlet matching**, review candidate pairs by name or phone against address and GPS. Select a pair, then add every billing account for that exact physical store. For example, link the matching Manju, Kunark and Food Paradise accounts together. Never merge two separate branches because their names match. Each billing account can have one physical identity and one chain. Linking is reversible. A rep sees only links and activity within assigned access.
2. Use **Chain with separate branches** for Ajfan or Nature’s Basket. Record a central order once using the regular order form. In **PO & order source**, select the order, chain, unique PO reference and branches actually covered. Amount and quantity stay on the billed account. Each named branch receives buyer coverage. An order received by phone can be marked Phone without creating a visit. Prepare a distributor sheet here for manual export.
3. In **Distributor returns**, select a report-only partner such as Deepak Traders and choose **Use partner reports**. Enter non-overlapping report dates, amount, boxes and optional buyer accounts. The policy applies to all selected periods. A partially intersecting return is excluded. Partner returns replace bookings only in the source-adjusted analysis. The original booked-sales dashboard remains an order ledger.
4. Use **Outlet opportunities** for physical store counts and action lists. The original Outlet Analytics tab still measures billing accounts. A person filter narrows activity. Report-only partners without direct buyer evidence stay in Partner managed. Cross-account coverage depends on accessible orders and confirmed links. Unassigned records are never queried with elevated privileges.
5. Use **Territory heatmap** to choose a radius and compare non-buyers, visits, sales and buyers. The plot uses actual GPS and a local distance scale. It does not send outlet coordinates to a map provider. Orange includes stores with unknown buying evidence. The radius groups each mapped outlet with a nearby anchor, not an optimized driving route.
6. **Data explorer** and report tables provide search, sorting, pagination and column selection. Exports include visible columns across matching pages. Narrow very large results before exporting PNG.

## Field controls

- **Distributor count** records a separate physical snapshot. Blank means uncounted, zero means verified empty. Review AI quantities before saving. Unmatched or duplicate product suggestions require manual review. Counts do not adjust inventory.
- **Daily checklist** assigns recurring tasks for every calendar day in an inclusive date range. Each person can complete each task once per day. **Attendance review** records duty evidence and requires a different administrator for approval. Approved days count in the scorecard. Payroll, live attendance and check-in times stay unchanged.
- **Person scorecard** uses configurable starting rules of 09:30 IST, ten visits per working day and one stock reporting day per seven calendar days. Sunday is excluded from the working-day pace. Photo coverage means a photo was uploaded. A missing denominator stays unscored. Target contribution uses distributor-level targets for the current month. These are coaching measures, not automatic employment decisions.
- **Admin Control** manages assigned territories, tile permissions and temporary suspensions. Enrolling an existing K95 email explicitly writes a shared access profile and requires confirmation. It does not create login credentials. **Observer** is a Sales 2.0 view-and-export role. Backend policies on the existing site still control access outside this app.
- **Data console** runs SQLite SQL or restricted JS table expressions on an in-memory copy. Allowed JS examples include `db.orders.filter(r=>r.amount>500)` and `db.orders.update(r=>r.id==='EXAMPLE',r=>({status:'Reviewed'}))`. An admin can review and replace a separate shared copy. This does not edit operational records or the live database. A query has a six-second time budget and up to 25,000 output rows.

## Optional provider connections

Set these environment variables on the server process before starting it. Keep provider credentials outside the source tree and out of variables starting with VITE_. No credentials are bundled.

| Integration | Server variables |
| --- | --- |
| GPT | `OPENAI_API_KEY` and `OPENAI_MODEL` |
| Gemini | `GEMINI_API_KEY` and `GEMINI_MODEL` |
| SMTP | `SMTP_HOST`, `SMTP_PORT`, `SMTP_FROM`, `SMTP_USER` and `SMTP_PASSWORD` |
| WhatsApp Cloud | `WA_TOKEN`, `WA_PHONE_ID`, `WA_VERSION` and optional `WA_LANGUAGE` (default en_US) |
| Outbound delivery | `SALES_ENABLE_DELIVERY=yes` only when an administrator wants delivery enabled |

Use a vision-capable model for photos. The assistant sends a filtered aggregate and a limited list of priority stores only after the user chooses a provider and submits. Review the payload before sharing. Images require a separate action. The stock reader accepts one authorized JPEG, WebP or PNG up to 4 MB. The visit form reviews the first photo. Attendance analysis covers framing and clarity only. Provider calls have no SQL or action tools.

Provider setup references include the [OpenAI Chat Completions API](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create/) and [Gemini OpenAI compatibility guide](https://ai.google.dev/gemini-api/docs/openai).

## Scheduled messages

The scheduler runs every minute while the server is running. Configure one recipient and a start date and time in IST, then choose once, daily or weekly. Preview runs the SQL locally without delivery. The global delivery switch and the individual schedule must both be enabled. WhatsApp requires an approved template with one body text parameter.

The SQL source includes current operation records in `stock`, `completion`, `correction`, `task` and `returns`. The console copy is available with a `saved_` prefix such as `saved_orders`. Saved tables are snapshots as of the last admin save. They do not refresh from production. A zero-row query skips delivery. Use a query such as

```sql
SELECT COUNT(*) AS total
FROM correction
WHERE date = :today AND status = 'Pending'
HAVING COUNT(*) > 0
```

A matching message could read “{{total}} attendance requests need review on {{date}}.” The first row supplies values by column name. Each schedule has one delivery attempt per day. Review the delivery log for failures. Past missed run dates are not replayed.

## Verification

Run `npm test` and `npm run build`. Tests use synthetic records, mock authentication and an in-memory SQLite database. No provider credentials or outbound delivery are required.
