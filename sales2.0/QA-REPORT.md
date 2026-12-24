# Sales 2.0 page test report

22 December 2026 · Microsoft Edge on Windows · Local production build · Isolated demo data

All 24 navigation pages opened in Edge. The build succeeded and 42 automated tests passed with no skips. Testing used a separate loopback origin on port 5191. The original server and login session were left in place. No live transactions, external messages or model calls were made.

## Browser results

These checks describe the actions exercised on each page. The figures are from the demo session for 1–22 December 2026. Some values changed as test orders, visits and partner reports were added.

| # | Page | Observed result |
|---|---|---|
| 1 | Overview | Opened the breakdown, used pagination and closed the dialog with Escape. Filtering to Delhi changed 117 orders to 46 and ₹2,35,148 to ₹91,787. Reset cleared the selection. |
| 2 | Order Form | Chose Manju Distributors and Fresh Basket. Two units at ₹68 produced a ₹136 draft. Saving cleared the form. The Observer’s save button was disabled. |
| 3 | Visit Form | An empty submission requested notes. Selected Green Valley Foods from Non-buyers, recorded observations and a shelf check, then found the saved visit in Outlets. |
| 4 | Stock Report | Searched the inventory, opened Supply plan, Transactions and ERP invoice, and returned to Inventory. A seven-box request raised the pending count from zero to one. |
| 5 | Outlets | The Manju filter narrowed the list from 21 to 8 outlets, 660 to 204 visits and 5 to 2 non-buyers. The archived outlet was hidden by default. |
| 6 | Attendance | Missing proof blocked check-in. Opened and dismissed the leave confirmation. No real camera image or location was supplied. |
| 7 | Distributor count | A manual count of 17 units appeared in history with the product, submitter and Manual source. An Observer saw history and export only. |
| 8 | Daily checklist | Completing Collect closing stock changed the tally from 0/1 to 1/1. The completed button became disabled. |
| 9 | Attendance review | Karan submitted a distributor-centre exception. Aarav saw the evidence and had to enter a reason before approval. The resulting row retained reviewer and decision. |
| 10 | PO & order source | Found the ₹136 draft by ID, checked Field visit, saved Phone, and verified the new source. The automated central PO form test is described below. |
| 11 | Sales Report | Opened MTD Progress, Today’s Report, Outlet Analytics and Product Mix. Regrouping by People showed sales by person. The order ledger showed 118 orders after draft creation. |
| 12 | Outlet opportunities | Delhi had 7 billing accounts with 2 outlets to visit. The Plan visit drill-down listed the same 2. Rechecked totals after replacing the sales source and linking duplicate accounts. |
| 13 | Territory heatmap | Mapped 21 stores with zero missing coordinates. Changed the metric to Visits and the radius from 2 km to 25 km. Cluster count changed from 6 to 2. Zoom, Fit all and cluster selection worked. Cluster 1 showed 15 stores. |
| 14 | Person scorecard | Aarav’s scorecard showed one stock submission. Karan’s showed one approved exception and one day present. A day with no check-in evidence did not create a punctuality measurement. |
| 15 | Data explorer | Opened Orders, Visits, Stores, Distributors, Attendance and Order lines. Filtered to a single order, hid Person and downloaded Excel, PNG and PDF. All three contained the same order ID and ₹136 amount with Person excluded. |
| 16 | Sales assistant | After the fix, Plan visits suggested New Leaf and Lakeview Mart. Follow up suggested only Green Valley Foods, with one visit. The summary agreed with both lists. This used the local model option. |
| 17 | Order Management | Searched the saved order ID, reconciled 2 × ₹68 in Details, changed Draft to Pending and verified the displayed status. |
| 18 | Beat Plan | Reviewed all six weekdays. Selecting the Monday beat showed six assigned Monday outlets and no stops on other days. Cleared the filter. |
| 19 | Team Attendance | Filtering by Talwar Agencies narrowed the active team from six to two. Clearing the filter restored the full scope. |
| 20 | Distributor returns | Selected partner reports for Talwar Agencies. Recorded ₹12,000 and 100 boxes. Delhi’s included sales became ₹12,000 while the ₹91,787 in app bookings stayed visible separately. |
| 21 | Outlet matching | Reviewed the two Fresh Basket accounts, linked them and verified the duplicate suggestion disappeared. Outlet opportunities counted 20 physical stores for 21 billing accounts. The existing chain stayed separate. |
| 22 | Scheduled messages | Previewed the stock-count query through Email and WhatsApp. Each showed one count. The scheduler was disabled, the recipient field switched to a phone number, and delivery history remained empty. |
| 23 | Data console | The SQL summary produced three distributor rows with 46, 46 and 26 orders. The JavaScript amount filter returned 111 records. Rechecked the audit heading separately from query output. |
| 24 | Admin Control | Opened all seven sections. Checked the enrollment dialog, role matrix, tile settings, attendance preview, integrations, audit log and Observer access directory. The corrected preview listed one eligible account. Observer permission controls were disabled. |

Also checked the sign-in screen, sandbox entry, a reload retaining the draft, and narrow layouts in Edge at 200% and 300% zoom. The compact menu opened, Field Operations collapsed and expanded, and New order opened the form. Browser zoom was restored to 100%.

## Corrections made during testing

- Sales assistant now uses the same follow-up and visit categories as Outlet opportunities. Changing the question or model clears the previous answer.
- Empty audit and delivery sections identify themselves. Empty SQL results remain specific to the query. Observer console guidance shows read-only examples.
- The smart attendance preview skips observers, approved distributor duty, dates covered by leave and other recorded attendance. It matches activity by email when available. The preview does not change attendance.
- The Observer role matrix and tile controls show the fixed view and export permissions as locked. WhatsApp uses a fresh recipient field when the channel changes.
- Corrected singular wording on stock and scorecard screens.

## Automated verification

From `sales2.0`, run `npm.cmd test` and `npm.cmd run build` on Windows. Five new regression tests cover the assistant, console, messaging preview, admin safeguards and central PO form. The page traversal also checks invalid dates on every report that uses Apply & load.

The central PO form rejected missing branches. With two selected branches, it counted both branches and kept one ₹136 line on the distributor sheet. Other automated cases cover inactive data, assigned territories, all 11 outlet report views, pagination, attendance approval rules, isolated SQL and JavaScript edits, and read-only restrictions. Tests use fixtures or mocked services for live data paths.

## Remaining validation

- Production authentication, production access policies, writes, ERP posting and real distributor delivery were outside this isolated run.
- Real-device GPS, camera permissions, photo extraction, GPT and Gemini answers, SMTP and WhatsApp delivery still need a configured test environment.
- Browser zoom checks covered selected compact layouts. Real phones, other browsers, concurrent users and large production-scale datasets were not benchmarked.
- The three filtered demo exports were left in Downloads as `K95-Orders.xlsx`, `K95-Orders.png` and `K95-Orders.pdf`. The test tab and temporary server were closed.
