# EDGE SCM — Construction CRM & ERP

A connected operations system for EDGE SCM Building Contracting (Dubai). Information is entered
once and reused: a project, supplier, item or cost code is one record shared by every workflow.

> **Status: Phase 1, first working slice. Local prototype on synthetic demo data.**
> It is **not production-ready**: user acceptance testing with EDGE staff, MFA/SSO and the hosting
> decision are still open. See `docs/ROADMAP.md`.

## What works today

**Version 3 interface.** Start on **Today** (what is waiting on you), open **Projects** and work inside one
project workspace with tabs; search anything with Ctrl+K; create with **+ New** (or ＋ on the phone tab bar).
Version 3.1: each project overview opens with progress, your next step, response times and the latest activity.

**Version 2: coordination between design, site and office** (version 1 is kept: see `docs/VERSIONS.md`)

- **Drawings that reach site.** A revision's PDF is stored on EDGE's server and sent to named people and
  subcontractor contacts; each confirms receipt and withdrawal of old copies. Site phones show only the
  current set, with new revisions flagged.
- **Site queries.** Asked from the phone with photos, to one person, with a due date (urgent: next working
  day). Answered, sent back or closed in the system; one click turns a query into an RFI to the consultant.
- **Meetings and actions.** Minutes are written in the system and locked when issued; every action has one
  owner and a due date.
- **Coordination board.** Every open item on a project (queries, actions, drawing receipts, RFIs, submittals)
  grouped by who holds it, late first. Each person's "Waiting on you" list; a coordination rating on the
  owner's overview.
- **Alerts.** Emails through EDGE's own mail server (assignment + morning summary), WhatsApp share links,
  two-step sign-in with an authenticator app so phones can reach the office server safely.

**Project control (for the owner and project managers)**

- **All projects at a glance.** The owner's start page rates every project red, amber or green on
  programme, approvals, site, safety and materials, worst first, and lists exactly what needs attention.
- **Submittals, samples and mock-ups.** One register with every revision, the consultant's code and
  comments, who holds it now, how many days it has been with the consultant and when the reply is due.
  Each consultant's own codes are set per project. A material cannot be ordered until its submittal is
  approved.
- **RFIs.** Raise on site, review internally, issue to the consultant, record the answer, close.
  Every step is kept; overdue RFIs show who must act and what site work they hold up. The consultant's
  answer never closes an RFI or approves a variation by itself.
- **Drawing register.** Every revision kept; the current construction revision is highlighted and
  RFIs warn when they point to a superseded revision.
- **Daily site reports from a phone.** People per trade and subcontractor, work done, what held work up
  and why, inspections, safety. The PM accepts or returns them; missing reports are flagged.
- **Programme and progress (from Primavera P6).** The planner imports the baseline from P6 (XER file or
  an Excel activity list). Site engineers record % complete, actual start and actual finish per activity
  in the system instead of a separate Excel. The page shows planned vs actual %, days ahead or behind,
  forecast finish against the contract date, an S-curve, late and behind activities, and 2- and 6-week
  look-aheads. The progress sheet exports to Excel for the planner to update P6 and can be imported back.
  A revised baseline (for example after an extension of time) keeps all recorded progress.
- **Weekly progress.** For projects without a P6 baseline: planned vs actual %, forecast finish and risks, entered by the PM.

**Commercial**

- **Contract register.** Terms as signed: form of contract, dates, value, retention and its limit, advance,
  delay damages and cap, defects liability, payment days. Bonds, guarantees and insurances with expiry
  warnings on the contract page and the owner's overview.
- **Contract BOQ.** Imported from Excel (saved as CSV) with every problem listed by row; a draft can be
  re-imported, and once confirmed the BOQ is locked (changes will go through variations).
- **Quantities done on site.** Site engineers record the quantity done to date on each BOQ item (they do
  not see rates); the QS and management see the value of work done by item, bill and project.
- **Cost budget** per cost code against purchase commitments.

