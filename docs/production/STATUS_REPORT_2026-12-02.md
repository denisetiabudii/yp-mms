# YP-MMS: Production Database Status Report

Date: 2 December 2026. Scope: production database and meeting module, Supabase preview project `lilwtmuciqsaftoysama`.

## 1. Summary

- The meeting module (create, update, cancel, roster, attendance, people directory) is built and tested on in-memory PostgreSQL. **It is not applied to Supabase and not verified against real Supabase or PostgREST.**
- Database work is now organised by business function under `supabase/modules/`, with a single migration runner. Fresh-install and controlled-upgrade paths pass on in-memory PostgreSQL.
- **The one blocker:** every real write to Supabase is declined before it reaches the database. Reads work. Migrations 8, 9 and 10 are therefore still unapplied.
- **The system is not production-ready.** Real-database, PostgREST, concurrency and several business modules are unverified or missing.

## 2. Status by state

| Item | Implemented | Tested locally | Applied to Supabase |
|---|---|---|---|
| Auth/session, organisation, user admin, audit (migrations 1 to 7) | yes | yes (in-memory PostgreSQL) | **yes** (applied by hand earlier) |
| Meetings: read model + RLS (migration 8) | yes | yes | **no** |
| Meetings: write functions (migration 9) | yes | yes (34 tests) | **no** |
| People directory functions (migration 10) | yes | yes (10 tests) | **no** |
| Server actions, reader, directory, create form, detail controls | yes | unit tests with fake clients | not applicable (need 8 to 10 first) |
| Function-based database layout and migration runner | yes | fresh install, per-module and global verify, upgrade path | not applicable |
| Modules 06 to 10 (minutes, decisions/actions, notifications, archive, reports) | **no database objects** | not applicable | not applicable |

Local automated checks at last run: 517 tests in 37 files pass; type-check, lint and both production builds (Demo Mode on and off) pass.

## 3. The Supabase write blocker

**Verified facts**
- Project is `lilwtmuciqsaftoysama`; `transaction_read_only = off`; `apply_migration` and `execute_sql` are both available.
- A temporary write probe (temp table inside a rolled-back transaction) was declined **four times** with `{"status":"declined","message":"SQL execution was declined."}`.
- Controls: a read, a read containing DDL words in a string, and `begin; select 1; rollback;` all run. Only real DDL is declined, so the decision depends on the SQL content, not on the tool as a whole.
- Nothing changed in the database. The pre-migration backup is intact and verified.

**Documented (Supabase docs)**
- The server has its own confirmation for destructive SQL, through MCP form elicitation, used by `execute_sql` and `apply_migration`. It is separate from the client's tool approval.
- Where the client does not support form elicitation, or the confirmation is skipped, the tools follow their normal execution path without the extra confirmation.
- What a decline does for SQL is not documented.
- Supported options: `read_only`, `project_ref`, `features`, `skip_elicitations` (accepts `execute_sql` and `apply_migration`; does not bypass permissions or authentication).
- Sources: [Supabase MCP Server](https://supabase.com/docs/guides/ai-tools/mcp), [SQL confirmations do not appear in your MCP client](https://supabase.com/docs/guides/troubleshooting/sql-confirmations-do-not-appear-in-your-mcp-client-sQf7Kp).

**Hypotheses (unconfirmed)**
- This session runs in the VS Code extension, which user-filed reports say auto-declines MCP elicitation without showing a dialog. Those issue pages could not be fetched, so this is unverified.
- Connecting the MCP in the CLI would not change the client used by this session.
- The origin of the exact message text "SQL execution was declined." is not documented.

**Recommended path**
1. Start a Claude Code CLI session in a terminal, run the single write probe there, and approve the dialog if it appears.
2. If the CLI also auto-declines, use the documented scoped option: keep `project_ref`, do not set `read_only`, add `skip_elicitations=execute_sql` (not `apply_migration`), and keep Claude Code's per-call tool approval on so each SQL statement is still reviewed before it runs. This is a trade-off: the server-side confirmation is replaced by approval of the exact SQL.
3. Check for a duplicate Supabase connector (for example a claude.ai connector) so it is clear which connection applies.

## 4. Migration readiness (8, 9, 10)

- Target confirmed. Baseline: 7 tables, 2 profiles, 23 audit rows, 14 organisation nodes, 0 name collisions with the new objects.
- Backup: `C:\Users\denib\yp-mms-backups\2026-12-02-pre-migration\` (data JSON with matching fingerprints, baseline fingerprints, copies of all migration files).
- SQL scan: no `DROP`, `TRUNCATE` or `ALTER` on existing objects. The only `DELETE` is the runtime roster update inside `meeting_set_roster`.
- Execution plan: `docs/production/SUPABASE_PREVIEW_MIGRATION_PLAN.md`. Method: plain SQL execution, one file at a time, each its own transaction, with verification after each. No `db push`.
- After migrations: run `supabase/modules/verify-all.sql`, compare existing-object fingerprints to the baseline, then real-database tests.

## 5. Database architecture delivered

- Layout: `supabase/modules/<module>/` with `manual.sql`, `migrations/`, `verify.sql`, `README.md`. Modules 00 to 10; dependency map in `supabase/modules/README.md`.
- One canonical source per migration. `supabase/migrations/` is generated byte-identical copies (`npm run db:assemble`, checked by `npm run db:check`). Migration contents are unchanged from the originals.
- Runner: `npm run db:apply -- --url "$DATABASE_URL"` (needs `psql`), tracks applied migrations by checksum in `yp_meta.migrations`, refuses changed or out-of-order migrations, supports `--baseline-through` for hand-built databases. **The `psql` path itself has not been run** (no `psql` here); only the logic is tested.
- Verification: per-module `verify.sql` plus generated `verify-all.sql`, each check labelled structural or behavioral, with PASS, FAIL, PARTIAL or NOT VERIFIED. Behavioral checks run in a rolled-back sub-transaction and store no data.

## 6. Not yet verified (do not treat as ready)

1. Real Supabase and PostgREST behaviour, including the nested select used by the meeting reader.
2. Production meeting workflows end to end against a real database, and in a browser.
3. The `psql` migration runner on a disposable PostgreSQL.
4. Concurrency (parallel creates with the same request ID, stale-version updates, cancel versus update).
5. Modules 06 to 10 do not exist in the database.
6. Independent security monitoring, alert delivery, log retention and backups on the platform.
7. Hosting-database portability (`auth.uid()`, identity provider, roles): documented, not done.

## 7. Open business decisions (unchanged, unresolved)

- PD-10: whether participants are restricted by unit.
- MW-1 to MW-6: who creates and manages meetings; creator access to Rahasia meetings; attendance window and absence notes; when migrations are applied; who sees the list of all users; final hosting database.
- Meeting number format (PRD section 20.2 no. 4), open-ended meetings (derived 18), guest participants (N1), approval flow, retention, notification channels.

## 8. Next steps in priority order

1. Resolve the write approval (section 3), run the single probe, then apply migrations 8, 9 and 10 one at a time with verification.
2. Real Supabase and PostgREST integration tests.
3. Production meeting workflow tests (create, edit, cancel, roster, attendance) in a browser.
4. `psql` runner test on a disposable PostgreSQL.
5. Concurrency and authorization tests on a real database.
6. Build modules 06 to 10 from the documented requirements, once their blocking decisions are made.

## 9. Constraints honoured

No deployment, commit or push. No migration applied. No credentials read, no service keys, no `db push`, no workaround of the approval system. Demo Mode and all security-simulation and notification work are unchanged and independent of Supabase.
