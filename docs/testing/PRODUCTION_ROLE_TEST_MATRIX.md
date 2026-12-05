# Production role test matrix

Reference: Demo Mode rules (`src/domain/policy.ts`, `src/domain/capabilities.ts`). Written 2026-12-05.
"Rules" below describe the behaviour after migrations 20 to 22 (all applied to the preview database on 2026-12-05). The "verified" sections record what was actually tested signed in; anything not listed there was covered only by automated tests or not at all.

## Rules that apply to every role

- A person involved in a meeting (leader, notulis, participant, explicit grant, responsible manager) can view it, including Rahasia.
- An explicit grant gives view access and nothing else.
- Umum: anyone belonging to the meeting's unit. Internal: CEO, Direktur, Manager or Kepala Divisi whose scope covers the meeting's node.
- Rahasia: involvement, grant or responsibility only. Super Admin and CEO get no automatic access.
- **Responsible manager:** a listed person who is active, has the role Direktur Unit, Manager or Kepala Divisi, and has the meeting's node in scope. The creator is listed when the meeting is created.
- Only responsible managers grant or revoke access and add, remove or transfer responsibility.
- Rahasia: only responsible managers edit, cancel, change the roster or notulis. Umum and Internal: any manager in scope still does.
- Every Rahasia meeting keeps at least one eligible responsible manager, also when cancelled. Deactivating, re-roling or re-assigning the only one is refused.
- Recovery: a Super Admin may deactivate a sole responsible manager only together with an eligible replacement, and gains no view or workflow authority.
- A session ends on deactivation, role or assignment change, sign-out, or "sign out other devices"; old and refreshed tokens are refused on the next request.
- Minute draft: written only by the meeting's currently assigned notulis; readable by whoever can view the meeting.
- Start and finish: the meeting's leader or a manager of it.

"Scope" = the assigned organisation node and everything below it.

## By role

| Role | Views (besides meetings they are involved in) | Creates | Edits / manages | Approves | Administers |
|---|---|---|---|---|---|
| super_admin | Umum only if assigned to the unit; no Internal or Rahasia by role | Nothing | Nothing by role; never a responsible manager | Nothing by role | Users, roles, organisation, audit log; deactivate-with-replacement |
| ceo | Umum of own units; Internal in scope (group assignment = all units) | No meetings | No meetings; direct-instruction tasks (Demo) | Nothing by role | No |
| direktur_unit | Umum of unit; Internal in scope | Meetings in scope; tasks | Umum/Internal in scope: edit, cancel, roster, attendance, notulis, start/finish. Rahasia and access/responsibility: only when responsible | Minutes only if leader of that meeting | No |
| manager | Same pattern as direktur, narrower scope | Meetings in scope | Same rule as direktur, narrower scope | Same | No |
| kepala_divisi | Same pattern, division scope | Meetings in scope | Same rule as direktur, division scope | Same | No |
| notulis | Umum of unit | No meetings | Draft and (later) submission only where assigned as notulis; attendance of that meeting | No | No |
| staff | Umum of unit | No | Own attendance; progress on own tasks (Demo) | No | No |
| pimpinan_rapat | Umum of unit | No | Start/finish meetings it leads | Minutes of meetings it leads | No |

Approval, amendment and tasks depend on the person's part in the meeting, not on the role name.

## What Production implements today

| Capability | Production |
|---|---|
| View rules, create, edit, cancel, roster, attendance, start/finish, notulis | Implemented, enforced in the database |
| Minute draft | Implemented |
| In-app meeting notifications | Implemented |
| Explicit access grant and revoke (responsible managers) | Implemented, with revoke confirmation |
| Responsible managers: add, remove, transfer; Super Admin recovery | Implemented, enforced in the database |
| Immediate session revocation | Implemented, enforced in the database |
| Users, roles, organisation, audit log (Super Admin) | Implemented |
| Minute submission, approval, revision, amendment | Implemented and verified live |
| Tasks, notes without assignment, task notifications | Implemented and verified live |
| Meeting numbers, assignment history, absence notes | Implemented and verified live |

Feature-by-feature status: `docs/production/PRD_FEATURE_TRACKING.md`.

## Verified live after migrations 20261201000000 to 20261205000000 (2026-12-05)

Internal meeting in the test department; leader pimpinan_rapat, notulis notulis, participant staff. "refused" includes "not found" where the account cannot see the meeting.

