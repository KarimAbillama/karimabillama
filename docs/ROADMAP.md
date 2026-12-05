# Roadmap and backlog

Full module list and build order: `docs/ERP_SCOPE.md`. Order will be adjusted after discovery answers (`docs/DISCOVERY.md`). We build one tested vertical
slice at a time. Menu items only appear for modules that work.

## Phase 0 — Discovery and foundation ✅ (pending EDGE answers)

- [x] Repository, local dev environment (Docker Postgres), migrations, seed, CI-ready test commands
- [x] Requirements, assumptions, architecture choice, data model, permissions, roadmap
- [ ] EDGE answers the 10 discovery questions; assumptions confirmed or changed
- [ ] Real forms/registers reviewed; numbering formats and cost codes agreed
- [ ] Hosting decision and budget (Q9)

## Phase 1 — Operational MVP

**Slice 1: procurement to stock to report** ✅ built and tested

login → authorised project → material request → approval → PO → partial receipt → stock issue →
project report, plus transfers, reservations, stock card, action dashboard, CSV exports and audit trail.

**Slice 2: project control** ✅ built and tested (October 2026, after EDGE said procurement/stock is about 20% of their concern)

- Owner's overview of all projects: programme, approvals, site, safety and materials, rated red/amber/green, worst first
- Submittals, samples and mock-ups register: revisions, consultant codes per project, ball-in-court, overdue days,
  "needed on site by" date; ordering blocked until the material's submittal is approved
- Daily site reports on a phone: manpower by trade and subcontractor, work done, delays with cause, inspections,
  safety; PM review; reminders for missing reports
- Weekly progress updates (planned vs actual %, forecast finish, risks)

**Slice 3: RFIs and drawing register** ✅ built and tested (scenarios 7 and 9)

**Slice 4: contract, BOQ and programme** ✅ built and tested (November 2026)

- Contract register with bonds/guarantees/insurances and expiry warnings
- Contract BOQ imported from Excel, confirmed and locked; quantities done to date measured on site; value of work done
- Cost budget per cost code vs purchase commitments
- Programme baseline from Primavera P6 (XER or Excel activity list); site progress per activity replaces the Excel
  tracker; S-curve, days behind, forecast finish, look-aheads; owner overview uses it

**Version 2: coordination first** ✅ built and tested (December 2026, after EDGE named alignment and transparency
between design, site and office as the priority; version 1 is commit 6aa17e2, see `docs/VERSIONS.md`)

- Files and photos stored on EDGE's server; drawing distribution with receipts; current drawings on the phone
- Site queries with one owner and a due date, escalation to RFIs; meetings with locked minutes and owned actions
- Coordination board (who holds what, late first), "Waiting on you" list, coordination rating on the overview
- Email alerts and morning summary through EDGE's mail server; WhatsApp share links; two-step sign-in
- Ubuntu Server installer alongside the Windows one; backups include stored files

**Version 3: new interface** ✅ built and tested (December 2026, after EDGE found the interface too complicated)

- Project-first: Today, Projects, one workspace per project with tabs (Overview, Drawings, Queries & RFIs,
  Submittals, Meetings, Programme, Site diary, Materials, Money), shown per role
- Search everything by number or words (Ctrl+K), "+ New" menu, avatars for owners, clean modern look
- Phones: bottom tab bar (Today, Projects, ＋, Search, Me) with a create sheet

**Version 3.1: UX after the leading construction platforms** ✅ built and tested (December 2026)

- Project overview: progress drawn large (done vs plan, days behind, forecast finish) and "Your next step"
- Health cards and "Needs attention" lines open the right tab; counts read in plain English ("1 RFI", "3 RFIs")
- "How fast we respond": site query answer times, drawing receipts and actions on time, last 30 days (A-59)
- "Latest on this project": who did what in the last two weeks
- Today: one main button per role, four-number summary, long lists folded
- Screens load on demand: the first download is about a third smaller, which helps on site mobile data

**Deployment on EDGE's Windows Server** ✅ installer, Windows service, HTTPS, nightly backups, restore test,
CSV import of EDGE's own data, temporary passwords with forced change

Next slices, in proposed order (reordered after EDGE's answers):

0. **Variations and money**: site instructions and CVIs, variation requests and approved VOs (as BOQ changes),
   monthly payment applications built from the measured BOQ quantities, certificates, retention, advance recovery,
   cash in vs cash out, cost vs budget per project. Then **subcontractor control**: packages, progress claims,
   certification, back-charges.

1. **Admin screens.** Create and deactivate users, assign roles and projects, edit approval rules and
   masters (items, suppliers, locations, cost codes) in the UI. Add a CSV import with preview,
   validation, duplicate detection and owner sign-off for opening stock and masters.
2. **Daily site report, part 2.** Photos (needs private file storage), equipment, deliveries prefilled
   from receipts, PDF export, weekly client report generated from the dailies.
3. **Basic attendance.** Foreman crew entry on mobile, no overlapping timesheets, approval lock,
   controlled corrections (scenario 6). No payroll calculation.
5. **Stock completeness.** Return to supplier for rejected goods, issue returns, stock counts with
   variance approval, emergency issue override with audit reason, PO amendments after receipt.
6. **Production hardening.** MFA or Microsoft 365 SSO for privileged users, security headers/CSP,
   staging environment, automated backups and restore drill, monitoring. Then UAT with EDGE staff.

## Phase 2 — Execution control

- Supplier RFQs, quotation comparison (compliance, landed cost, lead time, past performance), award approval
- Supplier invoices: line-level three-way match with tolerances, exception queue, duplicate invoice
  reference detection, credit notes, payment status export (scenario 4)
- Document control: drawing register with revisions/supersession (scenario 9), submittals with
  configurable consultant codes, transmittals, correspondence
- Procurement blocked by unapproved submittals; required-on-site / latest-order-date from schedule
- QA/QC (ITPs, inspection requests, NCRs, quarantine release), HSE (incidents restricted, permits, toolbox talks)
- Schedule: WBS, activities, dependencies (clearly stated subset), baselines, 2- and 6-week look-aheads,
  constraints register, CSV/Excel interchange (no native P6/MSP claims without verified support)
- Equipment and tools register; manpower planning; approval delegation and escalation; notifications

## Phase 3 — CRM and commercial

- Companies/contacts CRM, opportunities, bid/no-bid, versioned estimates and BOQs (markup vs margin)
- Award → project with preserved quotation, BOQ and budget
- Budgets by cost code, variations (pending excluded from approved revenue, scenario 8), subcontract
  packages and certification, client applications and certificates, retention, cash forecast
- Accounting and payroll exports with reconciliation reports

## Phase 4 — Integrations and extensions

- Agreed integrations (accounting, email, document storage), validated payroll/accounting extensions
- External portals (client, consultant, subcontractor, supplier)
- Offline drafts with visible sync status and conflict resolution (scenario 12)
- Optional AI assistance (draft or summarise only, human-verified, approved configuration)

## Known limitations of the current build

- Reports are "as at now" only. There are no historical cut-offs yet.
- Admin changes (users, roles, rules) are made through seed/import scripts, not UI screens.
- No file attachments yet. Delivery note photos come with the file storage slice.
- Transfers of *reserved* stock are supported by the API (`mrLineId`). The transfer screen only
  moves free stock.
- One role set per user across all their projects (A-17).
- English only. The layout is RTL-ready but not translated.
- Not production-ready: user acceptance testing, MFA and the hosting decision are outstanding.
