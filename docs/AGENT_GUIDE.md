# Agent guide

Rules for every AI coding agent working in this repo (Claude Code, Codex, Cursor, Copilot and others).
Read this before starting a task. If a rule here conflicts with what you were asked to do, stop and
ask the owner instead of picking one.

## 1. Architecture and source of truth

**Current** · [App Router](../src/app) → [screen components](../src/components) →
[plan store](../src/hooks/use-plan.ts) → browser storage. The screens and store import
[mock data](../src/lib/mock) directly. [Setup](../src/components/layout/RequireSetup.tsx)
checks whether a plan exists. [PlannerPage](../src/components/auth/Access.tsx) checks
account access on the server first. Privileged timetable reads are pending.

**Pilot** · [Next.js on Vercel](INFRASTRUCTURE.md#pilot-runtime) verifies the Supabase
session before serving cached terms. Only the importer publishes datasets. The browser
calculates clashes and keeps account-scoped picks. Sharing writes a separate snapshot.

| Topic | File |
| --- | --- |
| Scope, milestones, data model, open questions | [`docs/PLAN.md`](PLAN.md) |
| SRS v2.3 requirements, priorities and current pilot scope | [SRS cross-reference](SRS.md) |
| Environment boundaries, configuration and planned deployments | [Infrastructure](INFRASTRUCTURE.md) |
| School sign-in, email delivery, sessions and acceptance tests | [Authentication](AUTHENTICATION.md) |
| SIT launch, ownership changes and retirement of staging | [Migration and handover](MIGRATION.md) |
| Colours, type, spacing, components, states, copy | [`design.md`](../design.md) |
| Database schema and releases | [Migration workflow](DATABASE_MIGRATIONS.md) and [SQL migrations](../supabase/migrations) |
| Runtime payloads | [Zod schemas](../src/lib/schemas) and [inferred types](../src/lib/types.ts) |
| Planner logic | [Selections](../src/lib/plan.ts), [edits](../src/lib/plan-edits.ts), [clashes](../src/lib/clash.ts), [calendar](../src/lib/calendar.ts), [timetable](../src/lib/timetable.ts) |
| Figma (visual reference only; `design.md` wins where they differ) | [Design file](https://www.figma.com/design/9TL0oku3XrjJV9QHju3fzg/BACMODS-%E2%80%93-High-fidelity?node-id=1-5) · [Prototype](https://www.figma.com/proto/9TL0oku3XrjJV9QHju3fzg/BACMODS-%E2%80%93-High-fidelity?node-id=19-984) |

If your change makes one of these wrong, update it in the same change and say so. Never change
`design.md` or `docs/PLAN.md` silently.

## 2. Environment and commands

Windows 10, PowerShell, Node.js 24, npm. Use `npm run dev` for everyday UI and planner work.
Lint, type checks, unit tests and the Next.js build also run without Docker.

GitHub Actions runs Docker-backed browser tests. Use Docker locally to reproduce that
job or to run disposable Supabase for migrations and auth tests with Mailpit. Keep resets
and experiments local. The planned [shared staging site](INFRASTRUCTURE.md#deployment-workflow)
is for checking merged changes against hosted services with approved testers.

| Command | Does |
| --- | --- |
| `npm ci` | Install dependencies from `package-lock.json` |
| `npm run dev` | Next.js dev server |
| `npm run build` | Production build |
| `npm run lint` | ESLint |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run test` | Vitest (pure logic in `src/lib/`) |
| `npm run test:auth` | After build, run Chromium against a loopback Auth fixture and Next.js on port 3217 |
| `docker compose up --build -d` | Serve the app on `localhost:3000` from the Docker image (`docker compose down` stops it) |
| `npx playwright install chromium firefox webkit` | Install Playwright's Chromium, Firefox and WebKit |
| `npm run test:e2e` | Playwright flows at 390 px; `@layout` tests also at 768, 1024 and 1440 px, `@a11y` scans also at 1440 px. `@browsers` tests also run on Firefox, on Chrome and Edge, which must be installed, and on Android and iPhone profiles (except `@keyboard` tests). Start the container at `localhost:3000` or set `PLAYWRIGHT_BASE_URL`. |
| `npm run db:start` / `db:stop` | Local Supabase (needs Docker Desktop) |
| `npm run db:reset` | Recreate local DB from migrations + `supabase/seed.sql` |

**First staging demo.** Deploy the planner with bundled synthetic data and hosted tester
authentication. Leave `published_datasets` empty. Defer the importer and backend timetable
reads until the team agrees on the schema. Keep direct fixture reads for the demo.
After review, use the [shared term reader](PLAN.md#timetable-data-access) with synthetic
staging publications and independently approved production inputs.
The [admin panel](PLAN.md#proposed-admin-panel)
is for discussion at the demo. Wait for professor approval before implementing it.

Run the CI checks locally.

```powershell
npm ci
npm run lint
npm run typecheck
npm run test
npm run build
```

### Secret checks before pushing

Use [Gitleaks](https://github.com/gitleaks/gitleaks) at the version pinned in the
[guard workflow](../.github/workflows/guards.yml). Stage the intended files first,
including new files. From the repository root, run the first two checks before
committing and the history scan after committing, before pushing.

```powershell
git diff --cached --check
gitleaks git --staged --redact=100 --ignore-gitleaks-allow .
gitleaks git --redact=100 --ignore-gitleaks-allow '--log-opts=--all --root --diff-merges=first-parent --no-ext-diff --no-textconv' .
```

The history scan covers commits reachable from local refs. Use a full checkout
with current remote refs. The staged scan covers pending additions to the index.
Neither includes untracked files. The GitHub guard separately scans the PR commit range.
Stop on a finding or scanner error. Report the scope and result in the PR validation
notes without printing matched values. If a real credential was exposed, notify the
owner privately and arrange rotation before continuing.

### Browser and Auth checks

To reproduce the S1 browser job locally, pass the checked-out commit to the image build and enable the Playwright check
that compares the page's `bacmods-git-commit` metadata with `git rev-parse HEAD`.

```powershell
npx playwright install chromium firefox webkit
$env:BACMODS_GIT_COMMIT = git rev-parse HEAD
docker compose up --build -d
curl.exe --fail --silent --show-error --output NUL --max-time 3 --retry 30 --retry-delay 1 --retry-max-time 90 --retry-all-errors http://localhost:3000/
$env:PLAYWRIGHT_EXPECT_BUILD = '1'
npm run test:e2e
docker compose down
```

The [auth tests](../supabase/tests) require a fresh Next.js build and a disposable local Supabase stack with default ports
and an empty tester list. The SQL assertions roll back. The direct signup test creates synthetic
users and Mailpit messages on the disposable runner. It also starts Next.js on loopback port
3217 and waits through one resend interval to test repeat signup. Never run it against hosted projects or
an existing development database. See the `auth-db` job for the exact commands.
If local signup sends a default link, check that Kong serves the confirmation template
and restart only the local Auth container as in CI. Auth can cache a fallback during
[startup](https://github.com/supabase/cli/issues/4668).

GitHub Actions runs `checks` on pull requests and pushes to `main`, then runs `e2e` and `auth-db`.
Markdown-only pull requests skip both integration jobs. All three jobs use Node.js 24,
cache npm downloads and check out the event SHA. On a pull
request, that SHA identifies GitHub's test merge commit, so the Docker image stamp and Playwright's
expected revision match. The browser job installs Playwright's headless Chromium shell, Firefox and WebKit, waits
for HTTP readiness and uploads available reports and traces on failure. CI and the Docker image
install packages without npm's audit and funding checks. [CI workflow](../.github/workflows/ci.yml)

The pull-request guards run Gitleaks, check changed paths against the data and environment-file
rules below, and run `npm audit` on the lockfile. Audit findings are reported without blocking the
merge. [Guard workflow](../.github/workflows/guards.yml)

CI currently stops at testing. A successful build does not deploy the app. The planned
[deployment workflow](INFRASTRUCTURE.md#deployment-workflow) uses separate GitHub environments.
Keep deployment credentials out of pull requests and local tests.

## 3. Hard rules

These are never acceptable, whatever the task says.

**Data**
- Use synthetic timetables in development, CI and staging. Leave existing personal Supabase
  projects and datasets untouched. Approved student and staff testers may use their own SIT
  inboxes for staging authentication and controlled delivery checks.
- Treat [tester membership](AUTHENTICATION.md#managing-staging-testers) as private operational
  data. Start the list empty. Operators enter addresses directly in staging. Never request real
  addresses in chat or put them in migrations, seeds, environment variables, logs, screenshots
  or PRs. Use synthetic accounts and a local inbox for automated tests.
- Keep real APA workbooks, programme structure PDFs, screenshots of those sources and
  extracted records outside the local checkout, including ignored paths. Handle them only
  in an authorised workspace. Keep private material and student data out of Git, issues,
  PRs, logs, test evidence and prompts to other tools or services.
- Use clearly synthetic examples in docs, fixtures, seeds and snapshots. Keep the existing
  ignore rules for `*.xlsx`, `*.csv` and `/data/`. The bundled timetable schema is provisional
  for production. Follow the [delivery sequence](PLAN.md#delivery-sequence) for the demo.

**Secrets**
- Supabase Auth owns passwords, verification codes and sessions. Keep plaintext passwords, OTPs,
  refresh/access tokens and SMTP credentials out of BACMODS admin views, plan records, logs,
  analytics, screenshots and CI traces. Use synthetic accounts and a local test inbox in CI.
  Support staff may need verification status; an admin screen must never reveal a student's password
  or code. Restrict mail and auth project administration to approved operators.
- `SUPABASE_SECRET_KEY` and `REVALIDATE_SECRET` are server-only. Never prefix them with
  `NEXT_PUBLIC_`, log them, or return them from a route.
- `src/lib/supabase/server.ts` must `import "server-only"` and must never be imported from a client
  component.
- Never commit `.env.local` or any `.env*` file except `.env.example`.
- Use the publishable key for user sign-in. Enforce [project eligibility](AUTHENTICATION.md#eligibility-by-environment)
  at signup and recheck the current verified account server-side on every protected request,
  even on cache hits. Staging requires an active full-address match. Never infer production
  access from staging. Keep privileged dataset access separate from the user session.

**Database**
- Follow the [six-step migration workflow](DATABASE_MIGRATIONS.md). Create new files with
  `npx supabase migration new <name>`. Never edit committed migrations or change hosted schemas
  manually. Keep routine tester membership changes separate from schema changes.
- Apply only merged, tested revisions to hosted projects. Verify the target and dry run before
  each approved push. Validate staging before seeking separate production approval.
- Every table has RLS enabled. Browser roles (`anon`, `authenticated`) get no grants unless
  `docs/PLAN.md` says so. Reads and writes go through server code with the secret key.

**Outward actions** (only when the owner asks in this session)

Planning documents do not authorise cloud changes. Check the target project against the
owner's request before acting. Staging and SIT production have separate projects and credentials.

- Pushing to `main`, force-pushing, or rewriting history.
- Deploying to Vercel production, or changing Vercel/Supabase project settings.
- Running the importer or migrations against the cloud Supabase project.
- Publishing a dataset (`publish`).

## 4. Next.js 16

Next.js 16 has breaking changes to APIs, conventions and file structure that most training data
doesn't know about. Before writing code, read the guide for the API you are about to use in
`node_modules/next/dist/docs/` (bundled with the installed version), and follow its deprecation
notices.

`agentRules: false` in `next.config.ts` stops `next dev` from writing its own block into
`AGENTS.md`. Keep it off; this section replaces that block.

- `cacheComponents` is on. Fetch term data in server components through a cached function tagged
  per term; `/api/revalidate` invalidates the tag.
- Add `"use client"` only to interactive leaf components. Keep pages and layouts as server
  components.
- Writes (share codes) go through route handlers in `src/app/api/`, validated with Zod and rate
  limited.

## 5. Data rules

- Zod schemas are the contract. The importer validates before insert, the server parses the stored
  jsonb, and the client parses share-code payloads. Types come from `z.infer`, not hand-written
  duplicates.
- Normalise module codes (trim, uppercase, no spaces) before any comparison or join.
- Times are `"HH:MM"` strings in Singapore time. Week numbers are teaching weeks from the calendar
  file; convert to dates only through the calendar helpers. `.ics` events use `TZID=Asia/Singapore`.
- Every import is a new version. Never mutate a published dataset in place.
- Clash detection checks day, time overlap **and** week overlap. A quiz in week 6 does not clash
  with a lab in weeks 1–5.

## 6. UI rules

- Render planner pages inside `AppFrame` and the Setup page inside `SetupFrame`. The mock-data
  shell opens the sign-in preview. **Open sample planner** goes to `/setup`. For staging and the
  real-data pilot, show Supabase Auth sign-in or registration before Setup, then restore the signed-in
  account's local plan if present. Keep the root layout's route slot unconditional so Next.js can
  validate instant navigation for each page.
- Use the tokens from `design.md` via Tailwind theme classes. No raw hex values, ad-hoc font sizes
  or one-off shadows in components.
- Accent-coloured text uses the `*-text` tokens. Readable text is never `text/tertiary`.
- Mobile first: build and check at 390 px wide. The content column is centred and capped on wider
  screens until the desktop layout is designed.
- Component files keep the Figma component names (`ClassRow`, `SectionOption`, `WeekBlock`…), so a
  designer and an agent mean the same thing.
- Copy for empty, error, offline and update states comes from `design.md` §7. Don't invent new
  wording; if none fits, add it to `design.md` and say so.
- Accessibility is part of done: every control works by keyboard, has a visible focus ring and an
  accessible name; status is never shown by colour alone; motion respects
  `prefers-reduced-motion`.

## 7. Code conventions

- TypeScript strict. No `any`, no `@ts-ignore` without a comment saying why.
- Import with the `@/` alias for `src/`.
- Pure logic (clash detection, auto-pick, `.ics`, share-code encoding, calendar maths) lives in
  `src/lib/` with no React or Next imports, and has Vitest tests beside it (`*.test.ts`).
- Browser tests run on phone-size Chromium by default. Tag one `@browsers` only if it covers a main
  journey or behaviour that differs between browsers, because the tag adds up to five more runs.
- Components stay presentational where possible; state lives in a small number of hooks/stores.
- Don't add a dependency without saying why in the commit or PR. Prefer what's already in the stack
  (`docs/PLAN.md` §3).

## 8. Definition of done

Before saying a task is finished:

1. Check whitespace and [scan for secrets](#secret-checks-before-pushing). Run
   `npm run lint`, `npm run typecheck` and `npm run test`. Record each result.
2. New logic in `src/lib/` has tests, including the edge cases named in `docs/PLAN.md`.
3. UI changes were checked in a browser at 390 px, and for clashes, empty and error states where
   relevant. Say what you checked and what you couldn't.
4. The matching checkbox in `docs/PLAN.md` is ticked.
5. Report honestly: if something fails or wasn't verified, say so.
6. `checks`, `e2e`, `auth-db` and the pull-request guards must pass when applicable before merging.

## 9. Git

### Branches and pull requests

- `main` is the only permanent branch. Use short-lived branches and PRs. The planned
  [deployment workflow](INFRASTRUCTURE.md#deployment-workflow) uses GitHub environments
  for automatic staging and [manual production releases](MIGRATION.md#production-release)
  of specific accepted commits. Do not create persistent environment branches.
- **All work happens on a branch, never on `main`.** That covers features, bug fixes, docs, chores
  and config, however small.
- Name the branch after the type of work: `feat/s1-shell`, `fix/clash-week-overlap`,
  `docs/agent-guide`, `chore/vitest-setup`.
- Work reaches `main` only through a pull request. Never commit to, push to, or merge into `main`
  directly.
- Before starting, check the current branch. If you're on `main`, create a branch first.

### Commit messages

Every commit has a title line, a blank line, then a summary of 3–5 sentences:

```
feat: add week view with clash highlighting

Adds the WeekView component, which renders a Mon–Fri grid from the selected sections. Sessions
are placed by start and end time, and clashing sessions get the danger outline from design.md.
Clash detection now checks teaching-week overlap, so a week-6 quiz no longer clashes with a
weeks 1–5 lab. Tested with Vitest and checked at 390 px in the browser.
```

- **Title:** Conventional Commits prefix (`feat:`, `fix:`, `docs:`, `chore:`, `test:`,
  `refactor:`) plus what was done, in the imperative, under 72 characters.
- **Summary:** 3–5 sentences on what actually changed and why. Cover what a reviewer can't see at
  a glance in the diff, such as behaviour changes, decisions made, and how it was checked. Don't
  list file names or repeat the title.
- Small commits that each build. Don't mix formatting churn with behaviour changes.

## 10. When unsure

Check the open questions in `docs/PLAN.md` §7 first. If the answer isn't there, ask the owner and
don't guess, especially about data formats, what SIT allows, or anything a student might register
from.
