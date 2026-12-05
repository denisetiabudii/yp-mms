# Codebase structure and duplication audit

Date: 2026-12-05. Scope: `src/`, with references checked in `tests/`, `scripts/`, configuration and docs.
Method: import graph from every Next.js entry file, search for indirect references (aliases, dynamic imports,
configuration, tests that read source files), and comparison of identical definitions and repeated blocks.

## Structure and responsibilities

| Directory | Responsibility | Notes |
|---|---|---|
| `src/app/(dashboard)` | Production routes, screens and server actions | Route-colocated components are the Next.js convention and stay here |
| `src/app/demo` | Demo Mode routes | Reuses production screens with Demo data |
| `src/app/{login,forgot-password,reset-password,auth}` | Authentication routes | |
| `src/components/<area>` | Shared UI by area | `ui` holds generic primitives |
| `src/domain` | Demo business logic: commands, policy, selectors, validation, security simulator | Production authorisation does not come from here; it is in the database |
| `src/lib/auth`, `src/lib/supabase` | Session, roles, capabilities, Supabase clients | |
| `src/lib/*-data` | Production reads and database mapping | One folder per feature |
| `src/lib/*.ts` | Shared vocabulary, formatting, and prototype (sample) data | Mixed; see technical debt |
| `src/data/demo` | Demo seed and local store | |

The layering is sound. No imports are broken. A large reorganisation is not justified.

## Duplication findings and decisions

| # | Finding | Decision |
|---|---|---|
| 1 | Confirmation dialog logic exists twice: `useConfirmDialog` (used) and `createConfirmFlow` (used only by tests) | Consolidate: the hook uses the flow, so the tests cover the real dialog |
| 2 | Notification titles, kinds and date arithmetic repeated in Demo selectors, production model and `lib/notifications` | Consolidate shared vocabulary; keep the two data paths separate |
| 3 | `login-form.tsx` has its own older copy of the email input handling in `lib/auth/email.ts`; `login/actions.ts` repeats the format check | Consolidate |
| 4 | Mascot layout repeated on login and forgot-password | Consolidate |
| 5 | Identical `Field` component and form class strings in several screens | Consolidate, strings unchanged |
| 6 | Identical helpers: `byId`, `ROMAN`, `positionId`, `dateOf`; meeting field mapping repeated in `meeting-data/write.ts`; form error type repeated | Consolidate |
| 7 | `MEETING_MANAGER_ROLES` defined in Demo policy and production capabilities | One definition; Demo and production enforcement stay separate |
| 8 | Unused files: `components/ui/{avatar,breadcrumb,dropdown-menu,select}.tsx`, `lib/users.ts`, `lib/supabase/client.ts` | Delete (no import, alias, configuration, test or doc reference) |

## Deliberately kept

| Item | Reason |
|---|---|
| `components/demo/demo-controller-off.tsx` | Used through a build alias in `next.config.ts` |
| `lib/utils.ts` | Referenced by `components.json` (component generator) |
| `lib/search/*` | Not imported by the app, but a hardened, tested server action named in the security catalogue; wiring or removing it is a product decision |
| Identical admin route layouts | Each is a security gate that should stay visible at its route |
| `error.tsx` and `global-error.tsx` | Next.js requires the global one to stand alone |
| Two email patterns (`lib/auth/email.ts`, `lib/users-db.ts`) | Different strictness; merging changes validation |
| Demo and production permission checks, audit and notification writers | Different security boundaries and persistence |
| SQL migrations, flat copies and module sources | Generated copies checked by `npm run db:check`; history is never edited |

## Result (2026-12-05)

All decisions above were carried out. No route, database object, permission rule or stored data changed.

**One behaviour difference:** the sign-in email field now uses the same cleaning as the other sign-in screens, so a
pasted "Name <address>" or "mailto:" value, or full-width characters, is tidied instead of kept as typed.

| Change | Files |
|---|---|
| Moved | `components/demo/confirm-flow.ts` to `components/feedback/confirm-flow.ts` |
| Added | `components/auth/mascot.ts`, `components/ui/form-field.tsx`, `components/ui/form-styles.ts`, `tests/unit/shared-modules.test.ts` |
| Deleted | `components/ui/avatar.tsx`, `breadcrumb.tsx`, `dropdown-menu.tsx`, `select.tsx`, `lib/users.ts`, `lib/supabase/client.ts` |
| Test updates | Import path of the confirmation flow (2 files); notification title assertion now reads `lib/notifications.ts` |

Verification: 673 tests, typecheck, lint, `npm run db:check`, builds with Demo Mode off and on, no unresolved imports,
all eight roles signed in and opened their screens without errors, and the revoke dialog behaved as before.
Demo Mode screens were covered by tests and the Demo build, not by a browser run.

## Remaining duplication and technical debt

- List screens repeat filter, tab and pagination markup (meetings, minutes, decisions, tasks, approvals, archive, users).
- Demo pages keep a few local class strings; admin layouts repeat on purpose.
- `domain/security/engine.ts` and `types.ts` repeat the incident field list.
- `login-form.tsx` still holds the password cleaning rule; the reset and invite forms do not use it (noted in the file).
- Large files worth splitting when next changed: `minute-editor.tsx`, `new-meeting-form.tsx`, `security-console.tsx`,
  `users-view.tsx`, `domain/commands/meetings.ts`.
- `src/lib` mixes shared vocabulary with prototype sample data (`meetings.ts`, `minutes.ts`, `actions.ts`,
  `notifications.ts`). Separating them would touch most screens and should follow when production data replaces them.
- `lib/search` (owner decision, 2026-12-05): keep it as a tested, not yet integrated capability. Do not connect it to the
  header until global search behaviour and the visibility rules by role and for confidential meetings are defined.
- `toUpdateArgs` builds arguments for `meeting_update`, which signed-in users can no longer call; it remains as the base of
  `toSaveArgs`.
