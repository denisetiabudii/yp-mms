# PRD v1.0 compliance audit — Production (2026-12-06)

Audit only. No implementation, database, test data or existing documentation was modified; this file is the only artefact created.
Basis: Production code at the working tree (uncommitted since `b3207cf`), preview database `lilwtmuciqsaftoysama` with 37 applied migrations, and the original PRD v1.0 text (sections 1–21). Documentation was **not** accepted as evidence.

**Status:** FI = Fully Implemented · PI = Partially Implemented · NI = Not Implemented · UV = Unable to Verify.
**Evidence tags:** [C] code inspection · [DB] read-only queries on the preview database · [T] automated tests (851 Vitest, 85 real-PostgreSQL concurrency cases, all passing) · [B] Production browser checks made in this audit (Demo off, 8 test accounts, 3 viewports) · [P] browser/database checks made earlier in this engagement.
**Priority:** P0 release blocker · P1 high · P2 medium · P3 low.

## 0. Implementation update (2026-12-06, after the compliance work)

The matrix in section A below is the **original audit baseline** and is left unchanged for traceability. This section records what changed.

**Updated counts (about 164 rows):** Fully implemented **137** (was 107) · Partially implemented **15** (was 35) · Not implemented **8** (was 17) · Unable to verify **4** (was 5: scalability now measured; the remaining four are hosting/Vercel, assumptions, management decisions, and Phase 0, which are not inspectable from code).

