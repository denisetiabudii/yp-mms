# YP-MMS — PRD ↔ Demo Mode Compatibility Audit

Audit date: 2026-11-30 · Scope: Demo Mode (`/demo/*`) as the vehicle for a **Business Flow Preview** · Type: AUDIT ONLY (no source, data, seed, Supabase, Vercel or Git changes were made).

## 0. Evidence base and its limits (read first)

| Item | Status |
|---|---|
| `PRD_YP-MMS_Yuk_Peduli_Grup_v1.0.docx` | **UNAVAILABLE.** The file is not in the repository (searched the repo tree and `docs/`). Every "PRD reference" below is taken from repository documents that cite the PRD (`docs/demo-mode/feature-inventory.md`, `docs/prd-20-2-open-decisions.md`, `docs/phase1-database-design.md`, `docs/SESSION_HANDOFF.md`). PRD wording could therefore **not** be independently verified. |
| Implementation evidence | Read directly: `src/domain/policy.ts`, `src/domain/commands/*.ts`, `src/domain/notification-selectors.ts`, `src/lib/meeting-data/server.ts`, `src/components/demo/*`, `src/proxy.ts`, seed integrity tests. |
| Automated checks run in this audit | `vitest` 331/331 pass · `tsc --noEmit` clean · `eslint src tests` clean · `next build` succeeds with demo ON, demo OFF, and demo ON with empty Supabase variables. |
| Browser walkthrough | **NOT re-run in this audit.** Earlier sessions verified role visibility, overlays, printing and notification flows in a real browser; those results are cited as prior evidence, not re-confirmed today. |

Legend — **Explicit** = stated in a repo document as a PRD requirement. **Assumption** = chosen by the implementation (documented as A1–A14 / D1–D12 in the repo). **Open** = PRD §20.2 decision still unresolved.

## 1. Executive summary

* **Overall compatibility: high for the core meeting → minutes → approval → decision → action-item loop; moderate for reporting/dashboard depth; the approval chain, creator rights and CEO access are implementation assumptions, not confirmed requirements.**
* Of the requirements tracked in the matrix below: most are implemented, **partial** = meeting execution UI (FR-006b), decisions (FR-008), dashboard (FR-013), export/PDF (FR-015); **missing** = per-type minute templates (FR-019) and the meeting-type/settings admin pages (§13). FR-020 is out of scope.
* **Findings (business + deployment combined): P0 = 0 · P1 = 2 · P2 = 15 · P3 = 10.** Business findings in this file: 10 P2 and 7 P3; deployment findings (DEP-01…10) are in the Pre-Deployment audit: 2 P1, 5 P2, 3 P3. No P1 is a product-logic defect; both P1s are deployment-process gates.
* **Suitability:** the Demo Mode **is suitable** for a Business Flow Preview, provided the assumptions in §6 are disclosed as "to be confirmed" and the deployment gates are closed.
* **Recommendation:** READY AFTER SPECIFIC FIXES (see `PRE_DEPLOYMENT_READINESS_AUDIT.md` §7).

## 2. Compatibility matrix

