# Remediation status: 66-item audit and PRD gaps

Date: 2026-12-05. Preview database: migrations `20261111000000`–`20261210000000` (32) applied. Nothing committed, pushed or deployed.

N1–N66 are the features found in the application but not described in PRD v1.0. They are now described in [PRD_ADDENDUM_v1.1.md](PRD_ADDENDUM_v1.1.md), which records current behaviour and is **not an approved PRD**.

## How to read this

**Status**
- **Fixed**: behaviour changed in this round.
- **Correct**: behaviour already matched; now documented, no code change.
- **Retained**: a difference or rule kept on purpose; reason given.
- **Blocked**: needs a business decision (section "Decisions needed").

**Verified**
- **L**: live check against the preview database with the eight test accounts.
- **B**: checked in a browser this round.
- **A**: automated tests only (`tests/unit`, `tests/db`).
- **–**: not re-tested this round.

## Critical findings

| # | Finding | Status | Where | Verified |
|---|---|---|---|---|
| C1 | Direct instructions visible and manageable across units | Fixed | `20261206000000` (`can_view_action`, `can_manage_action`, `action_items_direct_scope`); `src/domain/policy.ts` | L, A |
| C2 | Attendance rules only on one screen; roster lock only in the UI | Fixed | `20261207000000`; `src/lib/attendance.ts`; `components/meetings/own-attendance.tsx` | L, B, A, concurrency |
| C3 | Printed minutes omit participants and tasks | Fixed | `components/minutes/minute-print.tsx` | B (PDF rendered) |
| C4 | Super Admin user search ignored | Fixed | `users/page.tsx`, `users-view.tsx` | B |
| C5 | Permission matrix outdated | Fixed | `src/lib/role-permissions.ts` | A |
| C6 | Sign-in and sign-out not audited | Fixed | `20261208000000` (`audit_session`, `audit_sign_in_failed`); `login/actions.ts`, `lib/auth/sessions.ts` | L, B |
| Rule | Super Admin never has meeting or task authority | Fixed | `20261206000000`, `workflow-access.ts`, `domain/policy.ts`, `domain/capabilities.ts` | L, B, A |

## The 66 items