| Action | Allowed | Refused |
|---|---|---|
| Submit minutes | notulis | all seven others |
| Approve, revise, reject | pimpinan_rapat (leader) | all seven others |
| Amend approved minutes | leader | manager, staff |
| Create task or note from the meeting | direktur_unit, manager, notulis, pimpinan_rapat | super_admin, ceo, kepala_divisi, staff |
| Direct instruction | ceo, direktur_unit | the other six |
| Update progress | PIC | supporter |
| Verify or return | the verifier | PIC, manager, ceo, super_admin |
| Reassign, cancel | verifier, or director for a direct task | PIC |
| Read assignment history | super_admin | staff, manager |
| Write an absence note | own row; notulis any row | another participant's row |

Super Admin saw no meeting, minute or task. Kepala Divisi (below the test department) saw none of this meeting's records. Absence notes are readable by anyone who can view the meeting.
Not exercised live: the overdue reminder (a past deadline cannot be created), Kepala Divisi acting on a meeting in its own division, confidential-meeting tasks (automated tests only).

## Verified after migrations 20 to 22 (2026-12-05)

Signed-in test accounts against the preview database. "API" means the database API called with the account's real session; "screen" means the local app in a browser.

### Session revocation (migration 20)
| Check | Result |
|---|---|
| "Sign out other devices" and sign out: old and refreshed tokens, reads and writes | refused (API; app buttons in two browsers) |
| Requesting session and new sign-ins | work |
| Deactivate, then reactivate | old sessions stay refused; new sign-in works |
| All eight accounts sign in | yes |
| Password reset and invitation links | **NOT TESTED** (test accounts have no mailbox) |

### Access and responsibility (migrations 21 and 22)
| Account | Verified live | Result |
|---|---|---|
| manager, as creator and responsible manager | list, grant, add, remove, transfer; removing self while sole | allowed; sole self-removal refused |
| direktur_unit, holding only a grant | views; grant, revoke, add, remove, cancel, set notulis | views; all six refused |
| direktur_unit, as sole responsible manager | deactivation, role change, assignment removal, direct assignment delete (all by Super Admin) | all refused |
| super_admin | grant, see an uninvolved Rahasia meeting, become responsible | refused or nothing readable |
| super_admin, recovery | no replacement, ineligible replacement, self as replacement; then an eligible one on the Users screen | first three refused; last succeeded; Super Admin still sees nothing; title not shown |
| ceo | grant on an uninvolved Rahasia meeting | refused |
| pimpinan_rapat, staff | proposed as responsible manager or replacement | refused |
| manager | calling the Super Admin recovery | refused |
| staff, pimpinan_rapat | another person's attendance on a meeting without a notulis | refused (own attendance allowed) |
| Replaced account after reactivation | old token; responsibility; view of that meeting | refused; not restored; none |
| Two managers removing each other or themselves at once (6 rounds) | meeting left unmanaged | never |

Not exercised live under the new rules: kepala_divisi and notulis authority actions (covered by the automated parity and database tests).

**Replacement candidates can be empty.** For a meeting at unit level where only the director is eligible, the recovery panel offers nobody; a Super Admin must first give another eligible role an assignment covering that unit.

## Earlier verified behaviour, all eight roles (2026-12-05, after migrations 18 and 19)

Signed-in test accounts on the local app against the preview database. "Pass" means the observed behaviour matched the Demo rule.

| Role | Create meeting | Edit / cancel | Rahasia, not involved | Umum (test unit) | Workflow menus and pages |
|---|---|---|---|---|---|
| super_admin | refused, no button: pass | none by role | nothing readable, pages blocked: pass | not visible (no assignment): pass | hidden and blocked, lands on Organisation: pass |
| ceo | refused, page redirects: pass | none | nothing readable, not found: pass | visible (group scope): pass | open |
| direktur_unit | own unit: pass; other unit refused: pass | executed in scope: pass; other unit refused: pass | nothing readable, not found: pass | visible: pass | open |
| manager | own department: pass; above it refused: pass | executed in scope: pass; unit-level meeting refused: pass | involved only when part of the meeting (creator gets a grant): pass | visible: pass | open |
| kepala_divisi | own division: pass; outside refused: pass | offered for own division; cancel executed: pass; edit not executed | nothing readable, not found: pass | visible: pass | open |
| notulis | refused, page redirects: pass | none | involved case only (sees it) | visible: pass | open |
| staff | refused, page redirects: pass | none; edit page refused: pass | involved case only (sees it) | visible: pass | open |
| pimpinan_rapat | refused, page redirects: pass | none; starts meetings it leads | involved case only (sees it) | visible: pass | open |

