# BACMODS architecture

**Current runtime** · Next.js imports [synthetic datasets and shares](../src/lib/mock).
[Planner state](../src/hooks/use-plan.ts) lives in the browser. The
[server client](../src/lib/supabase/server.ts) checks verified identity and eligibility. The
[revalidation route](../src/app/api/revalidate/route.ts) returns 501 and `importer/` is a scaffold.

**Staging demonstration** · The first hosted release will use Supabase for authentication
and tester eligibility. Next.js will continue to load the bundled synthetic timetable.
Leave `published_datasets` empty until the [later integration phase](PLAN.md#delivery-sequence).
The proposed admin panel adds no dependencies to this deployment.
The diagram below shows the full pilot, including that later data path.

## Pilot runtime

```text
Browser
  ├─ plan edits ───────► localStorage
  ├─ auth attempts ────► Next.js + BotID ──► Supabase Auth + Turnstile where required
  │                                             ├─ signup hook ──► eligibility check
  │                                             └─ SMTP ──► SIT Outlook
  └─ session cookie ───► Next.js on Vercel
                           ├─ verify current user ──► Supabase Auth
                           ├─ check eligibility ──► project policy
                           ├─ term reader ──► term cache ──► published version in Postgres
                           └─ share routes ─► Postgres / share_codes

Importer (planned local CLI)
  ├─ validate APA + curriculum + calendar ──► unpublished term version
  └─ publish ──► switch active version ──► POST /api/revalidate
```

- **Read path.** Next.js checks [access](AUTHENTICATION.md) on every request before serving
  a term, including cache hits. The [term reader](PLAN.md#timetable-data-access) returns
  one validated version containing the calendar, curriculum and module catalogue.
  Only published term data is shared across users. Session responses and cookies stay
  out of shared caches.
- **Write path.** Section picks, clash detection and saved plans stay in the browser.
  Explicit sharing writes a validated snapshot through a rate-limited server route.
- **Publication.** Each import creates a new version. A separate publish operation switches
  the active version and invalidates `dataset:<ay>-<tri>`. Code releases and timetable
  publication are independent. [Data contracts and importer](PLAN.md#4-architecture)

### Proposed admin integration

After professor approval, the [admin panel](PLAN.md#proposed-admin-panel) would use the
same Next.js application, Vercel deployment and Supabase Auth session as the planner.
The panel and developer CLI would share one implementation of the import rules.

```text
Admin panel → Next.js permission checks ─┐
Authorised developer CLI ────────────────┴─► Shared importer
                                             ├─ Validate and stage a draft
                                             ├─ Compare with the published term
                                             └─ On approval, publish and refresh cache
```

Each panel would display its environment and use only that deployment's Supabase project.
There would be no environment selector. Keep privileged credentials on the server or
with the authorised CLI operator. Routine uploads require no provider dashboard access.

### Staging data after the demo

Once the schema is agreed, the team can generate synthetic records directly in the
agreed format. For early reader tests, a staging-only fixture command can use the
shared validation and draft writer before workbook parsing is ready. Publish explicitly
on the approved staging target. Keep the local SQL seed out of hosted migrations.

For end-to-end acceptance, run a generated workbook through the actual importer, using
the CLI or the approved panel. Check the displayed version, publish a revision and
verify the planner updates without redeployment. Test a rejected revision as well.
Use the same schema and importer in production with independently approved inputs.

## Environments

One repository supplies two independent hosted stacks. The target budget is $0 per month
with no custom domain. [Production ownership](MIGRATION.md#production-ownership), sender
approval and real-data release are pending.

| Target | Runtime and storage | Audience and data | Mail |
| --- | --- | --- | --- |
| Daily development | Next.js via `npm run dev` | Synthetic planner fixtures, no cloud credentials | None |
| Local integration | Disposable [Supabase in Docker](AGENT_GUIDE.md#2-environment-and-commands) for migration and auth work | Synthetic fixtures and accounts | Local Mailpit |
| GitHub Actions | Docker-backed Playwright and disposable local Supabase | Synthetic fixtures and accounts | Mailpit, no external delivery |
| Shared staging | Dedicated BACMODS Vercel and Supabase projects | Individually approved students and staff, synthetic timetables only | BACMODS Gmail over SMTP |
| Production | Separate Vercel and Supabase projects under SIT-approved ownership | Verified users within SIT's approved scope, approved publications | SIT-approved sender |

**Project pairing.** Configure the `bacmods-staging` Vercel project to use only the
`bacmods-staging` Supabase project. Connect the production Vercel project only to its
own production Supabase project. Target each Vercel project from its own GitHub environment.
Keep credentials, build variables and runtime configuration separate even if the same
provider accounts administer both pairs.

**Eligibility boundary.** Both the signup hook and Next.js use the [policy for their own
project](AUTHENTICATION.md#eligibility-by-environment). Staging checks the exact student or
staff domain and the private list on every protected request, before reading cached terms.
Keep tester addresses out of application configuration, browser bundles and shared caches.
Production never queries staging. An unavailable policy or failed lookup denies access.

The staging mailbox doubles as the project registration contact. SIT may approve the same
[sender address](AUTHENTICATION.md#email-delivery) for production. Each project keeps its own
SMTP credentials and display name. Existing personal projects and datasets are outside this
architecture. [Ownership and migration](MIGRATION.md)

## Deployment workflow

**Decision.** Keep `main` as the only permanent branch. Use short-lived feature, fix
and documentation branches. `staging` and `production` are GitHub environments.
There is no branch-to-branch promotion step.

```text
Short-lived branch → PR checks and review → merge to main
  └─ Passing CI on merged commit → deploy to staging automatically
       └─ Record acceptance for that commit
            └─ Manual release request → independent approval → rebuild for production
```

This is the target workflow. The first deployment change covers staging only.

**Database releases** follow the [six-step migration workflow](DATABASE_MIGRATIONS.md).
The `auth-db` job builds a disposable database from the migration files. Hosted migrations
are manual, with separate staging and production approvals. The planned Vercel deployment
does not run them. When a new reader depends on a schema change, merge the compatible
migration first. Apply and verify it on staging and publish a synthetic term before
merging the change that makes the reader mandatory. Repeat the compatibility check
against production before releasing the app there.

CI ends at testing today. Once deployment is enabled, all contributors will share one
staging URL. Feature branches go through pull requests without individual preview deployments.
After a merge, the team checks the deployed `main` revision on Vercel with hosted Supabase.
Verify the commit under test before reporting results, since another merge can update the site.
Check session cookies, redirects and [mail delivery](AUTHENTICATION.md#acceptance-criteria)
on the deployed origin. The CI container cannot verify these hosted settings.

| Event | Current CI | Planned delivery |
| --- | --- | --- |
| Pull request | [CI](../.github/workflows/ci.yml) and [guards](../.github/workflows/guards.yml). Markdown-only PRs skip browser and Auth integration tests. | No deployment or access to deployment credentials. |
| Push to `main` | `checks` then `e2e` and `auth-db` | All must pass on that SHA before the `staging` job deploys it. |
| SIT release | No release job | [Manual release](MIGRATION.md#production-release) of an accepted commit through `production`, rebuilt with SIT configuration. |

GitHub Actions will call the [Vercel CLI](https://vercel.com/kb/guide/how-can-i-use-github-actions-with-vercel)
using an environment token. This keeps deployment independent of a maintainer's GitHub login
and avoids a second automatic deployment through Vercel's Git integration. The personal repo
owner controls [environments and their secrets](https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets).
Collaborators can edit workflow code through PRs.

**Repository controls.** The owner should protect `main` with required PRs and passing
checks, block force pushes and deletion, and require a peer review when teammates are
active. Limit bypasses. A direct push that reaches `main` could otherwise trigger staging.

**Environment controls.** Allow only `main` and no tags under the
[deployment branch rules](https://docs.github.com/en/actions/reference/workflows-and-actions/deployments-and-environments)
for each environment. Staging needs no per-deploy reviewer. Before launch the owner
creates `production` with its own credentials and required reviewer. Keep production
approval independent of the initiator and disable administrator bypass. Recheck these
controls if ownership, repository visibility or the GitHub plan changes.

**Vercel terminology.** The proposed staging URL is the Production domain of the staging
project. Vercel uses Production for the [first deployment](https://vercel.com/docs/deployments/environments)
and [Standard Protection](https://vercel.com/docs/deployment-protection) leaves that domain
public. The staging app must enforce tester access even on its main URL.

## Staging Turnstile

Cloudflare supplies CAPTCHA only. Vercel hosts the app. The managed `bacmods-staging`
widget uses `bacmods-staging.vercel.app` with pre-clearance off. The staging Vercel
project's Production environment holds the public `TURNSTILE_SITE_KEY`. Staging
Supabase Auth has Turnstile enabled and holds the secret. Keep both values out of Git.

Configuration is in place. A successful [hosted Auth flow](AUTHENTICATION.md#bot-protection)
must still confirm the key pair and hostname after deployment. Missing widget configuration
blocks hosted Auth. The app cannot check the dashboard's CAPTCHA switch.

## Staging firewall

Firewall activation and hosted testing are pending. CI never runs a firewall update.

- Verify Vercel OIDC is enabled for [BotID Basic](https://vercel.com/docs/botid/get-started).
- `npm run firewall:staging` prints the [CLI](https://vercel.com/docs/cli/firewall) plan offline.
  One [rate limit](https://vercel.com/docs/vercel-firewall/vercel-waf/rate-limiting) counts
  POSTs under `/auth/attempt` per IP in fixed 60-second windows. Start with 60 requests
  per window to accommodate testers behind shared campus Wi-Fi. Excess requests get HTTP 429.
  The script requests project-wide Challenge mode. For the initial rollout, use Log
  first and review legitimate browser traffic before switching to Challenge.
- After approval, confirm the staging target has a free rule slot and no pending draft.
  `npm run firewall:staging -- --stage` creates a draft. Adjust the bot action to Log
  for the first rollout. Review both changes in Vercel
  and publish separately. If interrupted, inspect the draft before continuing. The command
  adds a new rule each time. Edit the existing rule for subsequent adjustments.
- Before inviting testers, confirm the live policy, widget and [Auth flows](AUTHENTICATION.md#bot-protection)
  on the staging hostname. Check the firewall activity for false positives and keep
  registration closed if delivery, recovery or the hosted checks fail.

## Configuration boundaries

The [application template](../.env.example) covers Next.js and importer variables only.
GitHub environment secrets and Supabase Auth settings, including SMTP credentials, stay
outside `.env.example`. Only local loopback requests outside Vercel can use sample mode.

| Scope | Configuration |
| --- | --- |
| GitHub environment, per target | `VERCEL_TOKEN`, `VERCEL_ORG_ID`, `VERCEL_PROJECT_ID` |
| Next.js runtime | `APP_URL`, `AUTH_ENABLED`, public widget key `TURNSTILE_SITE_KEY`. Both hosted targets require auth. |
| Public Auth settings | `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` for the server's user-scoped Auth client |
| Server and authorised importer | `SUPABASE_URL` for the same project, `SUPABASE_SECRET_KEY` for database access, `REVALIDATE_SECRET` for cache invalidation |
| Supabase Auth | [Before User Created hook](AUTHENTICATION.md#pilot-access-model) for project eligibility, email confirmation, site URL, redirect allowlist, templates, SMTP credentials and limits |
| Project database | [Private policy and hook](AUTHENTICATION.md#project-policy-and-hook) with a private [tester allowlist](AUTHENTICATION.md#managing-staging-testers) populated separately in staging. Only staging checks list membership. The policy is set separately for each project. |

**Database access.** [Data API](https://supabase.com/docs/guides/api/securing-your-api) on,
automatic grants off, automatic RLS on. [Migrations](../supabase/migrations) also enable RLS
explicitly. Browser roles have no dataset grants. Server access depends on the required
`service_role` table and sequence privileges, which need verification with automatic grants off.
