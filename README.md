# LendLoop

> Borrow what you need. Lend what you don't.

A neighborhood tool-lending board: neighbors list tools, request to borrow them for a date range, and
receive automated notifications and overdue reminders handled by n8n.

**Stack:** Next.js (App Router) · Clerk (auth) · Convex (data and backend logic) · n8n (automation) · TypeScript

---

## Features

| Area | What it does |
| --- | --- |
| Public page | Tagline, read-only list of **available** tools (name and category only, no owner details), "Sign in to lend or borrow" button wired to Clerk. |
| Tools | All tools with availability status, filterable by category, paginated. |
| My listings | Create, edit, delete your own tools (name, category, condition, short description). |
| My requests | Your borrow requests, their status and the automation activity on each loan. |
| Incoming requests | Approve or decline requests for your tools, mark loans as returned. |
| Admin | Remove any listing, view all loans, mark lenders as **Trusted Lender**, see failed deliveries and n8n errors. |
| Automation | Request notifications (webhook) and daily overdue reminders (schedule), both signed and idempotent. |
| Bonus | Recent automation activity on each loan ("✓ Overdue reminder sent 2 days ago"). |
| Request expiry | A Convex cron (daily, 00:05 UTC) closes requests whose start date passed without an answer as `expired` and notifies the borrower. |

## Architecture

```mermaid
flowchart LR
  subgraph Browser
    UI[Next.js App Router UI]
  end
  UI -- Clerk session --> Clerk[(Clerk)]
  UI -- queries / mutations + Clerk JWT --> CVX[Convex functions]
  CVX --> DB[(Convex DB)]
  CVX -- outbox + scheduled action\nHMAC-signed POST --> WH[n8n: Request notification]
  SCH[n8n: Overdue reminders\ndaily schedule] -- HMAC-signed POST --> HTTP[Convex HTTP actions]
  ERR[n8n: Error handler] -- HMAC-signed POST --> HTTP
  HTTP --> DB
```

* **Convex is the single source of truth** for data and permissions. The Next.js proxy (`proxy.ts`) only
  attaches the Clerk session; protected pages show a sign-in prompt, and every query and mutation checks
  identity and role on the server (resource-level checks, as Clerk recommends).
* **Notifications use the outbox pattern.** The mutation that changes a loan inserts a `notifications` row in
  the same transaction and schedules a delivery action. A rolled-back change never notifies anyone, and a
  notification is never lost.
* **Delivery is retried** with exponential backoff (30 s, 1 min, 2 min, 4 min). After 5 attempts the
  notification is marked `failed`, shown on the loan and in the admin view.
* **n8n talks back through three HTTP actions** (`/n8n/overdue-loans`, `/n8n/reminders`, `/n8n/errors`), each
  behind signature verification.

### Project layout

```
app/                    Next.js routes (public page + (app) group for signed-in pages)
components/             UI components (no business rules)
convex/
  schema.ts             tables and indexes
  lib/auth.ts           requireUser / requireAdmin
  lib/hmac.ts           signing and verification shared by both directions
  lib/validation.ts     input and date validation
  tools.ts loans.ts     user-facing functions (ownership checks inside)
  admin.ts              admin-only functions + CLI-only setRole
  notifications.ts      outbox, signed delivery, retries
  automation.ts http.ts endpoints used by n8n (idempotent write-backs)
n8n/workflows/          exported workflows (no secrets inside)
tests/                  Vitest: HMAC, validation, access control (convex-test)
docker-compose.yml      self-hosted n8n
```

## Roles and access control

Roles are stored in Convex, never in the client. `users.store` creates every new user as `user`; the only way to
grant `admin` is an internal mutation run from a trusted terminal:

```bash
npx convex data users                                          # find your row's _id after signing in once
npx convex run admin:setRole '{"userId":"<_id>","role":"admin"}'
```

The role is set on the immutable user id, never looked up by e-mail, and `admin` is refused for an account whose
e-mail Clerk has not verified (only verified addresses are stored).

| Action | user | admin |
| --- | --- | --- |
| Browse tools, request to borrow (not own tools) | ✓ | ✓ |
| Create / edit / delete **own** listings | ✓ | ✓ |
| Approve, decline, mark returned on **own** tools | ✓ | ✓ |
| Cancel **own** pending requests | ✓ | ✓ |
| Remove **any** listing | | ✓ |
| View **all** loans, lenders, automation health | | ✓ |
| Mark a lender as Trusted Lender | | ✓ |

Every rule above is enforced inside the Convex function (`requireUser`, `requireAdmin`, ownership checks), and
covered by `tests/convex/access-control.test.ts`.

## Local setup

Prerequisites: Node.js 20.9+, Docker, a free Clerk account, a free Convex account (or a local Convex backend).

