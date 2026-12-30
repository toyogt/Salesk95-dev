# K95 Sales 2.0

The `dev` branch contains the React sales workspace, the local Express proxy, the operations service, and the libraries used to export reports. The legacy site is maintained separately.

## GoDaddy development site

Deploy this repository from the root on GoDaddy Node.js Hosting with Node 22.13+ or 24. The hosted build starts in an isolated preview. Sample sales and edits stay in the browser. The hosted preview blocks the Sales proxy, automation and server-side queries. It does not require database credentials.

1. Import the `dev` branch into a separate Node.js app, or upload a source ZIP with the root package.json, package-lock.json, hosting.mjs, lib, sales2.0 and server/index.js. Exclude environment files, node_modules, generated output and any local databases.
2. Use `npm run build` and `npm start`. The server reads the assigned `PORT` and redirects the root to `/sales2.0/`.
3. Open the preview and confirm `/healthz` returns `{"status":"ok","mode":"preview"}`. Test the sample dashboard and order form before attaching a separate hostname. Leave the existing Sales site and DNS records in place.

For a local check, run `npm ci`, `npm run build`, `npm test` and `npm start` in the repository root. The default port is 3000. Use the two-terminal workflow below for Vite development.

### Optional connected staging

Use a dedicated test Supabase project with matching tables, access rules and test users. Configure the following runtime variables in the hosting dashboard and restart the app.

- `SALES_CONNECTED=yes` enables authentication and database access. Saved changes affect the configured project.
- Set `SUPABASE_URL` and a public `SUPABASE_PUBLISHABLE_KEY` or legacy `SUPABASE_ANON_KEY`. Keep elevated keys out of this app.
- `SALES_DATA_DIR` must be private persistent storage outside the site files. Use a single server instance with backups for the SQLite operations store. Keep the preview isolated if the plan lacks private persistent storage.
- Allow the staging site's HTTPS `/sales2.0/` URL in the test project's password recovery settings. Keep `SALES_ENABLE_DELIVERY` unset for tests.

The production Sales database, its credentials and reports are not needed to build or deploy this preview.

## Try the demo

Use Node.js 24 and npm. Open a terminal in the repository root and run these commands in Command Prompt or PowerShell.

```shell
cd sales2.0
npm.cmd ci
npm.cmd run dev -- --host 127.0.0.1 --strictPort
```

Visit [Sales 2.0](http://localhost:5180/sales2.0/) and choose **Open isolated demo workspace**. Demo records stay in the browser. On macOS or Linux, use `npm` in place of `npm.cmd`.

## Connect an existing Sales backend

1. Copy `server/.env.example` to `server/.env`. Enter the Supabase project URL and its **public** anon or publishable key. Keep this file local. Never enter a service role or secret key in a browser setting.
2. Open a second terminal in the repository root and run the commands below. The proxy uses port 5002.

```shell
cd server
npm.cmd ci
npm.cmd run dev
```

3. Restart the frontend after changing connection settings. Keep both terminals open. Use an existing account with an access profile in the configured Sales database. For password recovery, allow the Sales 2.0 URL in the project's redirect settings.

Run `npm.cmd ci` again when a lockfile changes. On other starts, use just the appropriate `run dev` command in each folder. Press Ctrl+C in each terminal to stop.

**Connected mode uses the configured database.** Saving a record there can affect the live Sales site. Use the isolated demo for experiments.

## Verify changes

From `sales2.0`, run `npm.cmd test` and `npm.cmd run build`. A static build does not include the Node operations service. See the [app guide](sales2.0/README.md), [operations guide](sales2.0/OPERATIONS.md), and [demo test report](sales2.0/QA-REPORT.md).
