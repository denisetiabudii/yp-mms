# YP-MMS — Phase 1 database design

Source of truth: PRD v1.0 (sections 5, 8, 10, 12, 15, 20.2). This document covers what exists, what was
added in Phase 1 / stage 1, what is planned, and which decisions still need approval.

## 1. PRD §12 entity coverage

| PRD entity | Status | Notes |
|---|---|---|
| organizations, units, departments, divisions | **Exists** as one table `org_nodes` | Single adjacency tree (`kind` = grup/unit/departemen/divisi). Deliberate deviation from four tables: one recursive scope query, no cross-table joins. Enforced by `org_nodes_guard`. |
| positions | Exists | |
| profiles | Exists | `role` + `is_active`; role/active not writable by clients. |
| user_assignments | Exists | Many-to-many user ↔ org node ↔ position. Basis of scope (`my_org_scope()`). |
| roles / permissions / role_permissions | **Not built** | RBAC is the `app_role` enum. Fine for MVP; see open decision D8. |
| system_settings | Exists as `app_settings` | Holds the assumed answers to PRD §20.2. |
| audit_logs | Exists | Append-only, written only via `write_audit()`. |
| meeting_types | **Added (stage 1)** | Seeded with the five templates the UI already uses. |
| meetings | **Added (stage 1)** | |
| meeting_participants | **Added (stage 1)** | |
| meeting_agendas | **Added (stage 1)** | |
| meeting_access | **Added (stage 1)** | Explicit grants; audited by trigger. |
| meeting_minutes, minute_versions | Phase 3 | |
| meeting_decisions, approvals | Phase 3 | |
| action_items, action_assignees, action_updates | Phase 4 | |
| attachments | Phase 5 | Needs a private Storage bucket + signed URLs. |
| notifications | Phase 5 | |

## 2. Relationships (stage 1)

```
org_nodes 1──N meetings            (ON DELETE RESTRICT; unit/dept/division only, never the group)
meeting_types 1──N meetings        (RESTRICT)
profiles 1──N meetings             as leader_id (RESTRICT), created_by (RESTRICT), notetaker_id (SET NULL)
meetings 1──N meeting_participants (CASCADE)      profiles 1──N meeting_participants (RESTRICT)
meetings 1──N meeting_agendas      (CASCADE)      profiles 1──N meeting_agendas.owner_id (SET NULL)
meetings 1──N meeting_access       (CASCADE)      profiles 1──N meeting_access.user_id (CASCADE)
```

`RESTRICT` on people is intentional: meeting history must survive. A user who has led/attended a meeting
cannot be hard-deleted; deactivate them instead (PRD §10, soft delete). `admin_delete_user` will surface
a foreign-key error for such users — see remaining gaps.

## 3. Constraints and rules enforced in the database

| Rule | Mechanism |
|---|---|
| End after start | `meetings_time_order` check |
| Meeting owned by unit/department/division, active | `meetings_guard` trigger |
| Leader / notetaker / participants must be active users | `meetings_guard`, `meeting_participants_guard` |
| Cancelled ⇔ has timestamp and a reason ≥ 5 chars | `meetings_cancel_consistent` check |
| Meeting number unique when present | partial unique index |
| One row per participant per meeting | `unique (meeting_id, user_id)` |
| Attendance value must be one configured in `app_settings.attendance_statuses` | `meeting_participants_guard` |
| Agenda position unique, re-orderable in one transaction | deferrable unique constraint |
| Soft delete only | `deleted_at`; `DELETE` is not granted to clients |
| Access grants are audited | `meeting_access_audit` trigger → `write_audit()` |

Indexes: `meetings(org_node_id)`, `meetings(starts_at desc) where deleted_at is null`, `meetings(leader_id)`,
`meetings(notetaker_id)`, `meeting_participants(user_id)`, `meeting_access(user_id)`.
Title search currently uses `ILIKE`; add a `pg_trgm` index when the dataset warrants it (Phase 5).

## 4. Authorization model

Identity is always `auth.uid()`. No policy or function compares a display name.
Single source of truth: `public.can_view_meeting(meeting_id)`; every child-table policy delegates to it.

```
can_view_meeting(m) =
      valid session (active account AND token not revoked)      -- is_session_valid()
  AND meeting not soft-deleted
  AND ( leader OR notetaker OR participant OR has meeting_access grant
        OR (umum     AND meeting's unit is one of my units)
        OR (internal AND my role in (ceo, direktur_unit, manager, kepala_divisi)
                     AND meeting's org node is inside my scope) )
```