**Materials (procurement and stock)**

The full **site-to-stock-to-cost** journey, with real database records, permissions and tests:

1. **Sign in.** Each person only sees the projects they are assigned to. Supplier prices and costs
   are hidden from roles that should not see them, such as site engineers, foremen and storekeepers.
2. **Material request.** A site engineer requests materials for a site, a cost code and a
   required date, then submits it.
3. **Approval.** The project manager approves or rejects it (a reason is required to reject).
   Nobody can approve their own request. Larger POs need more approval steps.
4. **Reserve or order.** Stores reserve available stock for the request. Procurement raises a
   purchase order for the shortage, and the system blocks ordering more than was requested.
5. **Receive.** The site records a partial delivery against the PO, including rejected items and
   the reason (for example, 50 delivered, 5 cracked). Accepted stock is automatically held for the
   request. Rejected stock is kept separate. The outstanding balance stays open on the PO.
6. **Issue.** Stores issue material to the crew, only against approved requests and only from
   usable stock. That charges the project's cost code.
7. **Transfer.** Stock sent between the warehouse and sites shows as "in transit" until received.
   Shortages become a discrepancy that must be resolved.
8. **Report.** The project report shows committed, received, issued and site-store values. Every
   figure drills down to its documents and exports to CSV. Anything not tracked yet (invoices,
   payments, labour, budget) is shown as **"Not tracked yet"**, never as zero.
9. **"Needs attention" home page.** It lists approvals waiting for you, late deliveries, uncovered
   requests, transfers to receive and low stock, each with its owner and due date.

Every posting is recorded in an append-only stock ledger and audit trail. Mistakes are corrected
by new entries, never by editing history.

Screenshots from the automated browser test are in `docs/screenshots/`.

## Documents

| File | What it is |
|---|---|
| `docs/DISCOVERY.md` | **10 questions for EDGE** and the recommended MVP boundary |
| `docs/ASSUMPTIONS.md` | Every default we chose while waiting for answers, and who should confirm it |
| `docs/REQUIREMENTS.md` | Requirements traced to the brief, plus acceptance-scenario status |
| `docs/ARCHITECTURE.md` | Build-vs-ERP decision, technology, cost recognition, security, backups |
| `docs/DATA_MODEL.md` | Entity relationship diagram and tables |
| `docs/PERMISSIONS.md` | Role × permission matrix and separation of duties |
| `docs/ROADMAP.md` | Phases, next slices, known limitations |
| `docs/THIRD_PARTY.md` | Licences and running-cost assumptions |
| `docs/PRODUCT_BRIEF.md` | The original product brief |

## Clickable preview (one web page)

`npm run build:preview` creates `dist/edge-scm-preview.html`, a single page that runs the real
screens against an in-browser stand-in for the server (`preview/mockServer.ts`). It uses invented
data, forgets everything on reload, and is for showing the app only. The tested business logic is
the server.

## Offline demo for Windows (no installs)

`npm run build:offline` creates `dist/EDGE-SCM-Offline-Windows.zip`. The zip contains Node.js,
the app and an embedded PostgreSQL database (PGlite, compiled to WebAssembly). To use it:

1. Unzip it.
2. Double-click **Start EDGE SCM**. The browser opens at <http://localhost:5173>.

It loads the synthetic demo data and only listens on that computer. Your changes are kept in the
`data` folder next to it; delete the folder to start again. It is a demo only: no backups, no
HTTPS, not for real EDGE data. `npm run build:offline -- linux` builds the same package for Linux
(using the system `node`) for testing.

## Run it on your computer (developer setup)

You need **Node.js 22** and **Docker Desktop**, or any PostgreSQL 16 server.

```bash
# 1. Install
npm install
cp .env.example .env            # adjust if your database is elsewhere

# 2. Start the database (creates edge_dev and edge_test)
docker compose up -d

# 3. Create tables and load the synthetic demo data
npm run db:migrate
npm run db:seed

# 4. Start the app
npm run dev
```

