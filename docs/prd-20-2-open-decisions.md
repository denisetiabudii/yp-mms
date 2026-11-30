# PRD §20.2 — Open management decisions

Source: PRD YP-MMS v1.0, §20.2 ("Keputusan yang harus dikonfirmasi sebelum implementasi").

**Status of every item below: UNRESOLVED.** The "Recommendation" lines are engineering suggestions only.
They are not approved policy. Nothing here has been chosen on the organization's behalf; where the code
currently behaves in a particular way, that is called out as an *interim* behavior that must be revisited.

Phases refer to PRD §17 (Phase 2 Meeting Core, 3 Decisions & Actions, 4 Approval & Notifications,
5 Dashboard & Reporting, 6 Hardening & Launch).

---

## 1. CEO access policy

- **Decision required:** Does the CEO see only cross-unit dashboards/summaries, or also the *content* of meetings? What is the exception for Rahasia meetings?
- **Options (PRD):** dashboard cross-unit only, or dashboard plus meeting content; exceptions for confidential meetings.
- **Consequences:** Drives `can_view_meeting()`, every RLS policy on minutes/decisions/actions/attachments, report scoping and the search index. Loosening later is a one-line change in the function, but any data already exposed through caches, exports or notifications cannot be recalled. Tightening later can break workflows people already rely on.
- **Depends on:** Phase 2 (write paths, access grants), 3, 4 (approval visibility), 5 (CEO dashboard), 6 (access testing).
- **Interim behavior in code:** strictest reading of PRD §5.1. CEO and Super Admin get **no** automatic access to Rahasia content. CEO sees Umum (unit) and Internal (managerial scope). Documented in the `can_view_meeting()` comment and covered by `tests/db/meetings-rls.test.ts`.
- **Recommendation (not approved):** keep the interim policy. Give the CEO aggregate dashboards plus Umum/Internal content, and require explicit `meeting_access` grants for Rahasia. Record each grant in the audit log.

## 2. Approval flow

- **Decision required:** Who approves minutes?
- **Options (PRD):** (a) Notulis → Pimpinan Rapat; (b) Notulis → Kepala Departemen → Manager → Direktur/CEO.
- **Consequences:** Determines the `approvals` table shape (single step vs ordered chain), who may flip minutes to read-only, notification routing, SLA reporting and delegation (what if an approver is absent or deactivated). A multi-step chain needs step order, per-step status and escalation rules.
- **Depends on:** Phase 4 (workflow, versions, notifications), Phase 5 (approval SLA reports), acceptance criteria 7–8.
- **Recommendation (not approved):** start with (a), designed so a configurable ordered chain can be added without changing the minutes table. Choose (b) only if management confirms every unit needs it.

## 3. Meeting classification

- **Decision required:** Are three levels (Umum / Internal / Rahasia) enough?
- **Options (PRD):** keep three, or add levels.
- **Consequences:** The levels are a Postgres enum (`meeting_classification`). Adding a value later is a migration; removing or renaming one is costly. Each level needs an access rule, a search rule and an export rule.
- **Depends on:** Phase 2 (schema already uses three), 3, 5 (filters), 6 (RLS tests per level).
- **Recommendation (not approved):** keep three levels for launch.

## 4. Meeting number format

- **Decision required:** Exact format and sequencing of the human-readable meeting number.
- **Options (PRD example):** `YP/LAZ/PRG/001/XI/2026` (company / unit / department / sequence / month in Roman numerals / year).
- **Consequences:** Needs a generator that is safe under concurrency (a per-scope counter, not `max()+1`), a rule for what resets the sequence (month? year? per department?), and a decision on whether cancelled or deleted meetings keep their number. `meeting_number` is already unique in the schema; the generator is not built. The prototype's `previewMeetingNumber()` is display-only.
- **Depends on:** Phase 2 (meeting creation), Phase 5 (PDF identity block).
- **Recommendation (not approved):** adopt the PRD example, with a per-(unit, department, year) counter assigned in the database at scheduling time, and never reuse numbers.

