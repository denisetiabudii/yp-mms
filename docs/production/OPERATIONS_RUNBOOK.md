# Operations runbook: backup, restore, deployment, UAT

Draft, 2026-12-05. **None of these procedures has been rehearsed.** Items marked "decide" need an owner.

## Backup

1. Confirm which Supabase plan the production project uses and what automatic backups it includes (decide).
2. Before every schema change, take a logical dump of the database with the Supabase CLI and store it encrypted, outside the repository.
3. Record date, operator, size and checksum.
4. Auth users are part of the platform backup; confirm they are included before relying on it.
5. There are no uploaded files today. If attachments are added, they need their own backup.

## Restore drill

1. Restore the latest dump into a **separate, empty** project. Never restore over production to test.
2. Apply nothing else. Compare row counts for `profiles`, `meetings`, `meeting_minutes`, `action_items`, `audit_logs`.
3. Run the global verification script (`verify-all.sql`, see `supabase/modules/INSTALL.md`) against the restored project; every module must report no FAIL.
4. Sign in with a test account and open one meeting, minute and task.
5. Record duration and findings. Repeat at least before go-live (frequency: decide).

## Deployment

1. Checks: `npm test`, `npx tsc --noEmit`, `npx eslint .`, `npm run db:check`, `npm run test:concurrency`, `next build`.
2. Production build with `NEXT_PUBLIC_DEMO_MODE_ENABLED=false`.
3. Environment variables are set in the host, never committed.
4. Database first, application second. Migrations are applied one at a time with approval; see `supabase/modules/INSTALL.md`. The CLI history table of the preview project is empty: do not use `supabase db push` there.
5. Configure the production domain in Supabase Auth redirect settings (domain: decide).
6. Turn on leaked-password protection in Supabase Auth (reported as off by the security advisor).
7. Keep at least two Super Admin accounts held by different people (PRD §19).
8. Rollback: redeploy the previous application version. Schema changes have manual rollback notes at the end of each migration file; restoring data uses the backup.

## UAT

Use `docs/testing/MANUAL_UAT_CHECKLIST.md` and `docs/testing/PRODUCTION_ROLE_TEST_MATRIX.md`, with named testers for each of the eight roles (decide). Include password reset and invitation with real mailboxes, which have not been tested. Sign-off: owner and Pak Nurwan (decide).
