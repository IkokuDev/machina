# Abuja Heavy Machinery MVP — Local Presentation Runbook

> **Product name note:** the application now presents itself to users as **Groundline** (descriptor: *"Heavy machinery mobilisation, connected."*, tagline: *"From machine to mobilisation."*). This runbook keeps the document title requested by the owner; every screen the audience sees will show **Groundline**.

This runbook is written for the project owner to rehearse and deliver the MVP presentation on a local computer. It uses the repository's real scripts, real ports, real routes, and the temporary **Presentation Mode** — no AWS, S3, KYC storage, live Paystack, SMS, WhatsApp, or email credentials are required.

**Everything in this document was confirmed against the repository at `/home/Sarugami/Documents/ProjectX`.** Where the repository's own docs disagree with the actual scripts, the real command is used and the discrepancy is listed in [§12 Unresolved blockers](#12-unresolved-repository-specific-blockers).

---

## Quick start (minimum commands)

Open **three terminals** at the repository root and run these in order:

```bash
# Terminal 1 — database (leave running)
pnpm db:start

# Terminal 2 — migrations + demo data, then the API (leave running)
pnpm db:migrate:deploy
SEED_DEMO_PERSONAS=true pnpm db:seed
pnpm dev:api

# Terminal 3 — web app (leave running)
pnpm dev:web
```

Then open **http://localhost:3000**.

That is the whole launch. Details, checks, and fallbacks follow.

---

## A. What this runbook starts

| Process | Command | Address | Required? |
| --- | --- | --- | --- |
| PostgreSQL (embedded) | `pnpm db:start` | `127.0.0.1:5433` | Yes |
| API (Fastify) | `pnpm dev:api` | `http://localhost:4000` | Yes |
| Web (Next.js) | `pnpm dev:web` | `http://localhost:3000` | Yes |
| Background worker | *(none — embedded in the API)* | — | No |

- **Services that run locally:** an embedded PostgreSQL, the API, and the web app.
- **Services intentionally disabled:** external object storage (AWS S3 / R2 / MinIO), AWS Secrets Manager, real KYC/identity uploads, live Paystack payments, live Twilio SMS/WhatsApp, and live email. In Presentation Mode these are replaced by synthetic/in-memory implementations inside the code.
- **The application is in Presentation Mode:** the API is booted with `APP_MODE=presentation` and the web app with `NEXT_PUBLIC_APP_MODE=presentation`.
- **All records, payments, KYC statuses, uploads, and notifications are synthetic or simulated.** Demo uploads are discarded (a "Demo asset" placeholder is shown); payments use the forced mock provider and no card is charged; messages are logged, never sent.
- **No credentials required:** no AWS credentials, no S3 bucket, no real KYC document, no live Paystack credential, no live SMS/WhatsApp/email credential, and no real payment.
- **Final local URL to open in the browser:** `http://localhost:3000`.
- **Demo accounts / role selection:** on the **`/login`** page, Presentation Mode shows a **"Demo personas"** card with one-click buttons for each role. Selecting a persona prefills a synthetic phone number and starts the normal OTP step; because `OTP_DEV_ECHO=true`, the code is displayed on screen ("Dev code: …"), so no real SMS is needed. No real account is created.

> ### ⚠ Do not upload real identity documents or enter real payment details during this rehearsal.
> Presentation Mode does not store uploads and does not charge cards, but treat the demonstration database as public: use only the synthetic demo data.

---

## B. Prerequisites

| Prerequisite | Required version | How to check | If missing |
| --- | --- | --- | --- |
| Node.js | **≥ 22** (root `engines: { "node": ">=22" }`) | `node -v` | Install Node 22 LTS (nvm: `nvm install 22 && nvm use 22`, or from nodejs.org). |
| pnpm | **12.x** (pinned `packageManager: pnpm@12.21.0`) | `pnpm -v` | `corepack enable` (Node ships Corepack and will honour the pinned 12.21.0), **or** `npm i -g pnpm@12`. |
| Corepack | Optional | `corepack --version` | Not required if pnpm is already installed globally. |
| Git | Optional | `git --version` | Only needed if you want to inspect the branch before starting. Not required to run the app. |
| Docker | **Not required** | — | The database is an **embedded** Postgres started by `pnpm db:start`; there is no local container to run. `docker-compose.yml` is for pilot *hosting* only. |
| Browser | Any current Chrome / Edge / Firefox / Safari | — | Use a current browser with DevTools for the network checks in §3. |
| AWS CLI / AWS credentials | **Not required** | — | Intentionally unused in Presentation Mode. |

