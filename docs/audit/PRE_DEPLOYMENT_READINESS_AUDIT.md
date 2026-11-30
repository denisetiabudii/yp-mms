# YP-MMS — Pre-Deployment Readiness Audit (Vercel Preview, Business Flow Preview)

Audit date: 2026-11-30 · AUDIT ONLY. Nothing was deployed, committed, pushed, or changed in Vercel/Supabase. Local builds and a throw-away local server (port 3101, stopped afterwards) were used for non-destructive verification.

## 1. Verified facts

| Check | Result | How |
|---|---|---|
| Unit/integration tests | 331/331 pass | `npx vitest run` |
| Types / lint | clean | `tsc --noEmit`, `eslint src tests` |
| Build, demo ON / demo OFF | both compile | `next build` |
| Build, demo ON **with empty Supabase variables** (simulated Preview) | compiles | `next build` with `NEXT_PUBLIC_SUPABASE_*` empty |
| Runtime of that build (`next start`) | `/demo` → 307 `/demo/login`; `/demo/login`, `/demo/dashboard` → **200**; `/`, `/login`, `/forgot-password`, `/dashboard`, `/meetings`, `/users`, `/auth/confirm` → **500 Internal Server Error** | `curl` against local server |
| Secrets in client bundle | none found (`sb_secret`, `service_role` absent from `.next/static`); `SUPABASE_SECRET_KEY` used only by `src/lib/supabase/admin.ts` (`server-only`) | grep + code read |
| Demo isolation | No direct `supabase`/`fetch` reference in `src/app/demo`, `src/components/demo`, `src/data/demo`, `src/lib/demo`, `src/domain`. **Correction (2026-11-30, production-deploy review):** a transitive import-graph check (132 files reachable) shows one server-side module reachable through the shared `AppHeader`: the logout server action `src/lib/auth/actions.ts` → `supabase/server.ts`. The demo passes its own client-side `onSignOut`, so the action is not invoked in demo, and it only affects the caller's own session. `proxy.ts` cites `tests/unit/demo-isolation.test.ts`, which does **not exist**. `src/proxy.ts` exempts only exactly `/demo` and `/demo/...` and only when the flag is the exact string `true`; look-alikes (`/demonstration`, `/DEMO`) stay protected (`tests/unit/demo-proxy.test.ts`). | code + tests |
| Demo OFF behaviour | `/demo` layout answers 404; the controller is replaced by an empty stub via `next.config.ts` alias so demo code is not shipped | `tests/unit/demo-gating.test.ts`, config read |
| Demo reset | Only clears the visitor's own LocalStorage; no network call | `docs/demo-mode/README.md`, isolation tests |
| `vercel.json`, `.vercel/`, `engines` | **None present** | file search |
| Vercel project settings, env scoping, deployment protection, plan | **NOT VERIFIED** (no access; not changed) | — |
| Browser walkthrough today | **NOT RE-RUN** | prior-session evidence only |

## 2. Demo isolation and exposure assessment

* **Data isolation (as built): good.** The demo tree is client-only (Zustand + LocalStorage). A visitor cannot reach or modify Supabase data through `/demo/*`.
* **Real data risk is configuration-driven, not code-driven.** The same deployment also contains the real application (`/login`, `/users`, `/organization`, audit export). User administration and organization pages are **database-backed** (`users-db.ts`, server actions); meeting-module pages still read prototype dummy data (`src/lib/meeting-data/server.ts`: "Saat ini selalu dummy"). If the Preview is given real Supabase variables, anyone holding real credentials could use the real admin screens on that URL, and visitors see a live login form that is not part of the demo. If the variables are absent, those routes return 500 (verified above), which is isolated but ugly.
* **Credentials.** Eight public demo accounts on `@demo.invalid` (documented, A14). Passwords are in the client bundle by design; they unlock nothing but local data. Acceptable for an isolated Preview.
* **Hiding ≠ security.** All destructive demo operations are domain commands that re-check authorization; production security remains Supabase Auth + RLS (not changed, not tested here beyond existing DB conformance tests).
* **Indexing.** No `robots`/`noindex` metadata in code. Vercel normally adds `X-Robots-Tag: noindex` to Preview deployments, but that is platform behaviour and is **NOT VERIFIED**.
* **Hygiene.** `.mcp.json` is untracked and **not ignored**; it holds the real Supabase project reference (no token found). It must not be committed.

## 3. Findings