| Requirement | Was | Now | Implementation and verification evidence |
|---|---|---|---|
| Attachments, private storage, signed URLs (FR-007, FR-010, 8.1, 8.2, §9 privacy, §11 storage, §12 attachments, §15.2, Phase 2/3, §18 #10) | NI/PI | FI | M38 `attachments`: private bucket, `attachments` table, authority/limit/type checks, soft delete, audit without titles; app panel on minutes and tasks. 6 DB tests; live check against real Storage: notetaker uploads, outsider/Super Admin/CEO/bad prefix denied, signed download content matches, public URL 400, removal audited; browser upload verified. Limits (10 MB; pdf, images, office, txt) are an **assumption** pending owner decision N6, editable by the Super Admin. |
| Indexed search + server pagination (FR-012, §3.3 traceability, §3.2) | PI/NI | FI | M39 `meeting_search` + trigram index + `search_meetings` (RLS of the caller; draft minutes not indexed). 6 DB tests; production archive is server-rendered with GET filters and page links; 28/28 meetings indexed (health). Hostile URL parameters are discarded. |
| Minute templates per type (FR-019) | NI | FI | M40 `minute_template` for the five PRD types, Super Admin editor, editor placeholders/hint and outline prefilled only into never-saved minutes. 5 DB + unit tests; verified in browser. |
| PRD entities (§12): organizations/units/departments/divisions, meeting_decisions, approvals, action_assignees | NI/PI | FI | M40 `security_invoker` views (RLS preserved; a confidential meeting's decisions/approvals stay hidden). roles/permissions/role_permissions: read-only dictionary seeded from the real matrix, page `/users/roles`; **PI**: no role editor by design (authority is structural and the Super Admin boundary is preserved). |
| Scheduled notifications (FR-014, §16.1 reminder/near-deadline/overdue) | PI | FI | M41 `notify_due()` in the minute-by-minute pg_cron job: reminders, near-deadline, overdue, decision-without-follow-up; once per recipient and object, no meeting titles. 4 DB tests; live: the scheduler wrote the real "deadline" notice for a new task at its next run and the Realtime banner reached the open browser in 1 s. E-mail remains out (decision #8). |
| Rule 10.6 monitoring | PI | PI | Kept non-blocking (Demo parity; owner decision PD-1 still open). New: scheduler notifies leader and notetaker when approved minutes carry decisions that need follow-up and have none. **Conflict reported, not changed.** |
| Dashboard: custom date range, "complete minutes" (14.1, 14.3) | PI | FI | Range filter and separate complete-minutes indicator (`isMinuteComplete`, same rule as submit-for-review); unit tests. |
| Follow-up tabs (§13); adoption KPI (§3.3); revision history in print (8.1, FR-015) | PI | FI | "Tugas unit" tab; "Adopsi Pengguna" card; version table in the minute print; attachments list prints. |
| Recharts, Zod, React Hook Form (§11, PD-12) | NI | Recharts FI; Zod/RHF PI | Recharts replaces the hand-built bars (3 charts verified). Zod validates every new server action boundary (`lib/schemas.ts`, 4 tests) and the attachment-limits form uses React Hook Form + Zod; the remaining legacy forms keep their existing validation (documented risk of migrating the large meeting form). |
| Production never silently shows prototype data | PI (difference) | FI | `getMeetingQueries`, new-meeting and participants pages now redirect to `/modul-belum-tersedia`; a test forbids any production import of the dummy source. |
| Accessibility (§9) | PI | PI (greatly improved) | Distinct page titles (17); 24 px minimum targets; axe-core scan across 17 pages x 2 viewports: from 6 rule types / 689 nodes to **0 violations** on the final build (17 pages x 2 viewports). No manual screen-reader test or real-device test. |
| Maintainability (§9, §11.1) | PI | PI | `.env.local.example`, `.mcp.json` ignored, CI workflow `.github/workflows/ci.yml`, Super Admin "Kesehatan Sistem" page + `system_health()` (M42). Environment separation (dev/staging/prod) still needs hosting decisions. |
| Scalability (§9) | UV | PI | Measured at 10,000 meetings in a throwaway PostgreSQL 17 container: found and fixed a per-row RLS cost (M43). Before: full scan 40 s (manager) / 90 s (staff); after: 0.27-0.30 s for manager, staff and CEO, indexed search under 1 s, 500 meetings with children in 25-38 ms. Equivalence proven (624 user-meeting pairs, 88 live comparisons, 0 differences). PI because action and notification policies still use the per-row pattern, and no concurrency/load test on real hosting was run. |
| Verification of "unable to verify" items | UV | see below | Secret key / signed audit context: verified with the project's configuration (health page "Baik"). Scalability: see result below. |

**Still open (cannot be resolved by code):** management decisions in §20.2; hosting, domain and Vercel terms; backup plan and restore drill; e-mail/Calendar/WhatsApp/AI; team/committee level (PD-9, optional); auditor role (PD-13); PD-1 timing of the follow-up rule; Vercel variable verification (the health page now makes it a one-minute check after deployment); work is uncommitted (no commit without authorisation).

**Dev-tooling audit note:** `npm audit` reports 14 findings (3 critical) in test tooling (vitest, tinypool, cross-spawn), none in shipped code or in the newly added libraries; recommend upgrading vitest.

## 0b. Update 2026-12-07 (owner decisions; code done, migrations M44–M46 awaiting approval to apply)

Details and how each works: `docs/production/OWNER_DECISIONS_2026-12-07.md`. The matrix rows below are superseded where listed here.

| Row | Was | Now | Evidence |
|---|---|---|---|
| §10 r6 decision needs ≥1 action | PI | FI (enforced at approval) | Trigger `meeting_minutes_follow_up_guard` (M45); Demo `reviewMinute`; `tests/db/prd-business-rules.test.ts`, `tests/unit/demo-prd-alignment.test.ts` |
| §5 Super Admin content access by assignment | PI | FI | Read-only access to meetings explicitly shared by a manager (M45, `/shared-meetings`) |
| §13 Audit Log for admin/auditor | PI | FI | Auditor designation `audit_viewers`, `admin_set_auditor`, export allowed (M45); users page panel |
| §6 Team/committee (optional) | NI | FI | `teams`, `team_members` (M46), Organisation page, meeting form "Tambah dari tim" |
| §9 Performance (lists) | PI | FI | Task/notification RLS hoisted (M44); lists windowed in the database (12 months + upcoming, ≤1,000 rows), Archive paginated |
| §11 Zod / React Hook Form | PI | PI (mostly) | Zod is the single rule for meeting and task inputs; RHF on new forms; two large legacy forms keep shared per-field validation |
| §9 Accessibility | PI | FI (automated) | Keyboard sweep 19 pages + Escape/focus return; axe 0 violations; manual screen-reader test still required |
| §16 E-mail / Calendar / WhatsApp / AI | NI | PI (code ready, env-gated) | `src/lib/integrations/*`; .ics + Google Calendar + WhatsApp links work without credentials; test draft `docs/production/INTEGRATIONS_TEST_DRAFT.md` |
| RLS behaviour on every table | — | FI | `tests/db/rls-all-tables.test.ts` (found and fixed: role catalog readable without a valid session, M46) |

Still open: domain/hosting (client, after the owner declares readiness), database choice for production (MySQL would require rebuilding authorisation), backup workflow and restore drill (needs client secrets), manual screen-reader test, live credentials for integrations.

## A. Compliance matrix

### §1–§4 Summary, background, vision, scope

| Ref | Requirement | Status | Implementation and evidence | Gap → action |
|---|---|---|---|---|
| 1 | Multi-unit platform, dynamic structure, five initial units | FI | `org_nodes` (grup/unit/departemen/divisi) edited in `/organization`; the five PRD units are seeded [DB]; no unit is hard-coded [C] | Real departments/positions still to be supplied by management (6 departments today) — P2 |
| 1 | Principle: every action decision has PIC, deadline, status and completion evidence | PI | PIC/deadline/status enforced by `action_create`/`action_progress` [C][T]; evidence is a text/link only; a decision needing action can be approved without an action item (see §10 r6) | Enforce or formally waive; add file evidence — P1 |
| 3.2 | Six goals (one system, standard process, accountability, leadership dashboard, searchable audited archive, confidentiality) | PI | All present except "easily searchable": archive search is client-side over loaded rows, no database index [C] | See FR-012 — P2 |
| 3.3 | KPI: user adoption | PI | `/users` shows invited/active counts only [C]; no adoption percentage | Add KPI card — P3 |
| 3.3 | KPI: minute completeness ≥90% | FI | Dashboard "Indikator Kelengkapan" [C][B] | — |
| 3.3 | KPI: decisions with PIC 100% | FI | Dashboard PIC-coverage indicator [C] | — |
| 3.3 | KPI: on-time follow-up ≥80% | FI | `onTimeRate` per PRD 14.3 [C][T] | — |
| 3.3 | KPI: traceability — 100% of stored data indexed for search | NI | No full-text/trigram/GIN index exists [DB]; search filters loaded rows in the browser | Database search with indexes — P2 |
| 4.1 | Org master, users, authentication, access rights | FI | [C][T][B] | — |
| 4.1 | Meetings, participants, attendance, leader, notetaker, minutes, decisions, action items, review/approval, dashboard, archive, reports, audit log | FI | Each is database-backed with server-side authorisation [C][T][P] | — |
| 4.1 | PIC, deadline, priority and **completion evidence** | PI | Evidence is free text or a URL (`action_updates.evidence`) [DB][C]; no upload | Attachments module — P1 |
| 4.1 | Basic notifications in-app and/or e-mail | PI | In-app: 138 rows, 9 kinds [DB]; no e-mail for meetings/tasks (Auth e-mails for invite/reset only) | Decide PRD §20.2 #8; e-mail — P2 |
| 4.2 | Out-of-scope items stay out (transcription, gen-AI, WhatsApp, video, e-signature, ERP, native apps) | FI | None implemented [C] | — |

### §5–§6 Users, access, organisation

| Ref | Requirement | Status | Implementation and evidence | Gap → action |
|---|---|---|---|---|
| 5 | RBAC combined with organisation/unit/department/meeting scope | FI | Enum role + `user_assignments` scope + per-meeting rules in `can_view_meeting`/`can_manage_*` [C][T] | — |
| 5 | Super Admin: configuration, master data, users, roles, audit; meeting content per policy/special assignment | PI | Administration + audit only; **no** meeting-content access at all, by owner decision [C][B] (`/meetings…` returns 403) | Difference from PRD wording; confirm policy (open decision #1) — P2 |
| 5 | CEO: cross-unit dashboard and group reports, meetings by authority/invitation, decisions summary | FI | Dashboard/reports/archive scoped by RLS; Rahasia not opened [B][T][P] | — |
| 5 | Direktur/Mudir: manage meetings in own unit, unit reports, approve minutes per flow | FI | [B][T] (creates meetings, reports 200, approvals 200) | — |
| 5 | Manager | FI | [B][T] | — |
| 5 | Kepala Divisi/Koordinator | FI | Same scope rules; in this data set the account has no meetings in scope (dashboard shows zeros) [B] | Seed realistic division data for UAT — P3 |
| 5 | Notulis: create/update drafts for assigned meetings, submit for review | FI | `minute_save_draft`/`minute_submit`, notetaker-only [T][P] | — |
| 5 | Staff: view invited meetings, own attendance, own tasks, update progress | FI | [B][T] (cannot create meetings or open reports — navigates away) | — |
| 5 | Pimpinan Rapat: lead, validate, request revision, approve | FI | `minute_review` by leader [T][P] | — |
| 5.1 | Default deny; per-unit/invitation visibility; Rahasia only with explicit permission; CEO does not auto-open Rahasia; role/scope changes audited | FI | 34/34 public tables have RLS [DB]; `meetings-rls`, `meeting-access`, `remediation` tests; cross-unit isolation checked for all 8 roles on URLs, lists and search [T][P]; role changes audited with actor/target [P] | — |
| 6 | Dynamic structure, nothing hard-coded | FI | [C][DB] | — |
| 6 | Levels group → unit → department → division | FI | `org_nodes.kind` [DB] | — |
| 6 | Position ≠ application role | FI | `positions` separate from `profiles.role` [DB] | — |
| 6 | Team/committee level (optional) | NI | No such kind [DB] | Optional; P3 |
| 6 | Multiple assignments per user via assignment table, with history | FI | `user_assignments`, `user_assignment_history` [DB][T] | — |

### §7 Business flow

| Stage | Status | Evidence | Gap |
|---|---|---|---|
| Planning (unit, type, time, place/link, participants, leader, notetaker, agenda, classification) | FI | `meeting_create`/`meeting_save`, form validation and server mapping [T][B] | — |
| Invitation (stored participants, notification, confirm attendance) | FI | In-app notification + own-attendance control [T] | E-mail absent (see FR-014) |
| Conduct (leader leads, notetaker records per agenda) | FI | Meeting status dijadwalkan→berlangsung→selesai; minute per agenda [T] | — |
| Minute drafting (save draft, complete roster, submit) | FI | [T][P] | — |
| Review and approval (approve/return; every version and comment kept) | FI | `minute_versions` (5 rows), `minute_events` [DB][T] | Single-step flow only (PRD option 1); open decision #2 |
| Follow-up assignment from decisions | FI | `action_create` with `decision_id` [T] | Rule r6 not enforced |
| Execution (PIC updates status/progress/notes, **uploads evidence**) | PI | Updates/notes/obstacles/evidence text [C][T]; no upload | Attachments — P1 |
| Verification | FI | `action_verify`, verifier separate from PIC [T] | — |
| Monitoring dashboards | FI | [B] | See §14 |

### §8 Functional requirements

| ID | Requirement | Status | Implementation and evidence | Gap → action |
|---|---|---|---|---|
| FR-001 | Login/logout, reset password, sessions, page protection, active/inactive | FI | Login, invite-to-login, reset-to-login, session revocation, deactivation ban, per-route 403 [T][B][P] | — |
| FR-002 | Organisation master CRUD with hierarchy, active/inactive | FI | `/organization`; guarded by DB functions [T][B] | — |
| FR-003 | User master: invite, link employee profile, role/unit/department/status | FI | `/users`, `/users/invite`, `employee_no`, assignments [T][B] | Invite needs `SUPABASE_SECRET_KEY` on the server — verify on Vercel (P1) |
| FR-004 | Calendar monthly/weekly/agenda with filters unit, department, type, status | FI | Three views and four filters [C][B] | — |
| FR-005 | Create meeting (all listed fields) | FI | `production-meeting-form.tsx` + `meeting_create` [T][B] | — |
| FR-006 | Participants: add/remove, invitation status, confirmation, attendance, absence note | FI | `meeting_participants` (status, `absence_note`, `responded_at`), roster save [DB][T] | — |
| FR-007 | Minutes: per-agenda discussion, key points, conclusion, obstacles, recommendations, **attachments** | PI | All text fields present [C][B]; no attachment table, bucket or upload control anywhere [DB: 0 buckets, no attachments table][C] | Attachments — P1 |
| FR-008 | Decisions: text, category, basis, status, needs-follow-up | FI* | Stored as JSON inside `meeting_minutes.content`; no `meeting_decisions` table; status derived from linked actions [DB][C] | *Structural deviation from PRD §12; acceptable only if cross-meeting decision queries stay in the app — P3 |
| FR-009 | Action item from decision or direct; PIC, supporters, deadline, priority, expected result | FI | `action_items`, `action_supporters`, direct-instruction scope guard [DB][T] | — |
| FR-010 | Progress update: status, %, note, obstacle, **evidence** | PI | All fields; evidence text/URL only [DB][C] | Attachments — P1 |
| FR-011 | Minute approval: approve/reject/request revision with comment | FI | `minute_review` [T][P] | — |
| FR-012 | Archive and search by keyword, date, unit, department, type, participant, status | PI | All filters exist [C][B]; filtering/search run in the browser over every visible row, no pagination or database index [C][DB] | Server-side search/pagination, trigram or FTS index — P1 |
| FR-013 | Dashboard (meetings, decisions, actions, overdue, trend) within scope | FI | See §14 [B] | — |
| FR-014 | Notifications: invitation, schedule change, new task, near deadline, overdue, revision, approval | PI | All kinds exist; near-deadline and overdue are computed when the user opens the app, not pushed [C][DB]; no e-mail | Scheduler/e-mail per decision #8 — P2 |
| FR-015 | Export PDF (minutes, reports) and CSV | FI | Minute print/PDF (identity, participants, agenda, discussion, decisions, follow-up, approval line) rendered and inspected: draft 9 pages, approved minute 2 pages; reports print with official letterhead; CSV for reports and audit [B][P] | Printed minute omits the revision-history list and attachments — P3 |
| FR-016 | Audit log: actor, activity, object, time, important changes | FI | 413 rows; actor id/name/e-mail, target, initiator, outcome, session ref; append-only [DB][T] | Location/device metadata verified locally only — see §15 |
| FR-017 | Classification Umum/Internal/Rahasia with per-meeting permission | FI | `meeting_access`, managers, temporary read access [T][P] | — |
| FR-018 | Reports by period, unit, department, type, PIC, status, timeliness | FI | Five report types and eight filters [C][B] | — |
| FR-019 | Minute templates differing by meeting type | NI | Five meeting types exist, but one blank minute template serves all ("template tunggal") [C][DB] | Per-type templates — P2 |
| FR-020 | AI Meeting Assistant (Could) | NI | Not present, as the PRD allows | — |
| 8.1 | Minute data: number, identity, officers, agenda, discussion, conclusion, decisions, **attachments**, approval and revision history | PI | All present except attachments; revision history shown on screen, not in print [B] | P1 / P3 |
| 8.2 | Action item fields (title, source, PIC + supporters, deadline date+time, 4 priorities, 5 statuses, progress, evidence, verifier, history) | PI | All present [DB]; evidence text only | P1 |

### §9 Non-functional requirements

| Aspect | Status | Evidence | Gap → action |
|---|---|---|---|
| Security: RLS on all client-reachable tables, server validation, no secret in browser | FI | 34/34 tables RLS [DB]; only URL + publishable key are `NEXT_PUBLIC` [C]; service key is `server-only` [C] | `.mcp.json` is untracked but not in `.gitignore` — P2 |
| Privacy: scope/classification limits, private bucket and signed URLs for attachments | PI | Scope limits FI [T]; bucket/signed URL N/A because no attachments exist | With attachments — P1 |
| Performance: fast loads, pagination, indexes | PI | Last measured on the preview database: 3.2–5.4 s server time and 27–44 database calls per page; lists load every visible row [C]; no re-measurement after the latest changes | Pagination, lighter selects, RLS cost — P1 |
| Availability: message when the service is unavailable | FI | `error.tsx`, `global-error.tsx`, `service-error` notice, directory/failure messages [C][P] | — |
| Responsive (desktop/tablet/phone) | FI | 63 page×viewport checks (390/768/1440 px) over four roles: no horizontal overflow [B] | — |
| Accessibility: contrast, labels, keyboard | PI | Same sweep: no unlabeled controls, one `h1` per page, no duplicate ids [B]; but **every page has the same `<title>`**, and 4–29 controls per page are smaller than 24 px on a phone (calendar cells, filters) [B]; no automated contrast scan | Per-page titles, target sizes, axe scan — P2 |
| Auditability | FI | [DB][T] | — |
| Maintainability: modular, separate env, versioned migrations, setup docs | PI | 37 versioned migrations [C]; but `.env.local.example` is missing though the error message points to it; one Supabase project only [C] | Add example env, dev/staging/prod split — P2 |
| Scalability | UV | Relational design; no load test | — |
| Backup: procedure and restore test | NI | Runbook text only; no restore drill performed; plan/backup tier undecided [C] | Decide plan, schedule backup, run a drill — P0 |

### §10 Business rules

| # | Rule | Status | Evidence |
|---|---|---|---|
| 1 | Unique id + readable meeting number | FI | `YP/UJI/UJD/021/XII/2026` [DB] |
| 2 | Title, unit, date, leader and ≥1 agenda before scheduling | FI | `meeting_create` validation [T] |
| 3 | Notetaker at creation or later | FI | `meeting_set_notetaker` [T] |
| 4 | Draft minute editable by notetaker/authorised | FI | [T] |
| 5 | Approved minute read-only; changes by versioned amendment | FI | `minute_amend`, `minute_versions` [T][DB] |
| 6 | Each decision needing action must have ≥1 action item | **PI** | Reported, not enforced: approval is deliberately not held (`minute_review` returns the count) [C]; owner decision PD-1 undecided |
| 7 | Each action has one PIC and a deadline | FI | `pic_id`, `deadline_at` required [DB] |
| 8 | PIC may update only own/in-scope actions | FI | `action_progress` authorisation [T] |
| 9 | "Selesai" needs result note and/or evidence | FI | DB rule in `action_progress` [C][T] |
| 10 | Deadline/PIC change after approval records reason and actor | FI | `action_reassign` requires a reason [C][T] |
| 11 | Rahasia hidden from general search for the unauthorised | FI | List, calendar, archive, minutes, search and notifications checked for all 8 roles [P][T] |
| 12 | Soft delete/archive; permanent delete limited and logged | FI | `deleted_at`; no UI deletes meetings; admin user delete is audited [DB][C] |
| 13 | Asia/Jakarta default, consistent timestamps | FI | `timestamptz`, WIB formatting [C] |

### §11 Architecture

| Layer | Status | Note |
|---|---|---|
| Next.js App Router + TypeScript | FI | Next 16.4.5 [C] |
| Tailwind + shadcn/ui + Lucide | FI | [C] |
| Server Actions / Route Handlers | FI | [C] |
| Supabase PostgreSQL, Auth | FI | [DB] |
| RLS + server-side checks | FI | [T] |
| Supabase Storage (private bucket) | NI | 0 buckets [DB] |
| Git + GitHub | PI | Repository exists; **131 files of work are uncommitted** since `b3207cf` [C] |
| Vercel or alternative hosting | UV | Deployment, plan/ToS suitability and domain not verified (open decisions #9–#10) |
| Recharts | NI | Charts are hand-built bars (functionally equivalent) — P3 |
| Zod + React Hook Form | NI | Neither is a dependency; validation is custom and server-checked — P3 |
| 11.1 principles (service key never public, validate on server, versioned migrations, environment separation) | PI | First three FI; environment separation UV/NI |

### §12 Database design (26 PRD entities)

| PRD entity | Status | Actual |
|---|---|---|
| organizations, units, departments, divisions | FI* | One `org_nodes` table with `kind` (design variant) |
| positions, profiles, user_assignments | FI | + `user_assignment_history` |
| roles, permissions, role_permissions | NI | Roles are an enum plus code-level capabilities; no granular permission tables or role editor |
| meeting_types, meetings, meeting_participants, meeting_agendas, meeting_minutes, minute_versions | FI | [DB] |
| meeting_decisions | NI | Decisions live in minute JSON |
| action_items, action_updates | FI | |
| action_assignees | PI | `pic_id` + `action_supporters` |
| attachments | NI | None |
| approvals | PI | Status columns + `minute_events` |
| meeting_access, notifications, audit_logs | FI | |
| system_settings | FI | `app_settings` |

### §13 Navigation

| Menu | Status | Evidence |
|---|---|---|
| Dashboard, Calendar, Meetings, Minutes (draft/pending/approved/revision), Decisions, Archive, Reports, Notifications | FI | [B] per-role menus |
| Follow-up: my tasks, unit tasks, kanban, list | PI | Tabs "Semua / Tugas saya / Terlambat" + list/kanban; no separate "unit tasks" tab [C] |
| Administration: organisation, users, **roles**, meeting types, settings | PI | Organisation, users (role assignment), meeting types and settings present; no role/permission editor |
| Audit Log for "admin/auditor" | PI | Super Admin only; "auditor" role is undefined (open decision #13) |

### §14 Dashboard and indicators

| Item | Status | Evidence |
|---|---|---|
| 14.1 meetings today / month / year | FI | [B] |
| 14.1 per unit and department; minutes draft/pending/approved; decisions needing follow-up; action statuses | FI | [C][B] |
| 14.1 on-time %, open strategic decisions, 6-month trends | FI | [C] ("strategic" = any open decision) |
| 14.1 filters period, unit, department, type, leader | PI | Period offers month/year/all, no custom range [C] |
| 14.2 unit/manager dashboard (6 items) | FI | Same view, scoped by RLS [B] |
| 14.3 meeting count excludes cancelled | FI | [C] |
| 14.3 "complete minutes" separate from "approved" | PI | Only "approved" is reported [C] |
| 14.3 open decision, completion rate (cohort by deadline in period), on-time rate, overdue | FI | `completionRate`, `onTimeRate`, `isOverdue` [C][T] |

### §15 Security, privacy, audit

| Ref | Status | Evidence |
|---|---|---|
| 15.1 Umum / Internal / Rahasia rules | FI | [T][P] |
| RLS enabled and tested for all exposed tables | PI | Enabled on 34/34 [DB]; behavioural tests cover the business tables, not every table individually |
| Policies use identity + assignment/meeting_access | FI | [C] |
| Private bucket + signed URLs | NI | No storage |
| Server-side input validation; output sanitisation | FI | [C][T] |
| IDOR protection on every object request | FI | Direct URL/API checks for 8 roles [P][T] |
| Secrets in server environment | FI | [C]; Vercel variable presence UV |
| Audit log immutable for ordinary users | FI | Append-only triggers [T][DB] |
| Individual admin accounts; deactivate leavers | FI | Two Super Admins; deactivation bans sign-in [DB][T] |
| Cross-unit/department/Rahasia tests before launch | FI | [T][P] |
| 15.3 Minimum audit data (actor, action, entity, id, time, source, old/new, reason) | FI | Source is signed server-side; location/device verified with the local configuration only; forged headers ignored [P][DB] |

### §16 Integrations and notifications

| Integration | Status | Note |
|---|---|---|
| E-mail (meetings, reminders) | NI | Auth e-mails only |
| Google Calendar | NI | Later phase |
| WhatsApp | NI | Later phase |
| AI | NI | Later phase |
| PDF | FI | Browser print / Save as PDF with letterhead |

| 16.1 notification | Status |
|---|---|
| New invitation and schedule change | FI |
| Meeting reminder | PI (computed on read) |
| Minute pending review / returned | FI |
| New action assigned | FI |
| Deadline near / overdue | PI (computed on read) |
| Progress/evidence awaiting verification; action approved complete | FI |

### §17 Phases

| Phase | Status | Basis |
|---|---|---|
| 0 Discovery and validation | UV | Management decisions in §20.2 are not recorded as made |
| 1 Foundation | FI | |
| 2 Meeting core (…attachments, archive) | PI | Attachments missing |
| 3 Decisions and actions (…evidence) | PI | Upload missing |
| 4 Approval, notifications, audit | FI | In-app only |
| 5 Dashboard, reporting, PDF/CSV | FI | |
| 6 Hardening and launch (UAT, security test, performance, backup/restore drill, docs, deployment, training) | NI | Security testing largely done; UAT, performance work, restore drill, deployment, training not done |

### §18 Acceptance criteria

| # | Criterion | Status | Evidence |
|---|---|---|---|
| 1 | Login/logout with own account | FI | [T][B] |
| 2 | Admin creates/edits unit, department, division, position, user, role | FI | [T][B] |
| 3 | No reading outside scope, including direct URL/API | FI | [T][P] |
| 4 | Authorised user schedules meeting and adds participants | FI | [T][B] |
| 5 | Participants see meetings they may access | FI | [T][B] |
| 6 | Notetaker saves draft and submits | FI | [T][P] |
| 7 | Leader approves or requests revision with comment | FI | [T][P] |
| 8 | Approved minute immutable; revision creates version | FI | [T][DB] |
| 9 | Decision turned into action with PIC and deadline | FI | [T] |
| 10 | PIC updates progress and **attaches evidence** | PI | Text/URL only |
| 11 | Manager/leader verifies completion | FI | [T] |
| 12 | Dashboard computes metrics per definition and filter | PI | Definition variances in §14 |
| 13 | Rahasia invisible without permission | FI | [T][P] |
| 14 | Audit log records important changes | FI | [DB][T] |
| 15 | PDF shows identity, participants, agenda, discussion, decisions, follow-up | FI | Rendered and inspected [B] |
| 16 | Usable on desktop and smartphone | FI | [B] |

### §19–§21

| Section | Status | Note |
|---|---|---|
| 19 Risks: mitigations exist for org change (history), RLS errors (default deny + tests), approved-minute change (versions), single admin (two admins). Missing: file-size policy (no files), backup/restore, free-tier quota monitoring | PI | |
| 20.1 Assumptions | UV | Management confirmation of individual accounts, org data and admin ownership not evidenced |
| 20.2 Ten open decisions | UV | None is recorded as decided by management (register is explicit) — P0 |
| 21 Definitions | n/a | |

## B. Missing and partially implemented requirements

**Not implemented:** attachments and private storage (FR-007, 8.1, 10 evidence, §9 privacy, §15.2 buckets, Phase 2/3); per-type minute templates (FR-019); full-text/indexed search (§3.3 traceability); roles/permissions tables and role editor (§12, §13); `meeting_decisions` table (§12); e-mail/Calendar/WhatsApp/AI integrations (§16, FR-020); team/committee level (§6); backup procedure and restore drill (§9, Phase 6); Recharts, Zod, React Hook Form (§11).

**Partially implemented:** rule 10.6 (action item per decision not enforced); notification timeliness (computed on read, no e-mail); server-side pagination and indexes (§9); accessibility (titles, target size, no contrast scan); dashboard "complete minutes" definition and custom date range; unit-task tab; "auditor" role; environment separation and setup docs; GitHub state (uncommitted); adoption KPI; revision history not in print; Super Admin content-access wording.

**Unable to verify:** hosting/domain/Vercel plan and variables (including `SUPABASE_SECRET_KEY` on Vercel); management decisions and assumptions; load/scalability; free-tier quotas; real-device behaviour.

## C. Critical gaps and release blockers

P0 (block a production launch):
1. The ten management decisions in PRD §20.2 are open (CEO access, approval flow, retention, notification channel, domain, hosting). Several constrain data model and access policy.
2. No backup/restore procedure or drill; hosting plan, domain and Vercel terms for organisational use undecided; no staging/production separation.
3. Work is not under version control: 131 files uncommitted since `b3207cf`, with 37 migrations applied to preview from the working tree.

P1 (block full PRD compliance, may allow a limited pilot):
4. No attachment/evidence storage, though the PRD makes attachments part of minutes and evidence part of completion.
5. Page performance: 27–44 database calls and 3–5 s per page on the preview database, every list loads all rows, filters/search run in the browser.
6. Rule 10.6 is not enforced: a minute can be approved while a decision that needs action has no action item.
7. Verify on Vercel that `SUPABASE_SECRET_KEY` is set, otherwise invites, deactivation bans and audit device/location metadata silently degrade.

## D. Differences between PRD v1.0 and current Production

- Super Admin has no access to meeting content at all (PRD: per policy/special assignment).
- CEO and Super Admin never open Rahasia content (PRD leaves this open).
- Approval is single-step by the meeting leader (PRD offers two options).
- Decisions are stored inside the minute, not in a table; roles are an enum, not tables; the organisation is one table.
- Evidence is text or a link; no files.
- Near-deadline/overdue/reminder notifications are computed when the app is opened.
- Seven attendance statuses (PRD six plus "Belum konfirmasi").
- PDF is produced with the browser's print (letterhead, A4, page numbers) rather than a server generator.
- Additions beyond the PRD: temporary read access, server-side drafts, manager hand-off, session-revocation notices, audit actor/session model (see `PRD_ADDENDUM_v1.1.md`).
- Production silently falls back to prototype data when a module's tables are absent (`not_enabled`), which conflicts with the owner decision that Production never shows dummy data.

## E. Prioritised recommendations

**P0 — before launch**
1. Obtain management decisions for §20.2 (start with #1, #2, #7, #8, #9, #10) and record them.
2. Choose hosting plan and domain; confirm Vercel terms for organisational use; create staging; schedule backups and run one restore drill; document it.
3. Commit the verified work and put CI (tests, typecheck, lint, migration check) in front of deployments.

**P1 — for PRD compliance**
4. Attachments: private Storage bucket, `attachments` metadata with RLS, signed URLs, size/type limits and retention (decision N6), evidence upload on action updates, attachments in minutes and print.
5. Performance: server-side pagination and filtering, lighter list selects, database search index, reduce per-page call count, re-measure.
6. Decide rule 10.6: either block approval or record the waiver; make the dashboard show the exception count.
7. Verify `SUPABASE_SECRET_KEY` on Vercel and check a "Masuk" audit row for device/location.

**P2 — near-term**
8. Per-type minute templates (FR-019); e-mail or scheduled reminders (decision #8); distinct page titles and ≥24 px targets on phones plus an automated contrast/axe run; `.env.local.example`; add `.mcp.json` to `.gitignore`; replace the silent dummy fallback with an explicit "not available" state; adoption KPI; custom date range; "complete minutes" metric; unit-tasks tab.

**P3 — optional**
9. Recharts/Zod/React Hook Form alignment; team/committee level; permission tables and role editor; auditor role; revision history in print; seed realistic division data for UAT.

## F. What this audit did not verify

Vercel deployment and variables; e-mail delivery; backup restore; load or scalability; free-tier quotas; real devices; a full-site contrast scan; and a fresh performance measurement on the final build.