All commands in this runbook are run from the repository root. On this machine that is `/home/Sarugami/Documents/ProjectX`.

---

## C. Open the repository and install dependencies

```bash
cd /home/Sarugami/Documents/ProjectX   # go to the repository root
pwd                                    # confirm you are in the right place
git status -sb                         # optional: current branch / working tree (does not modify anything)
pnpm install                           # install all workspace dependencies
pnpm generate                          # generate the Prisma client from schema.prisma
```

What each does:
- `pnpm install` installs dependencies for every workspace (`@abuja/api`, `@abuja/web`, `@abuja/db`, `@abuja/shared`). It is safe to run again.
- `pnpm generate` runs `prisma generate` (via the DB workspace) so the API has a fresh Prisma client. `pnpm verify` also runs this, but running it once up front avoids a first-boot failure.

> **Do not run `git reset`, `git clean`, or delete uncommitted work.** This runbook never asks you to. The repository currently has uncommitted changes from earlier work; leave them in place.

---

## D. Create the local environment files

The project uses **two** environment locations:

| File | Read by | Purpose |
| --- | --- | --- |
| `/home/Sarugami/Documents/ProjectX/.env` | API and DB scripts, via `dotenv -e ../../.env` | API + database + seed configuration |
| `/home/Sarugami/Documents/ProjectX/apps/web/.env.local` | Next.js (web app) | `NEXT_PUBLIC_*` values inlined into the browser bundle |

> **Important:** the Next.js app does **not** read the root `.env`. Client-visible values must go in `apps/web/.env.local` (or be exported in the shell before `pnpm dev:web`).

### D.1 Root `.env` (API)

A root `.env` already exists. Add the two Presentation Mode lines below (keep the existing `DATABASE_URL`). The exact Presentation-Mode switch is **`APP_MODE`** and the value to enable it is exactly **`presentation`**.

```bash
# --- Presentation Mode (temporary demo) ---
APP_MODE=presentation         # exact switch; value must be exactly "presentation"
SEED_DEMO_PERSONAS=true       # only affects the seed step; adds operator/lowbed/PDI demo logins

# --- Already present; leave as-is ---
DATABASE_URL=postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public
OTP_DEV_ECHO=true             # shows the OTP on-screen so the demo needs no real SMS
NOTIFICATIONS_PROVIDER=console  # forced to console anyway in Presentation Mode
PAYMENTS_PROVIDER=mock          # forced to the mock provider in Presentation Mode
```

Verified values this runbook relies on:
- **API URL:** `API_PUBLIC_URL=http://localhost:4000` (and `API_PORT=4000`).
- **Local database URL:** `postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public`.
- **Local database port:** `5433` (`EMBEDDED_PG_PORT=5433`).
- **Allowed browser origin:** `CORS_ORIGINS=http://localhost:3000`.

### D.2 Web `apps/web/.env.local`

Create the file `apps/web/.env.local` with:

```bash
# API the browser calls (defaults to this already; set explicitly for clarity)
NEXT_PUBLIC_API_URL=http://localhost:4000
# Browser-visible mirror of APP_MODE — set to "presentation" to show the banner,
# demo personas, and demo-only notices.
NEXT_PUBLIC_APP_MODE=presentation
```

`NEXT_PUBLIC_*` values are **inlined when the web dev server starts**, so **restart `pnpm dev:web` after any change to this file or to the root `.env`.**

### D.3 Which variables are intentionally omitted