## 5. Attendance statuses

- **Decision required:** Final list of attendance statuses.
- **Options (PRD):** Hadir, izin, sakit, tidak hadir, terlambat, online.
- **Consequences:** Affects an enum or lookup table, attendance reports, and the rule that "Terlambat" is impossible before a meeting starts. "Online" overlaps with meeting mode (luring/daring/hibrida); decide whether it is a status or a mode.
- **Depends on:** Phase 2 (participants), Phase 5 (attendance recap).
- **Recommendation (not approved):** keep the list, but treat "online" as a per-participant attendance *mode* rather than a status, so it does not conflict with "Hadir".

## 6. Action item verification

- **Decision required:** After the PIC marks an item done, who verifies it?
- **Options (PRD):** the task giver, the meeting leader, or a designated reviewer (§7 "Verifikasi").
- **Consequences:** Defines `verifier` assignment, the "Menunggu verifikasi" status, which role may set "Selesai", and the rule that completion needs evidence/notes. Without it, anyone could be allowed to close a task, or tasks could stall.
- **Depends on:** Phase 3 (actions), Phase 4 (notifications), Phase 5 (on-time metrics).
- **Recommendation (not approved):** default verifier is the meeting leader (or the task giver for direct instructions), overridable per item by a manager, and never the PIC.

## 7. Archive retention

- **Decision required:** How long to keep minutes, attachments and audit logs.
- **Options (PRD):** not specified.
- **Consequences:** Drives storage cost on free tiers, legal and Islamic-charity (zakat/wakaf) record-keeping duties, the purge job and the rule that permanent deletion is admin-only and audited (§10). The audit log is currently immutable, so a retention rule needs a deliberate, audited purge path.
- **Depends on:** Phase 2 (attachments), Phase 4 (audit), Phase 6 (backup/restore).
- **Recommendation (not approved):** do not delete anything automatically at launch. Have management and legal set periods per data type before Phase 6.

## 8. Notifications

- **Decision required:** In-app only for the MVP, or email from the start?
- **Options (PRD):** in-app only; in-app plus email (§16 lists email as MVP+).
- **Consequences:** Email needs a provider, a verified sending domain (depends on item 9), a quota plan and delivery-failure handling. Notification contents can reveal Rahasia meeting titles, so templates must respect classification.
- **Depends on:** Phase 4 (notifications), item 9.
- **Recommendation (not approved):** in-app first. Add email after the domain is settled, with titles omitted for Rahasia meetings.

## 9. Domain

- **Decision required:** Official domain or subdomain.
- **Options (PRD):** not specified.
- **Consequences:** Needed for Supabase Auth redirect URLs, invitation and reset-password email links, cookie scope and email sender verification (SPF/DKIM).
- **Depends on:** Phase 6 launch, and email in Phase 4 (item 8).
- **Recommendation (not approved):** a dedicated subdomain of an organization-owned domain.

## 10. Production hosting

- **Decision required:** A provider whose terms allow organizational use and fit the budget.
- **Options (PRD):** Vercel or an alternative. The PRD warns Vercel Hobby should not be assumed acceptable for organizations.
- **Consequences:** Cost, region and latency to Supabase, environment separation (dev/staging/production), and the backup/restore plan (free tiers should not be assumed to back up adequately).
- **Depends on:** Phase 6 (deployment, backup drill).
- **Recommendation (not approved):** confirm the provider's current terms and pricing directly before choosing, and plan a paid tier for production.

---

## Blocking order

Items **1, 2 and 4** block authorization, approval and meeting-number implementation and should be decided before Phase 2 write paths and Phase 4 are built. Items 5 and 6 block Phase 2 participants and Phase 3. Items 7–10 can wait until Phase 4–6 but should be scheduled.
