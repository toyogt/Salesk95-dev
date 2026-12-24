# K95 Sales 2.0

The `dev` branch contains the React sales workspace, the local Express proxy, the operations service, and the libraries used to export reports. The legacy site is maintained separately.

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