- **AWS / S3** are intentionally absent: `S3_BUCKET`, `S3_ACCESS_KEY_ID`, `S3_SECRET_ACCESS_KEY`, `S3_ENDPOINT` stay empty. Presentation Mode forces the synthetic storage adapter regardless of `OBJECT_STORAGE_DRIVER`.
- **Live Paystack** is intentionally absent: `PAYSTACK_SECRET_KEY`, `PAYSTACK_PUBLIC_KEY`, `PAYSTACK_WEBHOOK_SECRET` stay empty (Presentation Mode forces the mock provider).
- **Live messaging** is intentionally absent: `TWILIO_ACCOUNT_SID`, `TWILIO_AUTH_TOKEN`, `TWILIO_WHATSAPP_FROM`, `TWILIO_SMS_FROM` stay empty (Presentation Mode forces the console provider).
- **Never paste** a real `JWT_SECRET`, real AWS keys, real Paystack keys, or real Twilio tokens into this document. A local placeholder `JWT_SECRET` is fine because the app is not running in production.

### D.4 Fail-closed safety

The configuration **fails closed**. The API refuses to start if `APP_MODE=presentation` is combined with a production environment (`APP_ENV=production` **or** `NODE_ENV=production`):

```
Environment configuration refused to start:
  - APP_MODE=presentation must never run in production; unset it or set APP_MODE=standard
```

You will never accidentally get Presentation Mode in production, and you will never get it implicitly from a missing variable (an unset `APP_MODE` resolves to `standard`).

---

## E. Start the database

The project uses an **embedded PostgreSQL** (no Docker, no system install). It is started in the **foreground** and must stay running.

**Terminal 1:**
```bash
cd /home/Sarugami/Documents/ProjectX
pnpm db:start
```

Expected output:
```
[dev-db] data dir: /home/Sarugami/Documents/ProjectX/.pgdata
[dev-db] reusing existing cluster          # or "initialising new cluster…" on first run
[dev-db] postgres listening on 127.0.0.1:5433
[dev-db] database "abuja_mvp" already present   # or "created database"
[dev-db] ready → postgresql://abuja:abuja@localhost:5433/abuja_mvp?schema=public
[dev-db] press Ctrl+C to stop
```

- **How to tell it is ready:** the `[dev-db] ready → …` line.
- **How to check the port** (Terminal 2): `lsof -i :5433` (or `ss -ltnp | grep 5433`) shows the postgres process on 5433.
- The data directory is `./.pgdata` and is **persistent**, so demo data survives a restart.
- **Stop after the presentation:** press **Ctrl+C in Terminal 1** (there is no `pnpm db:stop` script — see §12). The embedded DB handles Ctrl+C cleanly.

### E.1 Apply migrations and create demo data

**Terminal 2:**
```bash
cd /home/Sarugami/Documents/ProjectX
pnpm db:migrate:deploy                 # apply all migrations (non-interactive, safe to re-run)
SEED_DEMO_PERSONAS=true pnpm db:seed    # create the demo data, including demo role logins
```

Expected results:
- Migrations: `15 migrations found` → `No pending migrations to apply.` (or it applies them and prints success).
- Seed: `[seed] locations…`, `[seed] catalogue…`, … and `[seed] demo personas (Presentation Mode)…`.

Notes:
- **Demo data is NOT created automatically** — the seed must be run.
- The seed is **idempotent** (upserts), so running it twice is safe.
- `SEED_DEMO_PERSONAS=true` adds the **operator** (`+2348000000010`), **PDI technician** (`+2348000000011`) and **lowbed provider** (`+2348000000013`) logins. The base seed already creates the **admin** (`+2348000000001`), **customer/contractor** (`+2348000000002`), **supplier/fleet owner** (`+2348000000003`) and **finance** (`+2348000000012`) logins.

### E.2 If the database port is already occupied

Symptom: `pnpm db:start` fails with an address-in-use error on `5433`.

```bash
lsof -i :5433            # find the process holding the port
```
- If it is a **stale cluster from an earlier session**, stop that process (or Ctrl+C the terminal it runs in) and run `pnpm db:start` again.
- If you genuinely need a different port, set `EMBEDDED_PG_PORT` **and** update `DATABASE_URL` to match; then re-run `pnpm db:start`.

> **Do not** run `pnpm db:reset` unless you accept that it **drops and recreates** the database. It is destructive; it is only needed if the local database is corrupted.

