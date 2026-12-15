# YP-MMS PRD addendum, version 1.1 (draft)

**Status: draft for management review. Not approved.** The original `PRD_YP-MMS_Yuk_Peduli_Grup_v1.0.docx` is unchanged and still governs. Where this addendum and v1.0 differ, an explicit owner decision applies first, then v1.0.

Revision history

| Version | Date | Change |
|---|---|---|
| 1.1 draft | 2026-12-05 | Records behaviour found in the application that v1.0 does not describe, and the rules fixed on this date |

## A1. Owner decision: Super Admin

Super Admin is an administrative and security role only. It never has meeting, minute or task authority, even when involved, assigned, granted access or using account recovery. It cannot be added as leader, notulis, moderator, participant, agenda owner, access grantee, task PIC, supporter, verifier or decision owner. It manages accounts, organisation, audit log and system settings.

## A2. Accounts and sessions

- Three failed sign-ins within 15 minutes lock that email address for 15 minutes.
- Passwords: 10–128 characters with letters and numbers; a new password differs from the old one.
- Sign-out, password change, deactivation, role change and assignment change end existing sessions. Users can sign out other devices.
- Invited users create a password before any page opens. Only invitation and recovery links are accepted.
- Sign-in messages do not reveal whether an email exists.
- Users may change their own display name and see their role and assignments.
- Sign-in, sign-out and failed sign-in (known accounts, at most one a minute each) are audited. No password, token or IP address is stored.

## A3. Meetings

- Statuses: Dijadwalkan → Berlangsung → Selesai, or Dibatalkan. No reopening. The leader or a manager starts and finishes.
- Edit and cancel only while Dijadwalkan. Cancelling needs a reason of at least 5 characters; cancelled meetings are kept.
- A reason is required when schedule, place or classification changes.
- A meeting may have no end time ("Sampai Selesai"). The system does not estimate one.
- Every meeting has a number `YP/unit/department or UMUM/sequence/Roman month/year`.
- Leader, notulis and moderator are participants and cannot be removed.
- Membership is fixed once the meeting starts; attendance can still be recorded.
- Meeting types are maintained by Super Admin; at least one stays active.

## A4. Attendance

- Statuses include "Online" and "Belum konfirmasi".
- "Terlambat" cannot be recorded before the meeting starts.
- "Izin" and "Sakit" require a reason; notes are kept only for Izin, Sakit and Tidak hadir.
- Approved minutes lock the roster until the minutes are amended.
- Participants record their own attendance, the notulis everyone's; managers also change membership.
- Absence notes are readable by anyone who can view the meeting.

## A5. Access and responsibility

- Visibility: people involved always; Umum by unit; Internal by CEO, Direktur, Manager and Kepala Divisi in scope; Rahasia by involvement, grant or responsibility. Owner decision 2026-12-15 (migration 20270209000000): the CEO sees every meeting, Rahasia included (view only; managing is unchanged); the PRD §5.1 sentence that the CEO does not automatically open Rahasia meetings is superseded (it was an assumption of the PRD draft, not a client statement).
- Owner decision 2026-12-15 (migration 20270208000000): a meeting includes at least three users (all if fewer) of EVERY level above its organiser up to the group, chosen by its creator; CEO and Super Admin accounts do not count and are not offered.
- Owner decision 2026-12-10 (migration 20261228000000): every meeting has one **primary** responsible manager (the creator at first). Only the primary adds or removes other managers and moves the primary role (to a manager or an eligible access holder). The primary cannot be removed and nobody removes themselves. Other managers still change the meeting and grant or revoke access.
- Access grants are "view" or "edit". An editor changes the meeting but never manages access or responsibility.
- Non-Rahasia meetings are changed only by their managers and editors; managers in scope step in only when the meeting has no eligible primary. A Rahasia meeting always keeps an eligible manager.
- Owner decision 2026-12-10 (migrations 20261229000000, 20261230000000): only the primary cancels a meeting. When a meeting has no eligible primary, a Super Admin, after coordinating outside the system, may appoint a new primary or grant access (mandatory note, audited; identifiers only). This never gives the Super Admin a view of the meeting.
- Temporary-access requests and draft hand-overs, and their decisions, appear in the notifications of the people involved.
- Super Admin may deactivate a sole responsible manager only together with a replacement, seeing identifiers only.
- Rahasia records appear in the audit log without title, reason or content.

## A6. Minutes, approvals, decisions

- Per agenda item: a discussion summary (required on submission) and optional key points, facts and data, participant input, and issues.
- Single-step approval by the meeting leader. Amendment by notulis or leader with a reason.
- Review is late after the number of days set by Super Admin (1–30, default 2). A report lists review times against it.
- Decision status is derived: no action needed, no task yet, in progress, done.
- Printed minutes contain identity, participants, discussion, conclusion, decisions and follow-up tasks.

## A7. Follow-up tasks

- Direct instructions (without a meeting) are given by CEO or Direktur Unit to a PIC within their organisation scope; CEO and Direktur see and manage them by that scope.
- People involved in a task see it even without access to its meeting.
- Only the named verifier, never the PIC, verifies. Rework returns the task to Berjalan with progress at most 90%.
- Deadline or PIC changes need a reason. Past deadlines are refused.
- A unit may require evidence (text or link) before submission for verification.
- A progress update notifies the verifier.

## A8. Screens and common behaviour

- Header search across meetings, minutes, decisions and tasks the user may see.
- Dashboard filters: period, unit, department, meeting type, leader. Indicators: finished meetings with approved minutes; decisions that have a follow-up task; (Users page) active accounts signed in within 30 days.
- Reports are for CEO, Direktur, Manager and Kepala Divisi.
- Archive filters include meeting status; search covers minute content.
- Long lists show 25 rows at a time.
- Light, dark and system themes; printing is light.
- Destructive actions are confirmed; "not found" and "not allowed" look the same.

## A9. Administration

- Super Admin cannot change their own role, deactivate or delete themselves; one active Super Admin must remain.
- Permanent account deletion requires typing the email and is refused for accounts with history.
- Audit log: append-only, actor role at the time, object ID, browser, change reason; filtered export (up to 10,000 rows) that is itself audited.
- Organisation names 2–80 characters; codes 2–6.

## A10. Demonstration mode

Demo Mode (`/demo/*`) keeps its own local data and accounts, includes a controller and a security **simulation**, and is excluded from builds when its flag is off. It is not a production security feature.

## A11. Open decisions

See "Decisions needed" in [REMEDIATION_STATUS_2026-12-05.md](REMEDIATION_STATUS_2026-12-05.md).