Open <http://localhost:5173>. All demo users share the password **`Demo@2026!`** (demo only).

| Sign in as | Role | Try this |
|---|---|---|
| `director@demo.edge.test` | Director | Starts on the overview of all projects |
| `dc@demo.edge.test` | Document controller, all three projects | Submittals: resubmit, record the consultant's response |
| `engineer.marina@demo.edge.test` | Site engineer, project DEMO-101 | Write the daily report, raise a material request, receive a delivery |
| `pm.marina@demo.edge.test` | Project manager, DEMO-101 | Approve requests and POs, view the project report |
| `procurement@demo.edge.test` | Procurement officer, all projects | "Order shortage" from an approved request |
| `stores@demo.edge.test` | Storekeeper | Reserve stock, issue to crews, transfers |
| `ops@demo.edge.test` | Operations manager | Second-level PO approval, resolve transfer discrepancies |
| `foreman.marina@demo.edge.test` | Foreman | Requests only; no prices, no POs |
| `engineer.villa@demo.edge.test` | Site engineer, DEMO-102 | Cannot see DEMO-101 at all |
| `admin@demo.edge.test`, `qs@…`, `accounts@…`, `viewer@…` | Other roles | |

All companies, people, projects and figures in the demo are **invented**.

To start the database again from scratch (development only): `npm run db:reset`.

## Tests

```bash
npm test             # integration tests on a throwaway database (TEST_DATABASE_URL, name must contain "test")
TEST_DATABASE_URL=pglite npm test   # same tests on an in-memory embedded database, no server needed
npm run build        # type-check and build the web app
npx playwright install chromium   # once per machine
npm run test:e2e     # full browser journey on desktop and phone sizes; writes docs/screenshots/
```

The tests cover acceptance scenarios 1, 2, 3, 5 and 10, the revision part of 8, approvals, unit
conversions, CSV safety, rate limiting, account lockout and the ledger's append-only guard.
Scenario 11 (restore) is checked with the backup scripts below.

## Backup and restore

```bash
scripts/backup.sh                       # writes backups/edge-<Dubai timestamp>.dump + checksum
scripts/restore.sh backups/edge-….dump postgres://…/empty_db   # restore into an EMPTY database + integrity checks
```

The restore check confirms the following:

- ledger totals match the balances
- the append-only guards are present
- all foreign keys are valid
- users keep their roles and project memberships

Agree recovery targets and schedule automated backups before any production use.

## Installing on EDGE's own server (Ubuntu recommended, or Windows)

Ubuntu Server 24.04: `npm run build:server -- ubuntu` makes `dist/EDGE-SCM-Server-Ubuntu.tar.gz` (with its own
Node.js); on the server `sudo ./install.sh`. See `deploy/linux/README-SERVER-LINUX.txt`.

### Windows Server

`npm run build:server` creates `dist/EDGE-SCM-Server-Windows.zip`. It contains Node.js, the app,
a Windows service wrapper, the installer and backup scripts, and CSV templates for loading EDGE's
own data. Full steps for IT are in `deploy/windows/README-SERVER.txt`. In short:

1. Install PostgreSQL 16 for Windows, unzip the package to `C:\EDGE-SCM`.
2. Run `install.ps1` as administrator: creates the database, HTTPS certificate (company .pfx or
   self-signed for testing), the "EDGE SCM" Windows service, the firewall rule and a nightly backup.
3. `edge.cmd create-admin`, then fill the templates and `edge.cmd import templates`.
4. Staff sign in with a temporary password and must choose their own.

Access from sites: through the office VPN (recommended until two-step sign-in exists). Nothing is
sent to any outside cloud service. `npm run build:server -- linux` builds the same program for
testing on Linux.

## Changing the database

1. Edit `server/db/schema.ts`.
2. Run `npm run db:generate` to create a new SQL migration in `server/db/migrations/`.
3. Review the SQL, then run `npm run db:migrate`.

Commit the migration together with the code change.