### A. Kepala Divisi creation
Creates inside own division; refused elsewhere; creator has edit, start, cancel, notulis and access controls. Pass.

### B. Rahasia meetings
- Uninvolved Super Admin, CEO, Direktur Unit and Kepala Divisi: zero rows through the database API (meeting, agenda, participants, minutes, notifications, access list), no title or notification search hits, and absent from dashboard, list, calendar, notifications, minutes, decisions, tasks, approvals, archive, reports, participants and direct links. Anonymous: refused. Control: involved Staff sees it.
- Grant and revoke (rule since replaced, see above): managers who can view only; duplicates and non-managers refused; direct table writes refused; grantee notified; revoked user loses access.
- Audit: label "Rapat Rahasia", no meeting content and no cancellation reason (from migration 18 onward).

### C. Deactivated account (Staff test account; reactivated and active afterwards)
| Check | Result |
|---|---|
| Open browser session | sent to the sign-in page, no content |
| Old access token | no meeting, organisation, position, setting, assignment, access or notification rows; rename and writes refused; **own profile row still readable** |
| Old refresh token | refused |
| New sign-in | refused by the sign-in service (user_banned), API and app |
| Other accounts | unaffected |
| After reactivation | new sign-in works; old browser session and old tokens stay refused |

Only the Staff account was deactivated live. A deactivated and a session-revoked Super Admin are covered by automated database tests.

### D. Director and Manager edit and cancel
Fields, agenda and participants persisted; cancelled meetings are not upcoming and refuse start, roster, notulis and draft changes. Notifications followed Demo rules (a newly added person receives the schedule-change notice instead of an invitation when the schedule also changed). Audit rows name the actor. Cancellations made before migration 18 still carry the reason in the audit log.

## Known limitations and open items

**Sessions and accounts**
- A deactivated or revoked token can still read its own profile row (needed so sign-in can detect deactivation).
- Signing out directly through the Supabase Auth API, outside the app, does not revoke access tokens already issued.
- A session without a valid session id and sign-in time is refused. Reset and invitation tokens have not been tested for this.
- Accounts deactivated before 2026-12-05 are not blocked at the sign-in service until deactivated again.
- A blocked account sees a general "cannot sign in" message, not "account deactivated".

**Meeting responsibility**
- Responsible managers are equals: any one can remove another, including the creator (undecided policy).
- A Super Admin can create or promote accounts that then become eligible; that is an existing administrative power.
- Whoever holds direct database owner access can bypass these rules.
- Demo Mode has one local session per browser, so session revocation has no Demo equivalent.

**Discrepancies with Demo**
| # | Demo | Production | Status |
|---|---|---|---|
| D1 | Super Admin without involvement sees only administration menus | same | fixed 2026-12-05 |
| D2 | Create buttons hidden from roles that cannot create | same for meetings | fixed 2026-12-05 |
| D3 | Managers grant and revoke access | same | fixed 2026-12-05 |
| D4 | Decision owner can be any active user | only meeting participants | open |
| D5 | Audit names people for roster and notulis changes | no names (confidentiality rule) | intentional |
| D6 | Minute, task and deadline notifications | meeting notifications only | open |
| D7 | role-permissions.ts text says a unit director may approve minutes | behaviour is leader only | open (S3) |
| D8 | No permanent user deletion | Production offers it | open |
| D9 | Audit shows the real title of Rahasia meetings | neutral label | intentional |

Superseded: minute approval and tasks are live; see "Verified live after migrations 20261201000000 to 20261205000000" above.

## History: first verification run (2026-12-05, before the fixes above)

Eight test accounts exist, one per role. Login details are only in `.local/TEST_ACCOUNTS.local.md` (ignored by Git).
Placement: Super Admin none; CEO group; Direktur and Pimpinan Rapat in `[UJI] Unit Pengujian`; Manager, Notulis and Staff
in `[UJI] Departemen Pengujian`; Kepala Divisi in `[UJI] Divisi Pengujian` below it.