| ID | Pri | Area | Evidence | Expected | Actual | Impact | Action | Blocks? |
|---|---|---|---|---|---|---|---|---|
| DEP-01 | **P1** | Source control | `git ls-files src/app/demo src/data/demo src/domain src/components/demo` = **0** tracked files; 125 modified + 51 untracked; last commit `b45a09b` (CODEOWNERS) | Preview built from a Git branch contains Demo Mode | A Vercel deployment from the current remote state would contain **no Demo Mode** (and no current feature work) | Preview shows nothing useful | Owner reviews and commits the work to a dedicated preview branch (excluding `.mcp.json`); then deploy that branch | **Yes** |
| DEP-02 | **P1** | Environment configuration | `env.local.example`, `next.config.ts`, `src/lib/demo/config.ts`, `src/proxy.ts`, runtime test above | Preview: `NEXT_PUBLIC_DEMO_MODE_ENABLED=true` at **Preview scope only**; **no** production Supabase URL/keys/secret in the Preview scope (or a separate non-production project) | Not verifiable from the repo. If real variables are present the real login/admin is exposed; if the flag is also set at Production scope, `/demo` goes public in production (client-only, low harm but unintended) | Isolation of real data and clear separation | Configure as stated; set the flag **before** the build (it is inlined at build time, redeploy after any change); record the screenshot of the env scope in the checklist | **Yes (until confirmed)** — becomes **P0** if real credentials are in the Preview scope |
| DEP-03 | P2 | Entry point | runtime test: `/` and `/login` → 500 when Supabase vars are empty | A visitor opening the bare Preview URL sees something meaningful | Raw 500 | Poor first impression if the bare URL is shared | Share **`https://<preview>/demo`** only; optionally (post-approval) add a root redirect to `/demo` for Preview | No (if `/demo` URL is used) |
| DEP-04 | P2 | Access/plan | not verifiable | Mr. Nurwan can open the link | Vercel Deployment Protection may require a Vercel login; PRD §20.2 #10 warns that the Hobby plan may not suit organizational use | Cannot open / terms | Confirm protection mode (shareable link or bypass) and plan with the owner | No (confirm before sending) |
| DEP-05 | P2 | Demo activation | `docs/demo-mode/README.md`; LocalStorage store | Visitor lands in a populated demo | Each browser must click **Aktifkan Demo → Muat Data Demo**; data is per browser; a stale stored dataset version blocks activation until **Reset** | Facilitator must pre-load; edits never sync between presenter and viewer | Write a 3-step start script; use a private window per session; reset before the session | No |
| DEP-06 | P2 | Meeting-module data layer | `meeting-data/server.ts` | — | Production module pages = prototype data; demo = full workflows | Preview shows target flows, not DB-backed behaviour | State this at the start | No |
| DEP-07 | P2 | Presentation reliability | Prior sessions (browser) | Every role flow works | Not re-run today | Residual risk | Do one dry run per role the day before | No |
| DEP-08 | P3 | Hygiene | `.mcp.json` untracked, not ignored | Never committed | Real project ref present | Disclosure of project identifier | Add to `.gitignore` or keep out of the commit | No |
| DEP-09 | P3 | Runtime pinning | no `engines`, no `vercel.json` | Reproducible Node version | Vercel default | Low | Pin later | No |
| DEP-10 | P3 | Indexing | no `noindex` in code | Not indexed | Platform default unverified | Low | Verify the header once deployed | No |

Presentation-reliability notes (no blockers found): feedback modals block the background and need one click on **Mengerti** (acceptable, announce it); destructive actions always ask for confirmation; no runtime errors in tests/builds; responsive layouts were verified at 1400/820/390 px in earlier sessions.

## 4. Checklist

### Must fix / confirm before deployment
1. Commit the work (without `.mcp.json`) to a preview branch and deploy that branch — **DEP-01**.
2. Confirm Preview scope contains the demo flag and **no** real Supabase credentials; confirm Production scope does not contain the flag — **DEP-02**.
3. Share the `/demo` URL, not the bare domain — **DEP-03**.

### Recommended before deployment
4. Confirm Deployment Protection / plan terms (DEP-04). 5. Dry-run each role (DEP-07). 6. Prepare the activation/reset script (DEP-05).

### Safe to defer until after feedback
Meeting-type/settings admin, decision attributes, per-type templates, CEO dashboards, attachments, notification email, Node pinning, root redirect.

### Needs Mr. Nurwan
See `BUSINESS_DECISIONS_FOR_MR_NURWAN.md`.

## 5. Which workflows can be demonstrated now

| Workflow | Ready? | Notes |
|---|---|---|
| Login and role switching (8 roles) | Yes | Public demo accounts |
| Create meeting (Manager) → invitations | Yes | Show scope-limited participant lists |
| Calendar / meeting list scoped per role | Yes | |
| Start/finish meeting | Yes, as "Kontrol Mode Demo" | BIZ-03 |
| Attendance (staff own, manager list) | Yes | |
| Minutes draft → submit (Notulis) → approve/revise/reject (Pimpinan) | Yes | Approval blocked until needs-action decisions have action items |
| Decisions → action items (create, progress, evidence, verify, rework) | Yes | Create a task live so the verifier has a login |
| Notifications (detail-first, mark read, act) | Yes | |
| Confidential meeting access (Rahasia + explicit grant) | Yes | Seed has `[DEMO] Rapat Rahasia Direksi LAZ` |
| Organization/users/audit (Super Admin) | Yes | Super Admin sees administration only; workflow menus/pages are hidden (BIZ-10 resolved) |
| Reports/dashboard per role | Yes, basic | No CEO-specific dashboard |
| Printing minutes/reports | Yes | Verified via real PDF output |
| Per-type minute templates, decision ownership, email, attachments | **No** | Disclose |

### Suggested sequence
1. Super Admin: organization tree, users, roles (30 s, no content). 2. Manager: create a meeting (Program) → invitations. 3. Staff: notification detail → attendance. 4. Manager/Pimpinan: start/finish meeting. 5. Notulis: draft and submit minutes with a needs-action decision. 6. Pimpinan: attempt approve (blocked) → Manager creates the action item → approve. 7. Staff (PIC): progress + evidence → Pimpinan (verifier): verify/rework. 8. Direktur Unit: confidential meeting + explicit access grant, scope differences. 9. CEO: cross-unit view, no automatic Rahasia. 10. Reports/dashboard/archive/print.

## 6. Final recommendation

**READY AFTER SPECIFIC FIXES.**

Reasoning: the product logic needed for a business-flow conversation is present, tested (331 tests) and isolated from Supabase in code. The two P1s are about *how* it is deployed, not what it does: the work is not in Git (DEP-01) and the Preview environment must be proven to hold no real credentials (DEP-02). Both are quick but cannot be waived, and neither was verified here because they depend on actions in Git and Vercel that this audit was forbidden to take.

Conditions to proceed: DEP-01 and DEP-02 closed and recorded; the `/demo` URL shared; the assumptions list (`BUSINESS_DECISIONS_FOR_MR_NURWAN.md`) presented as "to be confirmed".