---

## F. Start the API

**Terminal 2** (reuse the one you used for migrations):
```bash
cd /home/Sarugami/Documents/ProjectX
pnpm dev:api
```

This runs `dotenv -e ../../.env -- tsx watch src/server.ts` (watch mode — edits reload automatically).

Expected output:
```
[env] configuration warnings:
  - SMS_WEBHOOK_SECRET is unset; the inbound SMS check-in webhook is disabled
Presentation Mode enabled: external object storage and real KYC uploads are disabled.
job worker started
API ready at http://localhost:4000
```

- **Database connection failure** looks like: startup errors mentioning Prisma/`P1001`, or `/health/ready` reporting `database: down`. Fix the database (§E) first.
- **Invalid environment failure** looks like: `Invalid environment configuration:` (a schema error, e.g. a malformed `DATABASE_URL`) or `Environment configuration refused to start:` (a production guard). The process exits immediately.
- **Confirm Presentation Mode is on:** the log line `Presentation Mode enabled: …`, and `GET /health` returns `"appMode":"presentation"`.

Health checks (Terminal 3, or any terminal):
```bash
curl http://localhost:4000/health
curl http://localhost:4000/health/ready
```
- `/health` → `{"status":"ok","service":"abuja-machinery-api","appEnv":"local","appMode":"presentation",…}`
- `/health/ready` → `"status":"ready"` with components. In Presentation Mode expect `storage` detail `demo`, `payments` detail `mock provider` (degraded), `notifications` detail `console provider` (degraded), `worker` `embedded worker`.

**Confirm the API is not calling AWS/S3/live payments/messaging:** in `/health/ready`, `storage` is `demo` and `payments`/`notifications` are the local `mock`/`console` providers — there is no S3, Paystack, or Twilio component. Combined with the startup warning, this proves no external provider is in the path.

---

## G. Start the web app

**Terminal 3:**
```bash
cd /home/Sarugami/Documents/ProjectX
pnpm dev:web
```

This runs `next dev -p 3000`.

Expected output:
```
   ▲ Next.js 15.1.6
   - Local:        http://localhost:3000
 ✓ Ready in …ms
```

- **Open** `http://localhost:3000` in the browser.
- **Confirm the web app points at the local API:** open DevTools → **Network**, interact with the app, and confirm requests go to `http://localhost:4000` (e.g. `/v1/...`). Or open the browser console and check `process.env` inlining by verifying the "Demo personas" card + banner are visible (they only render when `NEXT_PUBLIC_APP_MODE=presentation`).
- **Symptom of a wrong/missing `NEXT_PUBLIC_API_URL`:** the page loads but every data request fails (network errors to the wrong host, or CORS errors). Set `NEXT_PUBLIC_API_URL=http://localhost:4000` in `apps/web/.env.local`.
- **Restart the web app after changing any `NEXT_PUBLIC_*` value or `.env.local`** (Ctrl+C in Terminal 3, then `pnpm dev:web` again). Inlined values do not hot-reload.

---

## H. Optional worker or background process

**No separate worker is needed for the presentation.** The background-job worker runs **inside the API** because `JOBS_WORKER_ENABLED` defaults to `true`, which is why `pnpm dev:api` logs `job worker started` and `/health/ready` reports `worker: embedded worker`.

Only if you deliberately set `JOBS_WORKER_ENABLED=false` would you need a separate process (`pnpm dev:worker`). Do **not** add one for the demo. There is no Redis requirement — the queue is database-backed.

---

## 3. Presentation-mode verification checklist

Run this after the database, API, and web app are all up.

