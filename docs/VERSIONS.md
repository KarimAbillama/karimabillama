# Versions

Each version is kept in the git history of the branch; nothing is deleted.

| Version | Commit | Date | Focus | Preview | Scope / plan |
|---|---|---|---|---|---|
| 1 | `6aa17e2` | 2026-11-23 | Procurement and stock, project control (overview, submittals, daily reports, RFIs, drawings), contract, BOQ, P6 programme | https://claude.ai/artifact/CwJN6MMujT3cKknHaZ3MtF | https://claude.ai/artifact/8yTAPepcC1QEyG2AwMoTkr |
| 2 | `7cc7279` | 2026-12-05 | Coordination between design, site and office: drawing receipts, site queries, meetings and actions, coordination board, alerts, two-step sign-in, Ubuntu server | https://claude.ai/artifact/HtwDnHtKWSTdr8Aur5Rizn | https://claude.ai/artifact/LNVcNeup66SoaT1rgpnTuM |
| 3 | `cf0b9a0` | 2026-12-05 | New interface: project-first navigation (Today, Projects with one workspace per project), search (Ctrl+K), "+ New" menu, phone tab bar, clean modern look. Same data and rules as version 2 | https://claude.ai/artifact/JpfdAxBXkchhqg8oFASDtJ | https://claude.ai/artifact/LNVcNeup66SoaT1rgpnTuM |
| 3.1 | `f0a5147` | 2026-12-05 | UX after the leading construction platforms (reference: https://claude.ai/artifact/B3wAvnN8pBZ1BR55FwyepY): project overview opens with progress drawn large and "Your next step"; health cards and "Needs attention" lines open the right tab; "How fast we respond" (answer times, last 30 days); "Latest on this project" activity feed; Today with one main button and a four-number summary; screens load on demand (start-up download about a third smaller) | https://claude.ai/artifact/2pk1BMGcz1hqBBxGheDvLU | https://claude.ai/artifact/LNVcNeup66SoaT1rgpnTuM |
| 3.2 | this branch | 2026-12-05 | Blue colours only, as EDGE asked: buttons, links, progress bars, logo, avatars and text in shades of blue; no orange and no black. Red, amber and green stay only as small status signals (late, watch, on track). Nothing else changed | https://claude.ai/artifact/Ros1mmg3bASNZ8Ge48WTyf | https://claude.ai/artifact/LNVcNeup66SoaT1rgpnTuM |

To look at version 1 exactly as it was: `git checkout 6aa17e2` (a local tag `v1.0` points to it).
Version 2 only adds tables and screens; a database from version 1 upgrades in place with `edge migrate`.
Version 3 changes only the interface (and adds search); no database change.
Version 3.1 adds one read-only endpoint (`/api/projects/:id/pulse`); no database change.
