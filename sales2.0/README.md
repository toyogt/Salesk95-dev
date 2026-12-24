# K95 Sales 2.0

See the [operations guide](OPERATIONS.md) for outlet matching, central PO coverage, distributor counts, scorecards, account permissions, the reporting console and optional provider setup.

Sales 2.0 is a separate React app served from `/sales2.0/`. It uses the existing K95 Supabase project, `/sales/proxy.php` route, signed-in account, and database row-level security. The current Sales site files and database schema are unchanged.

## Local run

See [first-time setup](../README.md) for installation and the required public connection settings. To use a configured backend, start the proxy from the project root.

```powershell
cd server
npm.cmd run dev
```

Start Sales 2.0 in another terminal.

```powershell
cd sales2.0
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

Open `http://localhost:5180/sales2.0/`. The Vite proxy sends `/sales/*` requests to port 5002. The proxy reads its Supabase URL and anon key from `server/.env`; no service-role credential is used by Sales 2.0.

Sign in with an existing K95 account that has an `access_manager` record. The app reads the current database tables and uses the account's assigned distributors and `tile_permissions`. The isolated demo remains available from the sign-in screen.

### If sign-in cannot connect

From the sign-in screen, select **Retry connection**. On localhost, Sales 2.0 checks the proxy with a GET to the Supabase Auth health endpoint before signing in or loading a saved session. If the proxy cannot connect, the browser checks the same project's HTTPS endpoint using the public app key. A successful check lets the browser use that route for authentication and workspace data. It never resends a submitted password or write on a second route. Hosted installations keep the PHP proxy.

If the message mentions DNS, try a trusted alternative connection, such as a mobile hotspot, then select **Retry connection**. If the issue persists, ask the network administrator to check DNS and HTTPS access to the project host configured in `server/.env`. The local health URL `http://localhost:5180/sales/proxy.php?type=auth&path=health` takes no user credentials. A JSON response with a version indicates the proxy reached Auth. `SALES_DNS` indicates that the proxy could not reach the host and its DNS lookup failed or returned a documentation address.

The server-side operations modules still require port 5002 to reach Supabase for permission checks. Keep that proxy running. If the health URL says “Auth endpoint not allowed”, restart the local proxy on 5002 with the updated server code.

## Dashboard and sales reporting

Overview and Sales Report read from the signed-in account through the existing proxy. Opening reports, filtering and downloading reports do not modify business records. The report loader requests the selected dates, pages through the results and loads order lines with their parent orders. Recent results are reused for up to 60 seconds when switching views. Refresh clears the report cache.

- Booked sales use the order creation date in India and sum quantity times rate. Draft, Pending, Confirmed and Delivered count by default. Cancelled orders are excluded. The dashboard shows drafts and deliveries separately.
- Monthly targets cover selected distributors. Required sales per day count working days from today through month end, including today unless it is Sunday. The projection multiplies the average through today by the number of working days in the month.
- Administrators see all active distributors. NSMs can select all active distributors. Other users see assigned active distributors. Financial reports restrict non-admins to their own bookings. Today's Report always covers the signed-in person's current day in India.
- Outlet Analytics counts activity across authors in the permitted territories. Visits run from 09:00 to 19:00 IST inclusive. The active directory excludes inactive outlets, while historical bookings retain their value. Outlet, beat and buying-status filters restrict records to the active directory.
- Comparisons use the immediately preceding period of the same length. Missed buyers are active outlets that ordered in the previous period only. This view is hidden when a buying-status filter would bias the comparison.
- Sales, product mix and outlet details support search and sorting. Export permission unlocks CSV, Excel and PDF for all matching rows across pages. The Excel and PDF libraries are loaded only when requested.

Run `npm test` from this folder for calculation, pagination, permission, report interaction and sandbox navigation tests. These tests use fixtures and an isolated client. New demo workspaces use simulated history. An existing saved sandbox retains its own records.

## Shared database behavior

In live mode, these actions write to the existing database tables:

- Orders and their product lines: `orders`, `order_items`; a new outlet in the order form also inserts into `outlets`.
- Visits and product counts: `visits`, `visit_products`; selected visit photos use the existing `attendance_photos` storage bucket.
- Attendance check-in, check-out, and leave: `attendance_records`; selfie uploads use the same existing bucket.
- Stock requests: `distributor_stock_requests`.
- Stock receipts, removals, counts, reorder points, and ERP invoice receipts: `distributor_inventory`, `inventory_transactions`, and the existing `products.erp_item_id` mapping.
- Admin role, distributor scope, and tile changes: `access_manager`.
- Outlet status changes: `outlets`.

These are shared live records. Existing database triggers can run when records change, including the current order inventory processing and visit notifications. This app does not execute writes merely by opening it.

The app does not run migrations or change the production site, database policies, or schema. Existing RLS policies remain the data security boundary. The local Express proxy allowlist includes the existing delivery RPC used by the live order page; the production PHP proxy allowlist already supports that same RPC. User invitations and auth account creation still use the existing account administration flow. Live role choices remain the four roles supported by the database.

WhatsApp and email settings remain local drafts and test previews only. Automatic absence remains a review preview and never writes attendance. Admin audit notes and notification read state are local to this browser.

## Build and deployment

```bash
npm run build
```

Vite writes static files to `dist/`. Deploy only under `/sales2.0/`; keep the existing `/sales/` deployment in place.