| # | Check | How |
| --- | --- | --- |
| 1 | Web page loads | Open `http://localhost:3000` — the landing page renders. |
| 2 | Presentation Mode banner visible | A banner at the top of every page reads **"Groundline Presentation Mode — Demo data only. AWS/S3, live KYC uploads, external messaging, and live payments are disabled."** |
| 3 | No AWS/S3 credentials required | `curl http://localhost:4000/health/ready` → storage detail `demo`; API start log has no S3 errors. |
| 4 | No real KYC upload required | On `/signup` (supplier/operator intent) or PDI evidence, upload panels show **"Demo — uploads disabled"**. |
| 5 | No live Paystack credentials required | `curl http://localhost:4000/health/ready` → payments `mock provider`. |
| 6 | No real payment can be charged | The payment step shows **"Demo payment — no money will be charged."** |
| 7 | No SMS/WhatsApp/email sent | `curl http://localhost:4000/health/ready` → notifications `console provider`; OTP appears as "Dev code: …". |
| 8 | Demo/synthetic data visible | `/directory` and `/dashboard` show `Demo Machinery Rentals`, `CAT 320 Excavator (20-ton)`, etc. |
| 9 | API responds | `curl http://localhost:4000/health` → `"status":"ok"`. |
| 10 | Web can talk to the API | DevTools Network shows successful `http://localhost:4000/v1/...` calls. |
| 11 | Demo role / login works | `/login` → click a **Demo persona** → "Dev code" appears → enter it → you land on a role-appropriate screen. |
| 12 | Logout / role switching works | Use **Sign out** in the sidebar, then pick a different persona. |
| 13 | No console error blocks the flow | DevTools Console shows no blocking red errors during the main journey. |

**Most reliable single pre-flight check:**
```bash
curl -s http://localhost:4000/health/ready | grep -o '"appMode":"[^"]*"'
# expect: "appMode":"presentation"
```

---

## 4. Rehearsal flow for the presentation

All routes below were confirmed in the repository. Line-up the personas by role so the audience sees the whole job.

### Persona map (synthetic — from `/login` "Demo personas")

| Persona button | Phone | Role experience |
| --- | --- | --- |
| Demo Project Manager | `+2348000000002` | Customer / order builder |
| Demo Fleet Owner | `+2348000000003` | Machine owner / partner |
| Demo Operator | `+2348000000010` | Operator (`/partners`) |
| Demo Lowbed Provider | `+2348000000013` | Lowbed provider (`/partners`) |
| Demo PDI Technician | `+2348000000011` | Technician (`/technician`, `/pdi`) |
| Platform Super Admin | `+2348000000001` | Operations command centre (`/ops`) |
| Platform Finance Approver | `+2348000000012` | Operations finance (`/ops/finance`) |

### Numbered rehearsal script

> **Common fallback for any screen:** if a screen does not load, first click **Sign out** and sign in again with the correct persona, then reload. If data is missing, re-run `SEED_DEMO_PERSONAS=true pnpm db:seed` and reload. If an API call fails, check `/health/ready` and that `pnpm dev:api` is still running.

1. **Open the landing page** — `http://localhost:3000/`
   - Click: nothing yet.
   - Appears: Groundline hero, coverage, pricing, the demo banner at the top.
   - If asked "is this real?": "This is the production landing page running in Presentation Mode."
2. **Sign in as the customer** — go to `/login`, click **Demo personas → Demo Project Manager**.
   - Appears: a "Dev code: …" box (no SMS sent).
   - If asked: "In a live build this code arrives by SMS; in Presentation Mode it is shown on screen."
3. **Enter the code → land on the customer dashboard** — `/dashboard`.
   - Appears: role shell with Groundline wordmark, dashboard, and the platform disclaimer.
4. **Start a new mobilisation request** — click **New booking** (or go to `/book`).
5. **Choose your machine** — Step 1 "Machine" — select the synthetic **CAT 320 Excavator (20-ton)**.
6. **Choose your operator** — Step 2 "Operator" — pick a platform operator (e.g. **Musa Ibrahim**) or owner-mandated, per the machine's rule.
7. **Show inspection** — Step 3 "Inspection" — toggle the **pre-delivery inspection (PDI)** step.
8. **Show delivery** — Step 4 "Delivery" — choose the lowbed mobilisation (**ABJ-123-XA**).
9. **Review the final price** — Step 5 "Review your final price".
10. **Call out that the price is a demo/illustrative price** — say: "Rates are indicative for the Abuja pilot and always confirmed on the quote."
11. **Continue to the simulated payment** — proceed into checkout.
    - Appears: **"Demo payment — no money will be charged."**
    - If asked whether money moves: "No. The simulated provider is forced in Presentation Mode."