Probe meeting: Internal, test department, created by the Manager; leader Pimpinan Rapat, notulis Notulis, participant Staff.

| Role | Sign-in, role shown | Admin screens | New-meeting form | Sees probe meeting | Controls offered | Draft | Invitation card |
|---|---|---|---|---|---|---|---|
| super_admin | yes | open | refused | no (not found) | - | not found | none |
| ceo | yes | denied | refused | yes | none | read only | none |
| direktur_unit | yes | denied | shown | yes | edit, start, cancel, set notulis | read only | none |
| manager | yes | denied | shown | yes | edit, start, cancel, set notulis | read only | none (creator) |
| kepala_divisi | yes | denied | shown | no (not found) | - | not found | none |
| notulis | yes | denied | refused | yes | own attendance | **can write** | yes |
| staff | yes | denied | refused | yes | own attendance | read only | yes |
| pimpinan_rapat | yes | denied | refused | yes | start, own attendance | read only | yes |

Actions performed:

| Action | Result |
|---|---|
| Kepala Divisi creates a meeting in the department above the division | refused |
| Manager creates a meeting at unit level, above the department | refused |
| Direktur creates a meeting in a real unit | refused |
| Notulis saves a draft | saved, persists |
| Staff reads that draft; saves own attendance; opens the edit page | read only; saved; refused |
| Pimpinan Rapat starts and finishes the meeting | done |
| Manager after finish | no edit; may still change the notulis; cannot write the draft |

**Not tested:** Kepala Divisi creating inside its own division; Rahasia meetings; deactivated account; Umum visibility per
unit; Direktur or Manager editing and cancelling (offered, not executed here); approval and task capabilities (not built).

### Discrepancies observed in that run

- D1 confirmed: Super Admin sees workflow menus such as "Rapat" although nothing is visible there.
- D2 confirmed: the new-meeting page is reachable by roles that are then refused.
- CEO (group scope) sees Internal meetings of real units as well; this matches the Demo rule and is expected.

## Verified live after migrations 20261206000000 to 20261210000000 (2026-12-05)

Rules changed by these migrations replace any earlier row above:
- **Super Admin** has no meeting or task access at all, including by involvement or grant, and cannot be added to one.
- **Direct instructions** follow the PIC's organisation scope.
- **Reports** are for ceo, direktur_unit, manager and kepala_divisi.

### Page and feature check, all eight accounts signed in

No error screen, sample data or "not enabled" notice on any page visited.

| Role | Menu items | Reports | New meeting | Notes |
|---|---|---|---|---|
| super_admin | 3 (Organisasi, Pengguna, Audit Log) | page unavailable | page unavailable | every workflow address shows "Halaman tidak tersedia"; user search, settings, audit role filter present |
| ceo | 10 | shown | redirected | |
| direktur_unit | 10 | shown | form with "Sampai Selesai" and grouped picker | |
| manager | 10 | shown | same | create and edit of an open-ended meeting performed |
| kepala_divisi | 10 | shown | same | meeting outside the division: "Data tidak ditemukan" |
| notulis | 9 | redirected | redirected | saved minute detail fields; approved roster locked |
| staff | 9 | redirected | redirected | approved roster locked; no early "Terlambat" |
| pimpinan_rapat | 9 | redirected | redirected | printed approved minute to PDF |

### Direct database calls (publishable key, real sessions)

| Check | Result |
|---|---|
| Super Admin reads meetings, participants, agendas, minutes, tasks, updates, notes | 0 rows each |
| Super Admin attendance, people lists; anyone adding Super Admin | refused |
| Direct task: Super Admin as PIC; director with a PIC outside scope; manager creating one | refused |
| "Terlambat" before start; "Izin" or "Sakit" without reason | refused |
| Attendance on approved minutes; direct table write | refused |
| Sign-in audit written by owner only; anonymous or user-recorded failure | refused |
| Super Admin settings by ceo, manager, staff; out-of-range value; direct table write | refused |
| Unit participant placements: manager yes (without Super Admin); staff, ceo, notulis, super_admin | refused |
| Submitting a task without evidence where the unit requires it | refused |

Concurrency (local PostgreSQL 17, separate connections): 76 of 76 cases, including attendance against minute approval and meeting start.

**Not tested:** password reset and invitation with real mailboxes; direct-instruction visibility between two different real units (the test accounts share one unit; covered by automated database tests).