### 1. Install and start Convex

```bash
npm install
npx convex dev          # creates the deployment, writes CONVEX_DEPLOYMENT and NEXT_PUBLIC_CONVEX_URL to .env.local
```

### 2. Clerk

1. Create an application in the Clerk dashboard.
2. Activate the **Convex integration** (https://dashboard.clerk.com/apps/setup/convex) and copy the Frontend API URL.
3. Add `name`, `email` and `email_verified` to the session token (Clerk dashboard > Configure > Sessions >
   Customize session token), so Convex knows who to notify and only keeps verified addresses:

   ```json
   {
     "aud": "convex",
     "name": "{{user.full_name}}",
     "email": "{{user.primary_email_address}}",
     "email_verified": "{{user.email_verified}}"
   }
   ```

4. Add the keys to `.env.local` (see `.env.local.example`).
5. Tell Convex which issuer to trust:

```bash
npx convex env set CLERK_JWT_ISSUER_DOMAIN https://<your-instance>.clerk.accounts.dev
```

### 3. Secrets for the n8n integration

```bash
./scripts/generate-secrets.sh            # prints three random 256-bit secrets
cp .env.n8n.example .env.n8n             # paste them in, plus LENDLOOP_CONVEX_SITE_URL

npx convex env set CONVEX_TO_N8N_SECRET <same as LENDLOOP_CONVEX_TO_N8N_SECRET>
npx convex env set N8N_TO_CONVEX_SECRET <same as LENDLOOP_N8N_TO_CONVEX_SECRET>
npx convex env set N8N_REQUEST_WEBHOOK_URL <public URL of the n8n webhook, see below>
```

Two different secrets are used, one per direction, so a leak on one side does not let an attacker forge the other.

### 4. n8n

```bash
docker compose --env-file .env.n8n up -d     # n8n on http://localhost:5678 (bound to localhost only)
./scripts/import-workflows.sh                # imports and activates the three workflows
```

The request-notification webhook listens on `http://localhost:5678/webhook/lendloop/loan-events`.

* **Cloud Convex deployment:** Convex must reach this URL, so expose it with a tunnel (for example
  `cloudflared tunnel --url http://localhost:5678`) and use the tunnel URL in `N8N_REQUEST_WEBHOOK_URL`.
  Set `LENDLOOP_CONVEX_SITE_URL` to your `https://<deployment>.convex.site` URL.
* **Local Convex backend** (choose a *local* deployment when `npx convex dev` asks, or run it without a Convex
  login): no tunnel needed. Use
  `N8N_REQUEST_WEBHOOK_URL=http://localhost:5678/webhook/lendloop/loan-events` and
  `LENDLOOP_CONVEX_SITE_URL=http://host.docker.internal:3211`.

### 5. Run the app

```bash
npm run dev            # http://localhost:3000
```

Sign in once, then make yourself admin with the `setRole` command above.

### Environment variables

| Where | Variable | Purpose |
| --- | --- | --- |
| `.env.local` | `NEXT_PUBLIC_CONVEX_URL`, `CONVEX_DEPLOYMENT` | Written by `npx convex dev` |
| `.env.local` | `NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY`, `CLERK_SECRET_KEY` | Clerk keys |
| Convex env | `CLERK_JWT_ISSUER_DOMAIN` | Clerk issuer Convex trusts |
| Convex env | `N8N_REQUEST_WEBHOOK_URL` | Where loan events are posted |
| Convex env | `CONVEX_TO_N8N_SECRET` | Signs Convex → n8n requests |
| Convex env | `N8N_TO_CONVEX_SECRET` | Verifies n8n → Convex requests |
| `.env.n8n` | `N8N_ENCRYPTION_KEY` | Encrypts n8n credentials at rest |
| `.env.n8n` | `LENDLOOP_CONVEX_SITE_URL` | Base URL of the Convex HTTP actions |
| `.env.n8n` | `LENDLOOP_CONVEX_TO_N8N_SECRET`, `LENDLOOP_N8N_TO_CONVEX_SECRET` | Same secrets, n8n side |

No secret is ever in the code or in the exported workflow JSON: Code nodes read them from `$env` at run time.

## n8n workflows

| File | Trigger | What it does |
| --- | --- | --- |
| `request-notification.json` | Webhook (POST) | Verifies the HMAC signature and timestamp from the raw body, rejects with 401 otherwise, deduplicates on the idempotency key (Convex retries reuse it), sends the notification (mock e-mail logged with a masked address) and answers 200. |
| `overdue-reminders.json` | Daily at 09:00 (plus a manual "Run now" trigger) | Signs a request to `/n8n/overdue-loans`, sends one reminder per overdue loan, writes each status back to `/n8n/reminders` (signed, idempotent on `loanId:date`). HTTP nodes retry 3 times. |
| `error-workflow.json` | Error Trigger | Set as the error workflow of the two others. Logs the failure and reports it (signed) to `/n8n/errors`, so it shows in the admin view. Technical fields only. |

To switch the mock e-mail to a real one, replace the mock Code node with an n8n Send Email (SMTP) or Slack node
that uses an **n8n credential**: the credential is stored encrypted by n8n and is not part of the workflow export.

## Security decisions

* **Authorization on the server.** Ownership and role checks live in Convex functions; the UI only hides buttons.
  Roles cannot be set by clients.
* **Signed integration in both directions.** HMAC-SHA256 over `timestamp.endpoint.rawBody`, so a signature is only
  valid for the route it was made for; constant-time comparison, 5-minute replay window, separate secrets per direction, 32+ character secrets enforced at run time.
  Signatures are computed on the raw body, not on re-serialized JSON.
* **Secrets out of code and out of workflow exports.** The HMAC secrets reach n8n as container environment
  variables (`.env.n8n`, git-ignored) and are read with `$env` in the Code nodes, because n8n credentials cannot be
  read from a Code node to compute a signature. This needs `N8N_BLOCK_ENV_ACCESS_IN_NODE=false`, which is acceptable
  here because only the owner edits workflows; in production I would use n8n external secrets (or a dedicated signing
  node) so environment access can stay blocked. Credentials for third-party services (SMTP, Slack) belong in n8n
  credentials, stored encrypted with `N8N_ENCRYPTION_KEY`; none of the exported workflow JSON files contains a secret.
* **Idempotency.** Notification retries reuse the same key (n8n deduplicates); reminder write-backs are keyed by
  `loanId:date` and error reports by execution ID, so retries never create duplicates.
* **No dead requests.** A request can only be approved before its start date; after that a daily Convex cron
  marks it `expired` (idempotent, batched) and the borrower gets an expiry notification.
* **No silent failures.** Retries with backoff on both sides, an n8n error workflow, failures shown on the loan
  and in the admin view, and errors logged.
* **Input validation.** Typed Convex validators, length limits, control characters stripped, real calendar dates,
  no past start dates, maximum loan length, limits on listings and open requests, and a rolling cap of 20 new
  requests per user per 24 h that cancelling does not reset (no e-mail flooding through request/cancel loops).
* **Overlap protection.** A tool cannot be approved twice for overlapping dates.
* **HTTP endpoints.** 16 KB body limit, generic error messages to callers (details only in server logs),
  `no-store` responses.
* **Web app.** Security headers (nosniff, frame denial, referrer policy, HSTS, permissions policy), `poweredByHeader` disabled.
* **Soft delete and audit log.** Removed listings keep loan history; admin actions are written to `auditLog`.
* **n8n hardening.** Bound to `127.0.0.1`, telemetry disabled, encryption key from the environment.

## Data minimization

* The public page receives tool name and category only.
* Signed-in users see display names, never e-mail addresses of other users.
* n8n receives only what a message needs: first name, e-mail, tool name, dates and event type.
* Logs mask e-mail addresses; error reports carry technical fields only.
* Convex stores name and e-mail from Clerk, nothing else (no phone, no address).

## Tests

```bash
npm test          # HMAC (incl. compatibility with Node crypto used in n8n), validation, access control, idempotency
npm run typecheck
```

### Verified end to end (local Convex backend + n8n 3.x in Docker)

| Scenario | Result |
| --- | --- |
| Webhook call with a wrong signature, or a timestamp older than 5 minutes | n8n answers 401, nothing is sent |
| Correctly signed call | 200, mock e-mail sent |
| Same idempotency key sent again | 200 `duplicate`, no second e-mail |
| Borrow request, then approval in the app | owner then borrower notified; both shown on the loan |
| n8n stopped while a request is created | notification stays `pending` with the error, delivered automatically by the next retry once n8n is back |
| Overdue reminders workflow | fetches overdue loans, sends reminders, writes status back; the loan shows "Overdue reminder sent" |
| Same reminder written back twice | stored once (`duplicate: true`) |
| Unsigned or oversized request to Convex | 401 / 413 |
| A node throws inside a workflow | error workflow reports it; it appears in the admin "Automation health" list |
| Real Clerk sign-in, then list, edit, request, approve, return, admin remove | each step works in the browser and each notification shows as sent on the loan |
| Requests whose start date passed | expired by the cron, borrower notified; approving one is refused |

To run the overdue workflow on demand: `docker compose --env-file .env.n8n exec n8n n8n execute --id=lendloopOverdue1`
(add `-e N8N_RUNNERS_BROKER_PORT=5691 -e N8N_PORT=5693` while the main n8n process is running).

## Production notes

See [PRODUCTION.md](./PRODUCTION.md).