12. **Demonstrate payment pending** — show the pending state on the checkout.
13. **Demonstrate payment confirmed/success** — complete the simulated payment.
14. **Open the booking confirmation/details** — return to `/dashboard` (booking list) or open the booking's details view. The `/confirm/[token]` route displays a job-confirmation view.
15. **Demonstrate the operator / machine-owner experience** — Sign out, sign in as **Demo Fleet Owner** (`+2348000000003`) → **Partner dashboard** (`/partners`).
16. **Demonstrate the PDI technician experience** — Sign out, sign in as **Demo PDI Technician** (`+2348000000011`) → `/technician`, then `/pdi` (assignments).
17. **Show assignment, checklist, evidence, completion** — open a PDI assignment (`/pdi/[id]`): assignment state, checklist, the **evidence placeholder** (demo asset — no real file), and completion states.
18. **Open the operations command centre** — Sign out, sign in as **Platform Super Admin** (`+2348000000001`) → **Command centre** (`/ops`).
19. **Show the operations views** — `/ops/compliance`, `/ops/pilot`, `/ops/jobs`, `/ops/finance`, `/ops/technicians`, `/ops/flags`, `/ops/observability`, `/ops/config`. (Finance persona `/ops/finance` for dual-control views.)
20. **Point out the banner and the roadmap** — say: "The banner marks this as Presentation Mode. AWS/S3 storage, live KYC uploads, real Paystack payments, and real SMS/WhatsApp/email will be enabled after funding and provider configuration — the integration points already exist."

Fallbacks specific to likely questions:
- "Can you make it send a real SMS / charge a card?" → "Not in Presentation Mode by design; those providers are disabled and clearly labelled."
- "Is that document real?" → "No file is stored; the upload is a synthetic placeholder."
- "Is the operator real?" → "No — every demo persona and record is synthetic (`+2348000000xx`)."

---

## 5. Troubleshooting

### Dependencies

| Symptom | Likely cause | Fix | Confirm |
| --- | --- | --- | --- |
| `pnpm: command not found` | pnpm not installed | `corepack enable` **or** `npm i -g pnpm@12` | `pnpm -v` prints 12.x |
| Node version errors / `engines` warning | Wrong Node | `nvm install 22 && nvm use 22` | `node -v` prints v22.x+ |
| `pnpm install` fails | Network / registry | Re-run `pnpm install`; ensure network access | Install completes with no error |
| Prisma client missing (`@prisma/client did not initialize`) | Client not generated | `pnpm generate` | Command completes; API boots |

### Database

| Symptom | Likely cause | Fix | Confirm |
| --- | --- | --- | --- |
| `pnpm db:start` → address in use on 5433 | Stale embedded cluster | Stop the stale process / Ctrl+C its terminal; re-run `pnpm db:start` | `[dev-db] ready → …` prints |
| DB does not start | `.pgdata` corrupt or locked | Stop any running instance, then re-run `pnpm db:start` | Ready line prints |
| Migration failure | DB not running, or schema drift | Start the DB (§E), then `pnpm db:migrate:deploy` | `pnpm db:migrate:status` → up to date |
| API cannot connect (`P1001`) | `DATABASE_URL` wrong or DB down | Ensure `.env` `DATABASE_URL` port is `5433` and DB is running | `/health/ready` → database `up` |
| Stale local DB process | An old `db:start` still running | Find it with `lsof -i :5433` and stop it | Port free, then restart the DB |
| Seed failure | DB not migrated | Run `pnpm db:migrate:deploy` first, then `SEED_DEMO_PERSONAS=true pnpm db:seed` | Seed logs `[seed] demo personas …` |

### API