| ID | Feature | Status | What was done or why | Verified |
|---|---|---|---|---|
| N1 | Sign-in lockout | Correct | Documented | – |
| N2 | Password rules | Correct | Documented | A |
| N3 | Immediate session revocation | Correct | Documented | A |
| N4 | Sign out other devices | Correct | Documented | – |
| N5 | Forced password creation | Correct | Documented | – (needs real mailbox) |
| N6 | Invite and recovery links only, safe redirect | Correct | Documented | – (needs real mailbox) |
| N7 | Neutral sign-in messages | Correct | Documented | B (failed sign-in) |
| N8 | Email auto-cleaning | Correct | Documented | A |
| N9 | Account page | Fixed | Production now shows assignments, as Demo does | B |
| N10 | Header search | Fixed | Production cross-module suggestions (`lib/global-search.ts`). Retained difference: no notification results; Super Admin goes to the Users filter instead of suggestions. Supersedes the earlier deferral in the tracking file | B, A |
| N11 | Ctrl/Cmd+K, keyboard navigation | Correct | Uses the right route per role; suggestions now in Production | – |
| N12 | Light, dark, system theme | Correct | Documented | A |
| N13 | Module and role colours | Correct | Documented | A |
| N14 | Super Admin without workflow | Fixed | Now unconditional (no "personally involved" exception) | L, B, A |
| N15 | Hide unavailable actions | Correct | Documented | B |
| N16 | Sidebar grouping differs from PRD §13 | Retained | Demo defines UI; confirm in the next PRD revision | B |
| N17 | Dialogs and feedback | Fixed | Production uses the same feedback dialogs as Demo; the test that required corner toasts was updated | A, B |
| N18 | Error, loading, 404, blocked screens | Correct | Documented | B (not-found) |
| N19 | Login mascots, show password | Correct | Documented | – |
| N20 | Print-ready reports | Correct | Documented | A |
| N21 | Meeting lifecycle | Correct | Documented | A |
| N22 | Edit and cancel rules | Correct | Documented | B, L |
| N23 | Change reason; edit change summary | Fixed | Production shows a change summary; reason recorded in audit (not for Rahasia) | B, A |
| N24 | Responsible managers | Correct | Documented | A, concurrency |
| N25 | Confidential meeting keeps a manager | Correct | Documented | A, concurrency |
| N26 | Super Admin recovery | Correct | Administrative only; gives no workflow view | A, concurrency |
| N27 | Access grant is view only | Correct | Super Admin can no longer be granted | L, A |
| N28 | Notulis assignable later | Correct | Documented | A |
| N29 | Leader, notulis, moderator are participants | Correct | Documented | A |
| N30 | Membership frozen once started | Fixed | Demo now matches the database; Demo also refuses changes on cancelled meetings | A |
| N31 | Attendance recap | Correct | Documented | A |
| N32 | Attendance statuses and reasons | Fixed | Enforced in the database for every write path | L, B, A |
| N33 | Roster locked after approval | Fixed | Database trigger | L, B, A, concurrency |
| N34 | "Sampai Selesai" | Fixed | Now in Production | B, A |
| N35 | Meeting-number preview | Retained | Production shows "(otomatis)": the database assigns the number, a preview would be a guess | – |
| N36 | Participant picker by organisation | Fixed | Production groups by unit (`assignable_people_nodes`) | B, L |
| N37 | Calendar extras | Correct | Documented | B |
| N38 | Meetings list | Correct | Now loads 25 rows at a time | B |
| N39 | Double submit and version conflicts | Correct | Documented | A |
| N40 | Approvals page, review deadline | Fixed | Deadline is now the stored setting, editable by Super Admin | L, A |
| N41 | Finished meetings without minutes | Correct | Documented | B |
| N42 | Version viewer and timeline | Correct | Documented | – |
| N43 | Derived decision status | Correct | Row details added | B |
| N44 | Awaiting follow-up count | Correct | Documented | A |
| N45 | Task from a decision | Correct | Documented | – |
| N46 | Notes without assignment | Correct | Documented | A |
| N47 | Task numbers, tabs, views | Correct | Unit filter added | B |
| N48 | Notification centre | Correct | Progress updates now notify the verifier | A |
| N49 | Derived reminders | Blocked | Timing undecided (D6) | – |
| N50 | Dashboard widgets | Fixed | Department, type, leader filters; per-department counts; obstacles; indicators | B |
| N51 | Reports visible to all roles | Fixed | CEO, Direktur, Manager, Kepala Divisi only (PRD §13). Pimpinan Rapat: see D9 | B, A |
| N52 | Archive extras | Fixed | Meeting-status filter added | B |
| N53 | Permanent account deletion (Production only) | Retained | Demo has no equivalent; see D7 | A |
| N54 | Resend invitation | Retained | Demo cannot send email | – (needs real mailbox) |
| N55 | Deactivation blocks sign-in | Correct | Documented | A |
| N56 | Self-protection | Correct | One active Super Admin enforced; PRD §19 asks for two (operational, see runbook) | A |
| N57 | NOID, assignments, last sign-in | Correct | Adoption card added (share of active accounts signed in within 30 days; Production only) | B |
| N58 | Permission matrix | Fixed | Rewritten to match enforcement; still hand-written, checked by tests | A |
| N59 | Organisation rules and limits | Fixed | Demo limits aligned: name 2–80, code 2–6 | A |
| N60 | Audit export and paging | Fixed | Export includes role, object ID, reason, browser | A |
| N61 | Audit grouping and actor filter | Fixed | Production filters by actor role and keyword (actor name). Grouping by role stays Demo only | B, A |
| N62 | Neutral labels for confidential meetings | Fixed | Demo audit no longer carries titles, reasons or changes of Rahasia records | A |
| N63 | Demo Mode | Retained | Build with the flag off has no Demo content | build |
| N64 | Demo controller | Retained | Demo only | B |
| N65 | Security simulation console | Retained | Simulation, not a PRD requirement | A |
| N66 | Unique display names (Demo only) | Blocked | Production identifies people by ID; decide whether names must be unique (D13) | – |

## Redundancy and unused items

| Item | Decision |
|---|---|
| Attendance on two screens | Kept both (Demo and Production), one shared rule and component |
| Notulis assignment in two places; waiting minutes in three; past meetings in three | Retained: different entry points to the same data |
| Two permission sources (matrix and enforcement) | Retained; matrix corrected and tested |
| Meeting types as constants and rows | Database names win; constants remain as Demo seed and default filter options |
| Attendance statuses as constants and setting | Retained: consolidating needs a rule for per-status behaviour |
| `minute_review_sla_days` | Now read |
| `meeting_number_format`, `verification_mode`, `notification_channels` | Still unused; depend on D14, D6 and PRD 20.2 |
| `src/lib/search` | Kept by owner decision |
| `meeting_update`, `meeting_set_roster` | Left in place: removing applied objects needs its own migration and approval |
| Prototype role simulators and sample data | Left in place: used only when database modules are absent |

## PRD gaps

