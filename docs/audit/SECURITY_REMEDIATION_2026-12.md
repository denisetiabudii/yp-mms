# Security remediation: session revocation, access delegation, confidential meeting ownership

Date: 2026-12-05.

## Root causes

**1. A revoked device keeps reading until its token expires.**
"Sign out other devices" only calls Supabase Auth `signOut({ scope: "others" })`, which deletes refresh tokens. The access
token already issued stays cryptographically valid. The database decides validity in `is_session_valid()`, which looks
only at `profiles.is_active` and `profiles.session_revoked_at`; the latter is set by administrator changes, never by
sign-out. Further gaps: `is_active_user()`, `my_role()`, `my_org_scope()`, `my_unit_ids()` check activity but not
revocation (and the policy `meeting_types_select` uses `is_active_user()`); the proxy repeats its own `iat` comparison.

**2. A grant confers management authority.**
`can_manage_meeting()` (and Demo `canManageMeeting`) is "can view + manager role + meeting in scope". An explicit grant
satisfies "can view", and there is no separate notion of who is responsible for a meeting.

**3. A confidential meeting can be left without a manager.**
Management authority is derived from visibility, and visibility of a Rahasia meeting can be revoked. No stored
responsibility exists, so nothing can be required to remain.

## Design

### Sessions
- `is_session_valid()` stays the single gate. A session is refused when the account is inactive, the session **started**
  at or before an administrator change, its `session_id` was signed out, or it started at or before a "sign out other
  devices" request and is not the session that made it.
- A session is identified by the `session_id` claim (UUID). Its start is the earliest `amr` authentication time,
  ignoring `token_refresh` entries. `iat` is never used, because every refresh renews it.
- **Fail closed:** no well-formed `session_id`, or no valid `amr` (absent, empty, not a list of entries with positive
  numeric timestamps, or only `token_refresh`), means the session is refused. Supabase documents `session_id` as always
  present and `amr` as optional.
- Verified with real Supabase tokens from password sign-in: `amr` and `session_id` unchanged across three refreshes; a
  token refreshed after either kind of sign-out is refused. **NOT TESTED:** invitation and password-recovery token
  compatibility. The test accounts have no mailbox (owner decision, 2026-12-05: deferred). If those tokens lack a valid
  `amr`, the user is refused rather than admitted; test one reset and one invitation with a real mailbox before relying
  on those flows.
- Application-owned tables `ended_sessions` and `session_cutoffs`, written only by two database functions. No Supabase
  Auth table is read.
- The activity helpers call the same gate. The proxy asks the database instead of comparing times itself.
- A signed-in user can still read their own profile row, so the app can explain why access ended.

### Responsibility (`meeting_managers`)
- A responsible manager is a listed user who is **eligible**: active, role Direktur Unit, Manager or Kepala Divisi, and
  the meeting's unit inside their scope. The creator is listed at creation.
- Only an eligible responsible manager can grant or revoke access and add, remove or transfer responsibility.
- Responsibility itself gives view access. A grant gives view access and nothing else.
- Rahasia meetings: only responsible managers can edit, cancel, change the roster or notulis. Umum and Internal
  meetings: any manager in scope still can, as before.
- **Behaviour change:** a manager who is merely a participant of a Rahasia meeting can no longer manage it, because
  editing its roster is itself a way of giving access.
- Changing a meeting to or from Rahasia requires responsibility.
- Super Admin and CEO are never eligible.

### Invariant
- Every non-deleted Rahasia meeting must keep at least one eligible responsible manager.
- Enforced by deferred constraint triggers on responsibility, meetings, profiles, assignments and organisation moves,
  serialised by an advisory lock, so concurrent removals cannot both succeed.
- Consequently, deactivating, re-roling or re-assigning the only responsible manager of a Rahasia meeting is refused
  until responsibility is transferred **by a responsible manager**.

**Recovery (owner decision, 2026-12-05):** a Super Admin may deactivate an unavailable or compromised sole manager
only through `admin_deactivate_with_replacement`, which assigns an eligible replacement for exactly the affected
Rahasia meetings and deactivates the account in one transaction. The old listing is removed, so reactivation does not
bring that authority back. The Super Admin sees meeting IDs only and gains no workflow, view or access authority.
Note: a Super Admin can also create or promote accounts that become eligible; that is an existing administrative power.

### Concurrency (review of the first version, rejected as WPCWVE)
- **G1:** `meeting_cancel` and `meeting_set_notetaker` now re-check authority after locking the meeting row. The other
  write functions already did (`meeting_save`, grant, revoke, manager changes) or check only after the lock.
- **G3:** every invariant trigger takes the serialising lock **before** it reads anything. Requires READ COMMITTED
  (the project's default).
- **G4:** `meeting_update` and `meeting_set_roster` are retired: they raise, and no role may execute them.
- Genuine concurrent tests: `npm run test:concurrency` (Docker, PostgreSQL 17, separate connections, 72 cases: 12
  authority cases and 60 orphan races). Against the first version the same tests reproduce G1 (3 cases) and leave
  meetings unmanaged (10 cases); that run hit its time limit after 42 cases.

### Existing data
The creator is listed where eligible. For a Rahasia meeting without an eligible creator, the leader is listed if
eligible. Otherwise nothing is assigned and the meeting is reported.

## Migrations (each approved and applied separately)

All three are applied to the preview database (2026-12-05) and their functions match the files.

| Migration | Approval | Supabase confirmation |
|---|---|---|
| `20261128000000_session_revocation` | HM3ZE4 | none asked |
| `20261129000000_meeting_managers` (first version WPCWVE rejected) | 7F3BC9 | AW4643 |
| `20261130000000_meeting_manager_invariant` | RFJBRS | TYP3BN |

## Limits
- Password-reset and invitation token compatibility is not tested (see Sessions).
- A deactivated or revoked token can still read its own profile row.
- Responsible managers are equals and can remove each other, including the creator (undecided policy).
- A unit-level Rahasia meeting may have no eligible replacement until a Super Admin assigns one.
- Holders of direct database owner access can bypass these rules.
- A sign-out performed directly against the Auth API, outside the application, does not mark the session; its access
  token lasts until expiry.
- Demo Mode has one local session per browser and no tokens, so there is nothing to revoke there.
