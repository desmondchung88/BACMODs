# SIT production and handover

**Decision** · Production uses the tested application revision in fresh Vercel and Supabase
projects. Keep the [environment boundaries](INFRASTRUCTURE.md#environments) intact so the
team can retire staging independently.

## Production ownership

SIT has yet to approve an arrangement. Both options require separate production projects.

| Option | Who controls production |
| --- | --- |
| SIT provides accounts | SIT provisions the projects and grants maintainers the access needed for release and support. |
| SIT approves the dedicated BACMODS accounts | Create a second project on each provider. Transfer control to the approved successor through provider roles or project transfers. Each operator uses their own login. |

Before choosing the second option, confirm the plans permit the intended use and review
shared quotas, administrator access and account recovery with SIT. A single administrator
or account suspension could affect both environments. Verify that staging deployment
credentials cannot change production. Resolve any access overlap before launch.

## What carries over

| Component | Shared definition | Separate per environment |
| --- | --- | --- |
| App | Reviewed source commit from `main` | GitHub environment, Vercel project, deployment token, build configuration, origin and release approvals |
| Database | [SQL migrations](../supabase/migrations), schemas and importer | Database, grants, keys and published versions. Production starts with approved source files. |
| Auth | Eligibility checks, hook implementation and template sources | Approved domains and audience, users, sessions, enabled hooks, redirects, sender credentials and rate limits |
| CAPTCHA | [Turnstile integration](INFRASTRUCTURE.md#staging-turnstile) | Separate widget for the production hostname, public site key in Vercel and matching secret in Supabase Auth |
| Student plans | [Plan schema](../src/lib/schemas/plan.ts) | Browser origin and account ID. Students register afresh. Staging plans and share codes stay in staging. |

An eligible tester can use the same inbox in both projects. They register and verify again
in production and receive a separate user ID. Never copy tester rows, passwords or sessions.
Suspending a tester or retiring staging leaves the production account and its plans intact.

Before launch, confirm [production eligibility](AUTHENTICATION.md#eligibility-by-environment)
with SIT, including whether any staff may register. Test with staging unavailable and check
that production authorises requests using only its own configuration and data.

## Production release

Planned for launch, after automatic staging works. The repository owner creates the
protected [production environment](INFRASTRUCTURE.md#deployment-workflow). Both
environments use the same deployment secret names with values scoped to their own
target. Verify project isolation even when one team manages both projects.

1. Record the full Git commit SHA, successful CI run, staging deployment and acceptance
   result together. The shared staging URL changes as new work merges.
2. Start the manual production workflow from `main` and supply that SHA. Verify it
   belongs to the merged history, passed CI and was deployed and accepted on staging.
   Stop if evidence is missing or the selected revision is incompatible with the
   production schema.
3. Show the exact candidate and evidence to the production reviewer. After independent
   approval, check out that SHA and rebuild with production configuration. Keep staging
   credentials, build output, accounts and timetable rows in staging.
4. Verify the deployed revision, access and published term. Record the approval,
   production deployment, applied migration versions, published dataset versions and
   last compatible deployment in the operator record. An optional release tag labels
   the commit without triggering a deployment.

For example, if staging moves from accepted commit A to experimental commit B,
the operator can still release A. A subsequent merge to `main` updates staging only.

## Release boundaries

For initial provisioning and later schema changes, follow the [database migration workflow](DATABASE_MIGRATIONS.md).
The incoming SIT operator checks the production project's own history and applies only
approved migrations validated on staging. Keep the release record with the handover notes.

SIT hosting, email processing, sender choice and timetable publication have separate
approvals. The [SRS privacy amendment](SRS.md#pilot-scope) remains open. [M7](PLAN.md#5-milestones)
tracks release readiness, including [auth acceptance](AUTHENTICATION.md#acceptance-criteria),
Outlook delivery, data validation and mobile checks.

| Change | Release | Recovery |
| --- | --- | --- |
| Application | Approved revision built with SIT configuration | Last compatible SIT deployment |
| Schema | Reviewed forward migration with explicit RLS and grants | New corrective migration |
| Timetable | Validated unpublished version, reviewed diff and explicit approval | Reselect the last valid version and revalidate the affected term |

Prefer backwards-compatible schema changes so the previous app can run during rollout.
Check compatibility with the current schema and published data before reverting the app.
A failed first release leaves access closed. Reverting application code cannot undo
a migration or a dataset publication.

## Ownership after handover

Confirm the incoming maintainer can administer the Cloudflare widgets for each retained
environment. When retiring staging, remove only the staging widget after the staging
site shuts down. Verify production sign-in still works independently.

No departing student's login, device, payment method or recovery contact should remain
a dependency. Access transfers through platform roles, with credentials and recovery
details kept in a private operator record.

- **GitHub** · The current repository is personally owned. A successor owner or approved
  organization must retain control of branch rules, environments, reviewers and secrets.
- **Shared Gmail, if approved** · SIT must control the [mailbox and recovery methods](AUTHENTICATION.md#email-delivery)
  before production depends on them. Record which project uses each App Password. A mailbox
  suspension interrupts both senders. A Google password change requires new App Passwords
  and delivery checks for every project still using the mailbox.
- **Retained staging** · An incoming [Supabase owner](https://supabase.com/docs/guides/platform/access-control)
  accepts ownership before the outgoing owner leaves. The [Vercel project](https://vercel.com/docs/projects/transferring-projects)
  can transfer or be rebuilt. Handover is complete when the successor independently controls
  deployments, mail and recovery, and previous access and tokens are revoked. Review the
  active tester list with the successor and remove obsolete entries.
- **Retired staging** · The staging job, secrets, tester list, test accounts, redirects and projects can
  be removed with approval once production independence is verified. Retain any provider
  account, team or organisation that still owns production. If production uses the
  same mailbox, keep it active and revoke only the staging App Password. Verify production
  sign-in and recovery email after the old staging URLs stop serving the app.