Visibility matrix (verified by `tests/db/meetings-rls.test.ts`):

| Viewer | umum | internal | rahasia |
|---|---|---|---|
| Leader / notetaker / participant / explicit grant | yes | yes | yes |
| Staff in the same unit, not invited | yes | no | no |
| Staff of another unit | no | no | no |
| Manager of a sibling department (same unit) | yes | no | no |
| Unit director (scope covers the node) | yes | yes | no |
| CEO assigned to the group node | yes | yes | no |
| Super admin | no (no assignment) | no | no |
| Deactivated user / revoked session / anonymous | no | no | no |

Soft-deleted meetings are invisible to everyone. An unknown id and a forbidden id are indistinguishable
(both return no row / `false`), so IDOR probing leaks nothing.

Writes: **closed**. Clients have `SELECT` only on the five meeting tables (`INSERT/UPDATE` on `meeting_types`
for super admins). Phase 2 adds the mutation path (server actions calling `SECURITY DEFINER` functions or
narrowly scoped policies), with the rules above re-validated on the server.

All helper functions are `SECURITY DEFINER` with `search_path = ''`; internal ones
(`org_node_unit`, guards, audit trigger) are not executable by clients; public ones are executable by
`authenticated` only (never `anon`).

## 5. Decisions that still need approval (PRD §20.2 and new)

The implementation uses the **strictest** reading of the PRD for each item so that nothing is exposed by
accident. Each is isolated so that changing it later is a small, tested change.

| # | Decision | Currently implemented (interim) | Where to change |
|---|---|---|---|
| D1 | CEO / super admin access to meeting content (PRD 20.2 #1) | No automatic access to rahasia; CEO sees umum + internal via group-level assignment; super admin sees nothing without an assignment or invitation | `can_view_meeting()` |
| D2 | Approval chain (20.2 #2) | Not implemented (Phase 3) | — |
| D3 | Classification levels (20.2 #3) | Three levels as in PRD §15.1 | `meeting_classification` enum |
| D4 | Meeting number format (20.2 #4) | `meeting_number` nullable; assumption in `app_settings.meeting_number_format`; generator in Phase 2 | Phase 2 function |
| D5 | Attendance statuses (20.2 #5) | Seven statuses from `app_settings` | `app_settings` row |
| D6 | Action-item verification (20.2 #6) | Not implemented (Phase 4); setting assumes separate verifier | — |
| D7 | Which roles count as "authority over scope" for **internal** meetings | ceo, direktur_unit, manager, kepala_divisi with node inside their scope; staff/notulis only when invited | `can_view_meeting()` |
| D8 | "Same unit" meaning for **umum** | Anyone assigned inside the meeting's unit (or holding a covering scope) | `can_view_meeting()`, `my_unit_ids()` |
| D9 | May a meeting belong to the root group (e.g. a group-wide CEO meeting)? | No: unit/department/division only | `meetings_guard` |
| D10 | Is the meeting creator automatically "involved"? | No; a creator who is not leader/participant must be granted explicitly (Phase 2 can auto-grant) | Phase 2 |
| D11 | `pimpinan_rapat` is a global role in the enum but the PRD treats it as per-meeting | Per-meeting leadership comes from `meetings.leader_id`; the global role grants nothing | review `app_role` |
| D12 | Retention of minutes, attachments, audit logs (20.2 #7) | None; nothing is purged | Phase 7 |

## 6. Test strategy

* **Database tests** (`tests/db`): PGlite (in-process PostgreSQL 17) with a small Supabase `auth` shim.
  The real migrations from `supabase/migrations` are applied in order; tests switch to the `authenticated`
  / `anon` role and set the JWT claims, so real RLS and grants are exercised. The shim copies Supabase's
  default privileges so a migration that forgets a `REVOKE` fails. Every test runs in a rolled-back transaction.
  No network, no Docker, no real project.
* **Unit tests** (`tests/unit`): the request proxy (default deny, deactivation, revoked sessions, fail-closed),
  the open-redirect guard, and the search server action (mocked Supabase client).
* **Mutation check**: weakening `can_view_meeting()` (CEO opening rahasia, removing the session check) or
  granting `INSERT` makes the suite fail, which confirms the tests detect regressions.
* **Limits of PGlite**: it is PostgreSQL, but not Supabase. PostgREST, Supabase Auth and Storage are not
  present. Before launch, the same SQL tests should also run against a local Supabase (Docker) or a throwaway
  staging project.