| # | PRD requirement (per repo docs) | Status | Evidence | Gap / note | Priority |
|---|---|---|---|---|---|
| FR-001 | Login/logout, active status | Implemented (simulated) | `authenticateDemo` in `src/domain/commands/env.ts`; 8 accounts in `tests/unit/demo-seed-integrity.test.ts` | Demo credentials are public by design (A14) | — |
| FR-002 | Organization master | Implemented | `addOrgNode/renameOrgNode/setOrgNodeActive` in `commands/admin.ts` | No reorder/move node | P3 |
| FR-003 | Users, roles, assignments | Implemented | `setUserRole/inviteUser/setUserAssignments` | Invite is local only; no email (Open #8) | — |
| FR-004 | Calendar | Implemented | shared `calendar-view` fed by `selectVisibleMeetings` | — | — |
| FR-005 | Create/edit/cancel meeting | Implemented | `createMeeting/updateMeeting/cancelMeeting` | **Who may create** = A5 (direktur_unit/manager/kepala_divisi). Open decision | P2 (BIZ-01) |
| FR-006 | Participants, attendance | Implemented | `saveRoster` (managers manage list; others own attendance only) | Status list incl. "Online" = Open #5 | P2 (BIZ-02) |
| FR-006b | Meeting execution (start/finish) | Partial | `advanceMeeting` exists, but its only UI is the dashed **"Kontrol Mode Demo"** panel (`demo-meeting-extras.tsx`) | Business step shows as a demo control, not a first-class action | P2 (BIZ-03) |
| FR-007 | Minutes preparation | Implemented | `saveMinuteDraft/submitMinute`; only the meeting's notetaker edits | One template per agenda (FR-019 gap) | P2 (BIZ-06) |
| FR-011 | Approval | Implemented as **single step by meeting leader** | `reviewMinute` → `canReviewMinute`; ~~approval blocked while a "needs action" decision has no action item~~ **(gerbang dicabut setelah PRD asli dibaca: PRD §10 tidak menjadikannya syarat persetujuan; lihat docs/demo-mode/PRD_ALIGNMENT_REPORT.md)** | PRD §5 says Direktur "approves per flow"; chain is Open #2 | P2 (BIZ-04) |
| FR-008 | Decisions | Partial | decisions live inside minutes; `decisions-view` is read-only | No category / owner / deadline / own status | P2 (BIZ-05) |
| FR-009/010 | Action items | Implemented | `createAction/updateActionProgress/verifyAction/reassignAction/cancelAction`; verifier ≠ PIC; reason required for change/cancel | Creation rights = A7; verifier choice = Open #6 | P2 (BIZ-07) |
| FR-012 | Archive/search | Implemented | archive + global search scoped by selectors | — | — |
| FR-013 | Dashboard | Partial | shared dashboard, simulated clock | No CEO-vs-unit dashboards, no trend charts (docs §3) | P2 (BIZ-08) |
| FR-014 | Notifications (in-app) | Implemented | `notify()` calls in meetings/minutes/actions commands + derived reminders in `notification-selectors.ts` | Email absent (Open #8); several task events reuse kind `tugas-baru` | P3 (BIZ-14) |
| FR-015 | Export | Partial | CSV; print CSS and report print document | No bespoke PDF identity layout | P3 |
| FR-016 | Audit log | Implemented | `audit()` once per business event; Super Admin only (A13) | `auditor` role (PRD §13) not in enum | P3 (BIZ-16) |
| FR-017 | Classification + explicit access | Implemented | `canViewMeeting` = port of `can_view_meeting()`, conformance-tested | Grant UI sits in the demo panel (BIZ-03); CEO/Super Admin get no automatic Rahasia access = Open #1 | P2 |
| FR-018 | Reports | Implemented | shared reports on demo dataset | — | — |
| FR-019 | Minute templates per meeting type | **Missing** | `feature-inventory.md` | Single blank template | P2 (BIZ-06) |
| FR-020 | AI assistant | Out of scope (Could) | — | — | — |
| §13 | Meeting-type / system-settings admin | **Missing** | `MEETING_TYPES` is a constant in `src/lib/meetings.ts` | No page | P3 (BIZ-11) |
| Other | Attachments, moderator, supervisor structure | Missing | docs §3 | Attachments are links/notes only | P3 (BIZ-12) |

### Implemented in the demo but not traceable to the PRD
Dark mode, global search UI, simulated clock (fixed 2026-11-10), "Sampai Selesai" open-ended schedule, notification detail dialog, centered feedback modals, Kanban view, role-snapshot grouping in the audit log. These are UX/demonstration aids; none changes a business rule. "Sampai Selesai" **is** a business-rule extension (see BIZ-09).

## 3. Roles and permissions (evidence: `src/domain/policy.ts`, `docs/testing/ROLE_TEST_MATRIX.md`)

| Check | Result |
|---|---|
| Restricted features hidden (not just disabled) | Yes for sidebar (Organisasi/Pengguna/Audit Log only for Super Admin), Buat Rapat, Buat Tindak Lanjut, roster controls (hidden after a fix in the previous session), destructive buttons. Prior browser scan of 8 roles. |
| Server-style enforcement | Every command re-checks (`forbidden()`); URL access to `/demo/users` etc. returns "Akses ditolak" for non-admins. |
| Organizational scope | `orgScope = node + descendants`; Internal requires role ∈ {ceo, direktur_unit, manager, kepala_divisi} **and** node in scope; Umum = member of the meeting's unit; Rahasia = involved or explicitly granted. |
| Parent grants child? | **Yes, by assumption.** A Direktur Unit assigned to LAZ sees Internal meetings of every department beneath it (18 meetings) and the CEO assigned to the Group sees 28. This follows `can_view_meeting()` (D7) and is conformance-tested against PostgreSQL, but the **business** intent is not confirmed. |
| Roles/permissions with no PRD basis | `pimpinan_rapat` as a global role (D11: PRD treats it per meeting); direct-instruction action items for ceo/direktur_unit (A7); verifier = any chosen active user (A8). Documented, none invented silently. |

## 4. End-to-end workflow check

| Stage | Transition / actor (as implemented) | Matches documented PRD? |
|---|---|---|
| Create meeting | direktur_unit / manager / kepala_divisi, in scope; participants limited to the meeting's unit; number `YP/{unit}/{dept|UMUM}/{seq}/{roman}/{year}` | Number format Open #4; creator rights Open |
| Schedule / types | 5+ types; Luring/Daring/Hibrida; fixed end time or "Sampai Selesai" | Open-ended not in DB schema (`ends_at` mandatory) |
| Execution | Dijadwalkan → Berlangsung → Selesai by leader or manager | Transition valid; UI is the demo panel |
| Minutes | notetaker drafts → submit (versioned) → leader: approve / revise / reject (comment required) → approved is read-only; amendment creates a new version | Single step = assumption |
| Decisions → actions | ~~approval blocked if a needs-action decision lacks an active action item~~ **Dikoreksi:** PRD §10 hanya mewajibkan keputusan yang memerlukan aksi punya ≥1 action item; tidak menyebut syarat persetujuan. Demo kini hanya menandai | ~~Explicit (PRD §10 per repo docs)~~ Tidak eksplisit; keputusan PD-1 |
| Action items | PIC progress → "Menunggu verifikasi" → verifier OK/rework; deadline/PIC change or cancel needs a reason; overdue computed from the demo clock | Verifier Open #6 |
| History / archive | Archive + audit log (role at time of action) | Retention Open #7 |

## 5. Organization structure
Group → Unit → Department → Division is modelled as a tree (`orgNodes`, `kind`). Meetings cannot belong to the root Group (D9). Participant, leader, notetaker and agenda-owner pickers are filtered to the meeting's unit and are cleared when the unit changes. **Cross-unit (multi-unit) meetings are not supported** and the PRD basis for them is not documented.

## 6. Notifications, dashboard, reports
* Triggers present: invitation, schedule change, cancellation, minutes submitted/approved/returned, new/updated/verified/returned task, verification pending, near-deadline (≤3 days) and overdue (derived). In-app only.
* Dashboard/report numbers recompute from one dataset; CEO-specific cross-unit dashboard and trend charts are absent.
* Super Admin has no assignment, so every content widget shows **0** (by design, D1); this can look like a broken dashboard in front of an audience (BIZ-10).

## 7. Demo data integrity (evidence: `tests/unit/demo-seed-integrity.test.ts`, 331 passing tests)
Verified automatically: no duplicate IDs; all references resolve; every approved-minute decision that needs action has an active action item; leaders/notetakers/agenda owners/participants belong to the meeting's unit; creators hold manager-type roles; participants are active; audit rows carry the role held at that time; every login account sees useful content (Super Admin excepted); pages share one dataset. Seed: 29 meetings, 14 minutes, 23 decisions, 17 action items, 39 users, 60 stored notifications, 90 audit rows (v2, simulated date 2026-11-10).

Gaps for demonstration: the seeded "Menunggu verifikasi" tasks name a verifier with **no login** (per `docs/testing/MANUAL_UAT_CHECKLIST.md` data table), so the verification step must be shown on a task created live (BIZ-07).

## 8. Findings

| ID | Pri | Workflow | Evidence | Expected | Actual | Business impact | Recommended action | Blocks preview? |
|---|---|---|---|---|---|---|---|---|
| BIZ-01 | P2 | Who creates meetings | `MEETING_MANAGER_ROLES` in `policy.ts` | PRD "pengguna berwenang" undefined | Only direktur_unit/manager/kepala_divisi; Notulis, Pimpinan, CEO cannot | Mr. Nurwan may expect Notulis/CEO to create | Present as assumption; ask (Decisions §A1) | No |
| BIZ-02 | P2 | Attendance statuses | `ATTENDANCE_STATUSES` (7 incl. "Online", "Belum konfirmasi") | Final list = Open #5 | Online mixes mode and status | Reporting semantics | Ask; no code change now | No |
| BIZ-03 | P2 | Meeting execution + access grants | `demo-meeting-extras.tsx` ("Kontrol Mode Demo") | Start/finish and grants as normal actions | Only in a demo-labelled panel | Looks like a test control | Narrate it as the real action; defer relabel | No |
| BIZ-04 | P2 | Approval | `reviewMinute`/`canReviewMinute` | Chain unresolved (Open #2) | Single step by meeting leader; Direktur cannot approve | Core business rule shown as fact | Label as assumption; ask | No |
| BIZ-05 | P2 | Decisions | `decisions-view`, docs §3 | Category/owner/status | Read-only list derived from minutes | "Decision ownership" cannot be shown | Disclose; ask | No |
| BIZ-06 | P2 | Minute templates | docs FR-019 | Per-type templates | One template | Weaker fit to real minutes | Disclose; collect real templates | No |
| BIZ-07 | P2 | Action-item roles | `canCreateAction`, docs A7/A8 | PRD silent | Leader/notetaker/manager of the meeting; ceo/direktur direct; verifier ≠ PIC; seeded verification tasks lack login verifier | Verification step needs live-created task | Script the demo path; ask | No |
| BIZ-08 | P2 | Dashboard | docs §3 | CEO vs unit dashboards, trends | One shared dashboard | CEO story weaker | Disclose; defer | No |
| BIZ-09 | P2 | "Sampai Selesai" | docs limitations | DB `ends_at` mandatory | Demo-only feature | Previewed behaviour may need schema change | Ask if desired | No |
| BIZ-10 | P2 → **resolved** | Super Admin dashboard | UAT C9 | Meaningful screen | Previously all-zero workflow pages; now workflow menus/pages are hidden for Super Admin unless explicitly involved (`hasWorkflowAccess`), landing = Organisasi | Resolved 2026-11-30 | Confirm with Mr. Nurwan whether Super Admin should get read-only workflow access | No |
| BIZ-11 | P3 | Admin | `MEETING_TYPES` constant | Admin page | None | — | Defer | No |
| BIZ-12 | P3 | Attachments/moderator/supervisor | docs | Present | Missing | — | Defer | No |
| BIZ-13 | P3 | Export | print CSS + `print-document.ts` | PDF identity block | Generic print | — | Defer | No |
| BIZ-14 | P3 | Notification kinds | `actions.ts` uses `tugas-baru` for rework/reassign/cancel | Distinct kinds | Generic title | Minor | Defer | No |
| BIZ-15 | P3 | Notification email | Open #8 | — | In-app only | — | Ask | No |
| BIZ-16 | P3 | Auditor role | A13 | PRD §13 mentions auditor | Not in enum | — | Ask | No |
| BIZ-17 | P3 | Demo vs production data | `meeting-data/server.ts` ("selalu dummy") | — | Production module pages still show prototype data | Preview shows target flows, not DB-backed behaviour | State explicitly | No |

(The two P1s are `DEP-01` and `DEP-02` in the Pre-Deployment audit.)

## 9. Explicit vs assumed vs unresolved
See `BUSINESS_DECISIONS_FOR_MR_NURWAN.md` for the full list and the questions to ask.
