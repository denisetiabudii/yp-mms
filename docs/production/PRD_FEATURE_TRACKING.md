# PRD feature tracking: Production

Updated 2026-12-05. Demo Mode (`/demo/*`) is the business reference. Per-item status of the audit and PRD gaps: [REMEDIATION_STATUS_2026-12-05.md](REMEDIATION_STATUS_2026-12-05.md).

**Status words**
- **Live**: in the application and its database objects are applied to the preview (migrations through `20261210000000`, 2026-12-05).
- **Not built**: with the reason.

| PRD | Feature | Status | Demo reference | Notes |
|---|---|---|---|---|
| FR-001 | Sign-in, active status, audited sign-in and sign-out | Live | `/demo/login` | Reset and invitation links not tested with real mailboxes |
| FR-002 | Organisation master | Live | `/demo/organization` | "Supervisor structure", teams and committees not built: meaning undecided (PD-9), no Demo flow |
| FR-003 | Users, roles, assignments | Live | `/demo/users` | |
| §19 | Assignment history | Live | `/demo/users` | |
| FR-004 | Calendar | Live | `/demo/calendar` | Department filter added to Demo and Production |
| FR-005 | Create, edit, cancel meeting | Live | `/demo/meetings` | |
| §10 r1 | Meeting number | Live | `nextMeetingNumber` | Format undecided (PRD 20.2 no.4); every meeting now has one |
| §10 r3, §8.1 | Notulis later, moderator, start and finish | Live | meeting detail | |
| FR-006 | Participants, attendance | Live | `/demo/participants` | |
| FR-006 | Absence notes | Live | `saveRoster` | Who may read notes is undecided (N10) |
| FR-007 | Minute drafts with per-agenda detail fields | Live | `/demo/minutes/[id]` | Attachments not built |
| FR-007, FR-011 | Submit, approve, revise, reject, amend, versions | Live | `commands/minutes.ts`, `/demo/approvals` | Single step by the meeting leader (PRD 20.2 no.2 undecided) |
| FR-008 | Decisions with category and owner | Live | `/demo/decisions` | |
| FR-009, FR-010 | Action items: create, progress, evidence, verify, reassign, cancel | Live | `commands/actions.ts`, `/demo/action-items` | Evidence is a link or text, as in Demo |
| §10 r7 | Notes without assignment | Live | meeting detail | |
| FR-012 | Archive with filters, including meeting status | Live | `/demo/archive` | |
| FR-012 | Global search in the header | Live | header search | Records the user may see; no notification results in Production. Built under the 2026-12-05 parity instruction, which supersedes the earlier deferral |
| FR-013, §14 | Dashboard with filters, department counts, obstacles, indicators | Live | `/demo/dashboard` | Role-specific layout undecided |
| FR-014 | In-app notifications | Live | `/demo/notifications` | Email: undecided (20.2 no.8) |
| FR-015 | CSV export and print | Live | reports, minute print | Exporting a report is not written to the audit log (neither mode) |
| FR-016, §15.3 | Audit log | Live | `/demo/audit-log` | |
| FR-017 | Classification, access grants, responsible managers | Live | meeting detail | |
| FR-018 | Reports | Live | `/demo/reports` | |
| FR-019 | Minute templates per meeting type | **Not built** | none | No Demo flow and no template content from the organisation |
| FR-020 | AI assistant | **Not built** | none | "Could"; outside scope |
| §13 | Meeting types, review deadline, completion rules | Live | `/demo/organization` | Super Admin only |
| §4.1, §15.2 | File attachments | **Not built** | none (links only) | Types, size, retention undecided (N6, PD-14) |
| §10 r12 | Soft delete and permanent delete of meetings | **Not built** | none | Policy undecided (PD-8) |
| SK-1..SK-7 | Security monitoring and incident response | **Not built** | `/demo/security` (simulation) | Not a PRD requirement; awaits approval and infrastructure decisions |