| Symptom | Likely cause | Fix | Confirm |
| --- | --- | --- | --- |
| Port 4000 in use | Another API instance running | Stop it (`lsof -i :4000`) or change `API_PORT` + `API_PUBLIC_URL` + `NEXT_PUBLIC_API_URL` consistently | `curl /health` → ok |
| `Invalid environment configuration:` | Bad/§missing value (`DATABASE_URL`, `JWT_SECRET`) | Fix the named variable in root `.env` | API boots without that message |
| `Environment configuration refused to start:` | A production guard tripped (e.g. presentation + production) | Ensure `APP_ENV=local`, `NODE_ENV=development` | API boots |
| API returns 500 | Downstream error (usually DB) | Check `/health/ready` and API logs | Component shows `up` |
| `/health` fails | API not running | Re-run `pnpm dev:api` | `curl /health` → ok |
| Presentation Mode not detected | `APP_MODE` not set to `presentation` | Set `APP_MODE=presentation` in root `.env`; restart API | `/health` → `"appMode":"presentation"` |
| API attempts a disabled provider | Should not happen in Presentation Mode | Confirm `APP_MODE=presentation`; the app forces synthetic adapters | `/health/ready` → storage `demo`, payments `mock`, notifications `console` |

### Web

| Symptom | Likely cause | Fix | Confirm |
| --- | --- | --- | --- |
| Port 3000 in use | Another web server | Stop it (`lsof -i :3000`) or run with `WEB_PORT=3001 pnpm dev:web` | `Ready` prints on the chosen port |
| `NEXT_PUBLIC_API_URL` wrong | Missing/incorrect value | Set `NEXT_PUBLIC_API_URL=http://localhost:4000` in `apps/web/.env.local`; restart web | Network tab shows requests to `:4000` |
| Browser network error | API not running / CORS | Start the API; ensure `CORS_ORIGINS=http://localhost:3000` | Requests succeed (2xx) |
| Unexpected 401 | Not signed in / token cleared | Sign in again via `/login` | You reach a dashboard |
| Blank page | Build/runtime error | Check the web terminal for the error; restart `pnpm dev:web` | Page renders |
| Next.js build/runtime error | Stale `.next` after env change | Restart `pnpm dev:web` (Ctrl+C then re-run) | `Ready` prints |
| Browser cache holds old env values | `NEXT_PUBLIC_*` inlined at start | Hard-refresh (Ctrl+Shift+R) and restart the dev server | Banner/personas render |

### Presentation

| Symptom | Likely cause | Fix | Confirm |
| --- | --- | --- | --- |
| Demo role cannot sign in | Personas not seeded | `SEED_DEMO_PERSONAS=true pnpm db:seed`; then `/login` again | Persona buttons sign in |
| Synthetic data missing | Seed not run | `SEED_DEMO_PERSONAS=true pnpm db:seed` | `/directory` shows demo records |
| Payment simulation does not advance | API/DB error | Check `/health/ready`; retry | Checkout reaches confirmation |
| PDI / ops screen empty | Wrong persona or no assignments | Sign in with the correct persona (`+…0011` for PDI, `+…001` for ops) | Screen shows data or an empty state |
| A real provider credential accidentally detected | A live credential was added | Remove live `PAYSTACK_*` / `TWILIO_*` / `S3_*` values; Presentation Mode ignores them anyway | `/health/ready` shows mock/console/demo |
| Demo-only banner missing | `NEXT_PUBLIC_APP_MODE` not `presentation` for the web | Set it in `apps/web/.env.local`; restart `pnpm dev:web` | Banner appears on every page |

---

## 6. Verification commands after setup

Run these from the repository root. They are the project's official verification commands.

| Command | Services required | Effect | Success looks like | Optional? |
| --- | --- | --- | --- | --- |
| `pnpm db:migrate:status` | Database running | Read-only | `Database schema is up to date!` (15 migrations) | Quick; run before presenting |
| `pnpm smoke` | **API running** | Read-only probes, no data mutation | `5/5 probes passed against http://localhost:4000` | Quick; run before presenting |
| `pnpm verify` | Database running | Runs generate → validate → typecheck → tests → build → bundle guard | Exit 0; web builds **22/22 pages** | Slow — optional; run a day before |

- None of these start or stop your services; `pnpm smoke` **requires** the API to already be running.
- `pnpm verify` is the longest; it does not require the API or web dev server, but it does need the database for the API tests.

**Recommended pre-presentation sequence (short and reliable):**