| PRD | Requirement | Status |
|---|---|---|
| FR-002, §6 | Supervisor structure, teams and committees | Blocked (D1) |
| FR-003 | Link to employee profile | Blocked (D2) |
| FR-006 | Separate invitation status | Blocked (D3) |
| FR-007, §8.1 | Key points, facts, input, issues | Done |
| FR-007, FR-010, §8.2, §11, §15.2 | Attachments, evidence files, private storage | Blocked (D4) |
| FR-012 | Archive by meeting status | Done |
| FR-014, §16.1 | Progress notifies the verifier | Done |
| FR-014 | Pre-meeting reminder timing | Blocked (D6) |
| FR-015, §18 | Printed minutes complete | Done (browser print; no server PDF generator) |
| FR-018, §13 | Review-deadline (SLA) report | Done |
| FR-019 | Template per meeting type | Blocked (D5) |
| FR-020 | AI assistant | Not done (optional in PRD) |
| §3.3 | Adoption, completeness, PIC indicators | Done (adoption Production only) |
| §10 r9 | Completion rule per unit | Done: "note or evidence" or "evidence required" (text or link) |
| §10 r12 | Soft and permanent delete | Blocked (D7) |
| §13 | Meeting types and settings administration | Done (Organisation page) |
| §13 | Auditor role | Blocked (D8) |
| §13 | Decision detail; unit task view | Done as row details and a unit filter, not separate pages |
| §14.1 | Per-department counts; filters | Done |
| §14.2 | Obstacles list | Done |
| §14.2 | Role-specific dashboard | Blocked (D10) |
| §15.3, §12 | Entity ID, request metadata, change reason in audit | Done (no IP address) |
| §9, §19 | Pagination | Partial: long lists show 25 at a time; the server still loads all permitted rows |
| §9, §19 | Backup and restore drill | Runbook written; drill **not performed** |
| §16 | Email, calendar, WhatsApp | Not done (D11) |
| §17 phase 6 | UAT, deployment | Not done |
| §11 | Zod, React Hook Form, Recharts | Not used; retained |
| §12 | `roles`, `permissions`, `meeting_decisions`, `approvals`, `attachments` tables | Different design retained |

## Decisions needed

Recommended defaults are proposals, not decisions.

| ID | Question | Choices | Recommended default | Consequence |
|---|---|---|---|---|
| D1 | What does "struktur atasan" mean, and do teams or committees exist outside the unit tree? | (a) no extra structure; (b) supervisor per assignment; (c) separate teams and committees | (a) for the pilot | (b) or (c) add tables and change visibility rules |
| D2 | What is the employee profile to link to? | (a) NOID only; (b) link to an HR system; (c) local profile page | (a) | (b) needs an integration owner and data agreement |
| D3 | Is invitation status separate from attendance? | (a) keep "Belum konfirmasi"; (b) add accepted or declined | (a) | (b) adds a response step and notifications |
| D4 | Which files may be attached, how large, kept how long, who may download? | (a) links only; (b) private storage with PDF and Office files up to 10 MB; (c) any file | (a) until retention is set, then (b) | (b) needs storage, signed links, scanning, retention and cost |
| D5 | Content of each meeting-type template | (a) none; (b) default agenda per type; (c) full minute outline | (b), with content from the organisation | Nothing can be built without the content |
| D6 | When are reminders and verification chased? | (a) current: day of and day before, tasks within 3 days; (b) configurable days; (c) add email | (a) | (b) needs a scheduler |
| D7 | May meetings, minutes or tasks be deleted? | (a) never, cancel only; (b) soft delete by responsible manager; (c) permanent delete after retention | (a) | (c) conflicts with audit and retention |
| D8 | What may an auditor see and do? | (a) no auditor role; (b) read audit log only; (c) read selected content | (b) | (c) changes confidentiality rules |
| D9 | May Pimpinan Rapat open Reports? | (a) no; (b) yes, limited to meetings led | (a), as implemented | (b) adds a scope rule |
| D10 | What differs per role on the dashboard? | (a) same layout, own data; (b) defined layout per role | (a) | (b) needs a specification per role |
| D11 | Email, calendar, WhatsApp in this phase? | (a) none; (b) email only; (c) all | (b) after the domain is chosen | Needs domain, sender and consent |
| D12 | Is the direct-instruction scope "the PIC's organisation scope" correct? | (a) yes; (b) the creator's unit; (c) the PIC's primary unit only | (a), as implemented | Changes who sees and manages direct tasks |
| D13 | Must display names be unique? | (a) no; (b) yes | (a); then relax Demo | (b) can block legitimate namesakes |
| D14 | Remaining PRD §20.2 items (CEO access, approval chain, classification, number format, attendance statuses, verifier, retention, notifications, domain) | see the register | keep current behaviour | see [UNRESOLVED_DECISIONS_REGISTER.md](UNRESOLVED_DECISIONS_REGISTER.md) |

## Not verified

- Password reset and invitation links with real mailboxes.
- Backup and restore.
- Load or volume behaviour.
- Printing on a physical printer (PDF rendering checked).
