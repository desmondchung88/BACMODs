# BACMODS — Project Plan

_Last updated: 2027-01-02_

## 1. What we're building

A timetable planner for SIT **Applied Computing (BAC)** students (NUSMods-style). A student picks
their intake and trimester, gets the modules that apply to them, chooses a class section for each lesson type,
sees a week/day timetable with clashes flagged, can auto-pick a clash-free combination, and
exports or shares the result.

**Provisional target** · Weeks 5–6 of AY2026 T2 (1–14 February 2027), subject to professor
feedback, SIT approvals and acceptance checks. Confirm the registration date separately.
The pilot spans M1–M7, including auto-pick, sharing and calendar export. See the
[SRS requirements and pilot scope](SRS.md) for requirement IDs and priorities.

### Current position

| Status | Scope |
| --- | --- |
| Implemented | Next.js shell, synthetic data, browser plans, clash logic, mock sharing, CI, dataset migration and [database eligibility checks](AUTHENTICATION.md#project-policy-and-hook) |
| Next · M2 | Deploy and verify [school sign-in](AUTHENTICATION.md) on [shared staging](INFRASTRUCTURE.md#deployment-workflow). Auth can proceed independently of the importer. |
| Staging setup | The Gmail mailbox, Singapore Supabase project and Vercel project exist. GitHub restricts staging to `main`. The [email limits](AUTHENTICATION.md#staging-settings) were saved and the signup and recovery templates configured. Deployment, inbox delivery and recovery remain unverified. |
| Pending | Real inputs and importer, protected dataset reads, automatic deployments and [SIT launch](MIGRATION.md). |

### Delivery sequence

Use one permanent branch, `main`. Short-lived branches reach it through PRs.
The two [deployment environments](INFRASTRUCTURE.md#deployment-workflow) select
the target projects. Only staging will deploy automatically.

| Phase | Timetable source | Ready to move on when |
| --- | --- | --- |
| 1. Professor demo | Keep the [bundled synthetic term](../src/lib/mock/dataset.ts). Leave staging `published_datasets` empty. | Testers can use hosted Auth, SMTP and the planner. Discuss inputs, privacy, hosting and the [admin panel](#proposed-admin-panel) with professors. |
| 2. Staging integration | After review, agree on the schema, apply reviewed migrations and publish synthetic terms in staging Supabase. Connect the planner through the [data access layer](#timetable-data-access). | A replacement import updates the planner without a redeploy. Failed imports preserve the last publication. Test access, version changes and saved picks. |
| 3. SIT launch | Rebuild the accepted revision for a separate production project with the same agreed schema. After SIT approval, import real inputs there. Staging stays synthetic. | Complete M3–M7 and verify the release and production data independently before opening access. |

The demo needs no data provider refactor, importer or admin panel. Wait for explicit
professor approval before implementing the panel. Follow M0 and M7 for real inputs.

## 2. Data sources and how they join

These are expected inputs. The [current schema](../src/lib/schemas/dataset.ts) supports the
synthetic planner and remains provisional for production. Confirm formats and mappings in M0.

| Source | Format | Gives us | Lacks |
|---|---|---|---|
| APA timetable | Excel | Module code, lesson type, section/group, day, time, venue, teaching weeks | Title, credits, mandatory/optional, intake |
| Registrar programme structure | PDF (AY2025, AY2026) | Module code, title, credits, mandatory/optional, which year/trimester, per intake | Any timing |
| SIT academic calendar | Web/PDF | Trimester start dates, teaching weeks, recess, public holidays | — |

**Join key:** `MODULE CODE` (APA) ↔ module code (programme structure).

Notes and decisions:
- **Scope: BAC only.** Only the Applied Computing programme structure is extracted. The data model
  keeps a `programme` field so other programmes can be added later without a migration, but the UI
  doesn't show a programme picker.
- **Programme structure PDFs.** After approval, extract and hand-check each intake's BAC
  curriculum in the authorised workspace outside the checkout. Repeat for each revision.
- **APA cadence:** ideally one file per academic year covering T1–T3, but APA may also issue a file
  per trimester. The importer accepts either: a yearly file is split by trimester into three term
  datasets; a trimester file updates just that term. Re-issued files for an already published term
  become a new version (see "Versions" below).
- **Missing venues.** Keep the session and display “Venue TBA” until a later import supplies a room.
- **Versions.** A replacement upload creates a complete unpublished version for each affected
  term. Validate it and review the differences before publication. A failed import leaves
  the last published version available.
  Publishing a new version replaces the old one for that term. The app shows the dataset version and
  date. If a selected section changes time or venue, keep it selected and flag the change.
  If it disappears, retain the original pick, mark it as removed and let the student choose
  a replacement. Preserve their other picks in both cases.
- **Intake decides curriculum:** a student who entered in AY2025 follows the AY2025 structure even
  when taking classes in AY2026. Setup must ask for intake AY, not just current AY.
- **Calendar:** planned `calendar/<AY>.json` inputs cover each trimester, recess and public
  holidays. The current [calendar schema](../src/lib/schemas/dataset.ts) models the first
  Monday, teaching-week count and recess breaks. Holiday handling is pending.
- **Code normalisation:** normalise codes before joining (trim, uppercase, strip spaces). The importer
  must print a **join report**: APA codes with no curriculum entry, and curriculum modules with no
  APA classes this term. Never silently drop rows.
- **Data boundaries.** Follow the [source material rules](AGENT_GUIDE.md#3-hard-rules).
  Only synthetic fixtures belong in the repo. Importer tests generate a temporary workbook.

## 3. Tech stack

| Layer | Choice | Notes |
|---|---|---|
| Language | TypeScript throughout | App, importer, tests |
| App framework | **Next.js 16 (App Router) + React 19** | Already scaffolded. Kept over Vite: the Supabase secret key must stay server-side, `/api/revalidate` and share-code storage need server routes, and Vercel runs it natively |
| Styling | Tailwind CSS v4 | Design tokens from `design.md` go in `@theme` in `globals.css`; Inter via `next/font` |
| Schema / validation | Zod | One schema shared by importer (validate before insert), server (parse the jsonb) and client (parse share payloads) |
| Importer | exceljs | Reads the APA `.xlsx` |
| Data / hosting | Supabase + Vercel | Dedicated BACMODS staging and separate SIT production projects |
| Delivery | GitHub Actions + Vercel CLI | Existing CI, planned automatic staging and manually approved production |
| Tests | Vitest (logic), Playwright (key flows at 390, 768, 1024 and 1440 px) | |
| Design | `design.md` | Single source of truth. Figma is a visual reference for layout and flows, not kept in sync |

## 4. Architecture

[Runtime diagram](INFRASTRUCTURE.md#pilot-runtime) · [Account isolation](AUTHENTICATION.md#browser-state) ·
[Deployment triggers](INFRASTRUCTURE.md#deployment-workflow)

### Data contracts

The Zod schemas define the runtime payloads. [types.ts](../src/lib/types.ts) re-exports
their inferred types. The pilot extends these contracts as follows.

| Contract | Current model | Planned change |
| --- | --- | --- |
| [TermDataset](../src/lib/schemas/dataset.ts) | Versioned term, publication date, calendar, module catalogue and curriculum. Each section has one or more sessions with teaching weeks. | M1 validates imports. M2 parses the published JSON on the server. |
| [Plan](../src/lib/schemas/plan.ts) | Programme, intake, term and module choices. A selection maps module code and lesson type to a section ID. | M2 scopes local storage by account. M3 records the dataset version and reconciles changed sections. |
| [SharePayload](../src/lib/schemas/plan.ts) | Subset of plan fields, currently resolved from [mock shares](../src/lib/mock/shares.ts). | M6 stores versioned snapshots in `share_codes`. The server resolves short codes and `/?share=<code>` links without student identifiers. |

### Timetable data access

Today [the fixture](../src/lib/mock/dataset.ts) already passes through `TermDatasetSchema`.
[Planner calculations](../src/lib/plan.ts) and [edit functions](../src/lib/plan-edits.ts)
accept a dataset as an argument. The screens and [plan store](../src/hooks/use-plan.ts)
still import the sample directly, including its default term.

After the demo, agree on the published term fields, stable section IDs and version
semantics alongside the storage schema. The whole term is the useful unit of access.

1. Implement one server-side `getTermDataset(ay, tri)` read for the published version
   in the configured project. Check the current user's access before every read,
   including cache hits. Map the result to the agreed Zod contract and validate it.
2. Give Setup, Modules, Timetable, Export and the plan store the same validated term.
   Resolve the selected term before creating or restoring picks. Reconcile saved plans
   when the version changes. Keep the calculation functions independent of Supabase.
3. Use fixture inputs in local tests. A thin mock provider is optional if parallel UI
   work needs the same interface before the reader is ready. A permanent runtime switch
   is unnecessary. Both hosted environments ultimately use the Supabase reader.

If no term is published, show an empty state. On a failed or invalid read, show an
error and preserve saved choices. Never substitute sample data for a failed hosted read.

### Import and publication

The planned developer CLI has three operations. `import <file.xlsx> --ay 2026 [--tri T2]`
normalises the inputs from §2 and produces a join report plus an unpublished version
per term. `diff` compares versions. `publish --ay --tri --version` switches the active
version and calls `/api/revalidate` with `REVALIDATE_SECRET`.

The [database migration](../supabase/migrations/20261113071935_published_datasets.sql)
enforces at most one published version per academic year and trimester. Intake determines
curriculum eligibility within that dataset. A student's saved choices remain local across
term updates and are reconciled against the current version.

### Proposed admin panel

**For professor discussion only.** Could designated APA staff and professors update a
timetable themselves, without a developer or a website deployment? The proposed `/admin`
area would live inside the existing BACMODS website and use the same sign-in. Only users
with an [assigned role](AUTHENTICATION.md#proposed-admin-access) would see **Admin**.

| Action | What the operator would see |
| --- | --- |
| Upload | The environment, academic year and affected trimester(s). Select a processed workbook for an initial publication or a full replacement. |
| Validate | A report accounting for each input row. Invalid records block publication. Missing venues show a warning and remain “Venue TBA”. |
| Preview | An unpublished version for each affected term. For a replacement, compare added, removed and rescheduled classes and venue changes against the live version. |
| Publish | Confirm the target term and version. Switch the active version and refresh that term's cache. Students keep the last valid publication if validation fails. |
| History | Review past versions and publication times. With restore permission, preview and confirm a return to a previously validated version and refresh the cache. |

**Decisions for the demonstration.** Which APA staff or professors can upload, review,
publish and restore? Should a second person approve publication? Who assigns and revokes
those permissions? Record the decision before adding routes, role tables or upload storage.
Real workbook processing on the hosted service requires [separate SIT approval](SRS.md#proposed-admin-workflow).

## 5. Milestones

The [delivery sequence](#delivery-sequence) sets the order. The demonstration uses S1 and
the authentication and deployment parts of M2. After schema agreement, the team can test
the M2 reader with [generated terms](INFRASTRUCTURE.md#staging-data-after-the-demo)
while building M1. Full acceptance still requires a successful workbook import.

### S1 — Frontend shell (start now, mock data)
- [x] Install Node.js LTS and `npm install`
- [x] Run in Docker with a multi-stage `Dockerfile` building Next.js with `output: "standalone"`
  and `compose.yaml` serving on `localhost:3000`. `.dockerignore` excludes dependency and build
  output, private environment files, data files and importer output from the build context.
- [x] Tokens from `design.md` into Tailwind `@theme`: colours, type scale, radii, shadows; Inter via
  `next/font`
- [x] UI primitives: `Button`, `Chip`, `SelectField`, `TextInput`, `Banner`, `Toast`, status badge,
  segmented control, bottom sheet
- [x] Layout: `Header` + `ContextPill` (BAC · AY26 · Y1T2), `TabBar` (Timetable → Modules → Export)
- [x] All four screens rendered from a typed mock dataset matching the prototype (INF1105, INF1107,
  INF2008, AAI1001, INF2006, BAC4000A)
- [x] Render sign-in, registration and email verification screens with account controls unavailable
  until Supabase Auth is connected. Make the sample planner accessible from the sign-in screen.
- [x] Mobile, tablet and desktop layouts follow `design.md` §4
- [x] Require a saved plan, completed Setup or a valid share import before opening a planner page.
  After Setup, return the student to the page they originally requested.
- [x] Playwright tests against the Docker image built from the checked-out commit: all at 390 px,
  with the main flow and other width-dependent tests also at 768, 1024 and 1440 px. The smoke flow
  covers setup → modules → timetable → export.
- [x] Run axe accessibility checks on all four screens, both timetable views, the Setup sheet
  and the Share dialog at 390 and 1440 px.
- [x] Configure GitHub Actions for lint, typecheck, Vitest, production builds and Docker-backed
  Playwright. Add pull-request guards for secrets and private data paths.
- [ ] Verify the CI and guard jobs on the first GitHub pull request with these workflows.
- **Done when:** `docker compose up --build` serves a shell that clicks through like the Figma prototype,
  with tokens and states as specified in `design.md`. Staging follows in M2 and SIT launch in M7.

### M0 — Confirm inputs after professor review
- [ ] Confirm permission to handle the sources and where to review them outside the checkout.
  Inspect the approved workbook's columns, lesson types and week formats there.
- [ ] Check how the APA file marks the trimester (column? sheet per tri? only in the filename?), so a
  yearly file can be split
- [ ] Confirm the T2 registration date separately and check the provisional pilot target against it.
- [ ] Obtain SIT approval for serving real timetable data to verified school accounts
- [ ] Hand-check the approved curriculum extracts and calendar inputs for all three trimesters

### M1 — Data pipeline
- [ ] Agree on the storage schema and published term contract. Evolve the provisional tables
  through new [timestamped migrations](DATABASE_MIGRATIONS.md) and preserve existing history.
- [ ] Types in `src/lib/types.ts`; config/env parsing in `src/lib/config.ts`
- [ ] Importer: xlsx parse → normalise → join → validate → join report
- [ ] Generate a synthetic `.xlsx` fixture during tests for parsing and the join report
- [ ] Yearly file → split into T1/T2/T3; trimester file → single term (fixture for each)
- [ ] Insert an unpublished version and implement explicit publication. Keep `seed.sql` local.
- [ ] Import a synthetic workbook and a revision against the agreed schema. Publish to
  staging through the importer CLI or approved panel and verify the change in the planner.
- [ ] `diff` command: what changed between two versions of a term (sections added/removed/moved),
  so whoever publishes can see the effect of a re-issued file
- **Ready for staging integration** when synthetic workbooks validate against the agreed
  schema, produce one draft per affected term and leave the last publication intact on
  failure. Acceptance with an authorised real file is a separate M7 launch check.

### M2 — Authentication, staging and serving the data

**Authentication** · [Access model and acceptance criteria](AUTHENTICATION.md)

- [x] Document [staging eligibility](AUTHENTICATION.md#eligibility-by-environment), tester
  administration and independent production registration.
- [x] Add an empty private tester table, RLS and a Before User Created hook in a migration.
  Require an active full-address match and an exact student or staff domain on staging.
- [x] Add disposable [database and direct signup tests](../supabase/tests) for permissions,
  synthetic accounts, confirmation codes and replay rejection. Enable local email confirmation.
- [x] Align the environment template and validation with the [M2 configuration](INFRASTRUCTURE.md#configuration-boundaries).
- [ ] Verify the [staging password and OTP settings](AUTHENTICATION.md#staging-settings), including expiry and recovery.
- [x] Verify the emailed code before setting the BACMODS password and opening Setup.
  Check current eligibility on every protected request, including after suspension or email change.
- [ ] Apply and verify the [first-confirmation trigger](AUTHENTICATION.md#first-confirmation-and-repeat-registration)
  and [recovery cooldown](AUTHENTICATION.md#session-and-recovery) through the migration
  workflow before deploying staging authentication.
- [x] Connect resend, password recovery, sign-out and session refresh. Protect Setup, the planner
  and share links. Isolate saved plans and in-memory state for each account.
- [x] Isolate concurrent password resets, preserve a usable link on cooldown and recheck
  the account before restoring a planner from browser history.
- [x] Show a timed retry after password reuse and retain unsaved Setup fields during
  same-account tab rechecks.

**Staging.** Use dedicated BACMODS projects and synthetic timetables throughout.

- [x] Document the three-phase timetable transition and single-`main` release strategy.
- [ ] Protect `main` with required PRs and checks. Require a peer review once teammates are active.
- [x] Document environment boundaries, authentication tests, release responsibilities and handover.
- [x] Define the [database migration workflow](DATABASE_MIGRATIONS.md) from PR creation
  through staging validation and separately approved SIT releases.
- [x] Document the [daily development and CI workflow](AGENT_GUIDE.md#2-environment-and-commands)
  and [sender settings](AUTHENTICATION.md#email-delivery) for each environment.
- [x] Restrict the GitHub `staging` environment to the `main` branch only.
- [x] Integrate [hosted authentication checks](AUTHENTICATION.md#bot-protection) and prepare a staging firewall rule.
- [x] Configure [staging Turnstile](INFRASTRUCTURE.md#staging-turnstile) in Cloudflare, Vercel and Supabase Auth.
- [ ] Activate the staging firewall. Verify Turnstile, sign-in, verification, resend,
  recovery and sign-out on the deployed origin, including access from a shared network.
- [ ] Confirm the account owners, project targets, tester access and recovery arrangements.
- [ ] Verify the deployed hook and server checks before opening staging registration to
  approved testers. Confirm that missing configuration denies access.
- [ ] Verify Gmail SMTP delivery, the staging sender and subject prefix, and recovery in an
  authorised SIT Outlook inbox.
- [ ] Deploy the tested commit after CI passes. Verify that tags, other branches, PRs and
  failed builds cannot deploy.

**Data serving.** Use the agreed schema and the synthetic M1 checks. Staging never
requires the real workbook.

- [ ] Verify that signed-out and unverified users receive no protected timetable payload, including
  by direct request after a verified student has warmed the cache. Keep credentials out of plan
  records, admin views, logs and test reports as described in the [agent guide](AGENT_GUIDE.md).
- [ ] Implement the [server-side term reader](#timetable-data-access) with a term cache tag.
- [ ] Replace direct fixture imports in planner screens and state. Test missing and invalid
  publications, switching terms and restoring picks after a version change.
- [ ] `/api/revalidate`: check secret, revalidate tag, reject everything else
- **Done when:** the staging auth tests pass, only verified testers can retrieve protected data
  and publishing a synthetic version updates staging without a redeploy.

### M3 — Setup and module picking with published terms
- [ ] `SetupSheet` + setup page: programme (BAC only, "More programmes coming soon"), intake (AY26),
  trimester as year-of-study + term (Y1T2) with an "Upcoming" tag
- [ ] Use the curriculum for the selected programme, intake and trimester. Include every mandatory
  module by default. Students can add or remove optional modules and Unrestricted Electives
  listed in that curriculum. Apply the same eligibility check to search, edits, saved plans and
  share imports. BAC is the only programme in the pilot.
- [ ] Unit-test the rule with synthetic curricula. Check mandatory defaults, adding and removing
  a listed elective, and rejecting a module offered only in another programme, intake or trimester.
  Include a module taught by another programme but explicitly listed as a BAC Unrestricted Elective.
- [ ] Summary row showing credits, days on campus, earliest start and clashes
- [ ] `ModuleCard` / `ClassRow` / `SectionOption`: pick a section per lesson type
- [ ] Selection state ↔ URL ↔ localStorage; selections carry the dataset version they were made on
- [ ] When a new trimester becomes available, offer to start a separate plan for it
- [ ] Flag changed or removed sections after a dataset update and retain saved picks until the
  student changes them
- **Done when:** a student can set up and end with every lesson type assigned a section.

### M4 — Timetable and clashes
- [ ] Clash detection (pure function, unit-tested): same day, overlapping time, **overlapping weeks**
- [ ] `WeekView` and `DayView`; `WeekSwitcher` uses calendar (shows recess and holidays)
- [ ] `ClashStatus` summary; clashing sessions highlighted in views and in `SectionOption`
- **Done when:** the student sees their real week and every clash is flagged.

### M5 — Auto-pick
- [ ] Backtracking search over section choices per lesson type; prune on first clash
- [ ] Options from the design: Fewest days on campus, Start late (nothing before 10:00), Finish early
  (nothing after 16:00). Fixed classes are never changed.
- [ ] Cap the search; if no clash-free combo exists, return the fewest-clash one and say so
- **Done when:** one click gives a valid timetable for typical module loads in well under a second.

### M6 — Export and share
- [ ] Provide a print-friendly weekly timetable with browser PDF export, planning-only guidance
  and a link to the official SIT enrolment system.
- [ ] `share_codes` migration + route handler; `ShareSheet` with code and Copy; import by code or link
  on the setup page and in `SetupSheet`
- [ ] `.ics` export using calendar dates (one event per session per teaching week, skip holidays)
- [ ] `SectionList` with "Copy list" (e.g. `INF1107 LEC ALL · LAB P3 · QUIZ Q1`)
- (Image export dropped: it isn't in the design.)

### M7 — Launch

[Production boundaries and handover](MIGRATION.md)

- [ ] Confirm the [ownership arrangement](MIGRATION.md#production-ownership), funding,
  hosting and sender with SIT. Obtain separate authorisation
  for use and publication of the real timetable.
- [ ] Provision separate production projects, apply reviewed migrations and configure production Auth.
  Configure production values and a separate GitHub `production` environment with manual approval.
- [ ] Rehearse [releasing a tested commit](MIGRATION.md#production-release) after staging has
  advanced. Record the release and verify the recovery path for code, schema and timetable.
- [ ] Confirm the production audience with SIT. Test independent registration and verification
  using an eligible tester's inbox without copying any staging membership or accounts.
- [ ] On the approved hosted project, configure Supabase Auth email delivery with an approved SMTP
  sender. Verify registration codes arrive in SIT Outlook inboxes and allow for resends during the
  expected burst of 30–40 students. Repeat the M2 access tests before releasing real data.
- [ ] Update SRS `NFR-PRIV-01` to allow the school email processing needed for authentication
- [ ] Verify the authorised publication path switches the approved term version and refreshes
  the Vercel cache. Retain the local CLI path if hosted uploads are deferred.
- [ ] Once authorised, verify the approved real workbook produces a clean report and one row
  per term in an isolated local Supabase instance for acceptance. Keep it separate from
  development, CI and hosted staging.
- [ ] After SIT approval and sign-in verification, import and publish the real T2 dataset and
  spot-check it against the APA source
- [ ] Mobile pass (most students will use phones), basic accessibility check
- [ ] Banner: "unofficial, verify in the registration system", plus dataset version/date
- [ ] Verify production runs independently. Transfer or retire staging and complete the
  maintainer handover before the current team leaves.

### Later (post-registration)
- [ ] Reopen the last saved plan and timetable offline after leaving the app
- Programmes beyond BAC (curriculum JSON + programme picker)
- Student-facing "what changed" view between dataset versions ("your class moved")

## 6. Testing approach

- [x] Include [redacted secret scans](AGENT_GUIDE.md#secret-checks-before-pushing) of staged
  changes and reachable Git history in PR validation alongside whitespace, lint, type
  checking and unit tests. The automated PR guard checks the proposed commits separately.

**CI/CD work to continue.** CI currently runs lint, type-checking, Vitest, a production build, Supabase Auth tests,
Docker-backed Playwright tests (Chromium, with key journeys also on Chrome, Edge, Firefox and phone profiles) and PR guards.
Track the following work separately:

- [ ] Frontend regression: extend Playwright coverage to registration, verification, sign-in,
  Setup and plan restore. In one persistent browser profile, save A's picks, close and reopen the
  browser, sign out, sign in as B and check B only sees B's plan. Sign back in as A and recover
  A's picks. Repeat with an expired session.
- [ ] Browser compatibility: exercise the main flows with Chrome, Edge and WebKit in automation.
  Verify the workflow in current stable Safari as well as stable Chrome and Edge for the SRS.
- [ ] Backend regression: run importer fixtures and integration tests against disposable local
  Supabase in CI. Cover row accounting, rejected imports preserving the published version,
  publish/revalidate, denied and verified reads with a warm cache, and auth email via a local test
  inbox. Exercise backend routes directly as well as through Playwright.
- [ ] Measure initial timetable generation on the acceptance laptop with the agreed pilot dataset
  (all 10 runs ≤5 seconds). For section changes and clash highlighting, at least 95% of 50
  interactions must finish within 1 second. Record results for the professor's acceptance review.

- Unit tests (Vitest) for: xlsx parsing, code normalisation, join report, clash detection, auto-pick,
  .ics generation, share-code parsing. These are where bugs would hurt students.
- Playwright for the main flows at phone, tablet and desktop widths. The axe checks fail on
  serious or critical accessibility violations.
- Zod schemas are the contract: importer output, stored jsonb and share payloads all go through them.
- Only synthetic fixtures in the repo.
- Manual check of the real import before each publish.

## 7. Risks and open questions

| Risk / question | Impact | Mitigation |
|---|---|---|
| Registration date is close | Pilot features or acceptance checks may be incomplete | Confirm the date in M0 and track remaining work against it at each milestone |
| **SIT approval for the real timetable is pending** | The real-data pilot may be delayed | Continue with synthetic data and confirm which timetable data SIT permits for verified school accounts |
| APA week format unknown (ranges, odd/even, blanks) | Wrong clashes and calendar | Study the real file first; parser tests for every format seen |
| Module codes don't match between APA and curriculum | Missing titles/credits | Review the join report and keep any real alias map with the private inputs |
| Programme structure changes mid-year | Stale mandatory list | Curriculum JSON versioned per AY; re-extract on new PDF |
| APA re-issues the file after release | Students' chosen sections vanish or move | Versioned imports, `diff` before publish, in-app flag on missing sections |
| Students trust it over the official system | Wrong registrations | Clear disclaimer + dataset version shown |

Open questions:
1. What is the T2 registration date?
2. Does registration happen per section (so `SectionList` must match its codes exactly)?
3. How does the APA file mark the trimester, so a yearly file can be split?
4. Which hosting accounts, sender, school-email processing arrangements and production
   audiences (including any staff access) will SIT approve?
5. Who will own the repository and recovery methods after handover? Will SIT retain staging?

Answered:
- Scope: BAC (Applied Computing) only for the first release.
- APA cadence: ideally yearly; must also support a file per trimester and re-issues.
- Hosting: Supabase (cloud) + Vercel.