```bash
# 1. Database running (Terminal 1) and API running (Terminal 2):
pnpm db:migrate:status        # expect "Database schema is up to date!"
pnpm smoke                    # expect "5/5 probes passed"
curl -s http://localhost:4000/health   # expect "appMode":"presentation"
# 2. Open http://localhost:3000 and confirm the banner + one persona sign-in.
```

No production deployment is required.

---

## 7. Shutdown and reset instructions

| What to stop | How | Notes |
| --- | --- | --- |
| Web app | **Ctrl+C** in the web terminal | Terminal 3 |
| API | **Ctrl+C** in the API terminal | Terminal 2; shuts down cleanly |
| Database | **Ctrl+C** in the database terminal | Terminal 1. There is **no** `pnpm db:stop` script (see §12) — Ctrl+C is the supported stop, and the embedded Postgres handles it cleanly |
| Worker / queue | **Nothing to stop** | The worker is embedded in the API process |
| Terminals | Close them after each process prints its shutdown line | Safe once Ctrl+C has been pressed |

- **Preserving demo data for a later rehearsal:** simply leave `./.pgdata` in place. Because the cluster is persistent, your seeded data survives restarts. Next time, just restart `pnpm db:start`, `pnpm dev:api`, `pnpm dev:web`.
- **Reset only if genuinely required:** `pnpm db:reset` is **destructive** (drops and recreates the schema, then re-seeds). It is not needed for a normal rehearsal. If you do run it, re-run `SEED_DEMO_PERSONAS=true pnpm db:seed` afterwards.
- **Do not delete the database directory or the `.env` files.** No step in this runbook requires it.

---

## 8. Final deliverables index

1. **Full runbook:** this document.
2. **Quick start:** [top of this file](#quick-start-minimum-commands).
3. **Full command-by-command setup:** [§C](#c-open-the-repository-and-install-dependencies)–[§H](#h-optional-worker-or-background-process).
4. **Safe Presentation Mode environment examples:** [§D](#d-create-the-local-environment-files).
5. **Exact health checks:** [§F](#f-start-the-api) and [§3](#3-presentation-mode-verification-checklist).
6. **Exact local URLs:** [§A](#a-what-this-runbook-starts).
7. **Demo-role / demo-login instructions:** [§4](#4-rehearsal-flow-for-the-presentation).
8. **Numbered rehearsal script:** [§4](#4-rehearsal-flow-for-the-presentation).
9. **Troubleshooting:** [§5](#5-troubleshooting).
10. **Verification checklist:** [§3](#3-presentation-mode-verification-checklist) and [§6](#6-verification-commands-after-setup).
11. **Shutdown instructions:** [§7](#7-shutdown-and-reset-instructions).
12. **Unresolved blockers:** below.

---

## 12. Unresolved repository-specific blockers

These are documentation/configuration gaps found during the audit. None of them blocks the presentation; each has a supported workaround.

1. **`pnpm dev` does not exist.** `docs/operations/presentation-mode.md` shows `pnpm dev`, but the root `package.json` has **no `dev` script**. Use **two terminals** (`pnpm dev:api` and `pnpm dev:web`) as in this runbook.
2. **`pnpm db:stop` does not exist.** The root maps `db:stop` to `@abuja/db db:stop`, but the DB workspace has no such script, and the README references it — the command fails. **Stop the database with Ctrl+C** in the `pnpm db:start` terminal.
3. **README references `pnpm db:status`.** The real script is `pnpm db:migrate:status`.
4. **The web app does not read the root `.env`.** Next.js only reads `apps/web/.env.local` (or shell-exported vars). Client-visible `NEXT_PUBLIC_*` values must live there — this is why the runbook adds `apps/web/.env.local` rather than relying on the root `.env`.
5. **The root `.env` does not currently contain `APP_MODE`.** It must be added (value exactly `presentation`) or the API stays in `standard` mode. Same for `NEXT_PUBLIC_APP_MODE` on the web side.
6. **No `.nvmrc`.** Node is pinned only by `engines` (`>=22`); verify `node -v` manually.
7. **`pnpm smoke` requires a running API.** It is not a standalone command; start the API first.
8. **`pnpm verify` is slow and requires the database.** Run it well before the presentation, not at showtime.

---

*End of runbook.*
