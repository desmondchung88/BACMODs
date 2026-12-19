# SIT production and handover

**Decision** · SIT production runs the same application revision in fresh SIT-owned projects.
Staging can be retired without affecting students. The [environment boundaries](INFRASTRUCTURE.md#environments)
apply even if both deployments eventually share an email provider.

## What carries over

| Component | Shared definition | Separate per environment |
| --- | --- | --- |
| App | Reviewed Git revision and GitHub Actions workflow | Vercel project, deployment token, build configuration, origin and release approvals |
| Database | [SQL migrations](../supabase/migrations), schemas and importer | Database, grants, keys and published versions. Production starts with approved source files. |
| Auth | Domain policy, hook implementation and template sources | Users, sessions, enabled hooks, redirects, sender credentials, rate limits and permitted audience |
| Student plans | [Plan schema](../src/lib/schemas/plan.ts) | Browser origin and account ID. Students register afresh. Staging plans and share codes stay in staging. |

## Release boundaries

SIT hosting, email processing, sender choice and timetable publication have separate
approvals. The [SRS privacy amendment](SRS.md#pilot-scope) remains open. [M7](PLAN.md#5-milestones)
tracks release readiness, including [auth acceptance](AUTHENTICATION.md#acceptance-criteria),
Outlook delivery, data validation and mobile checks.

| Change | Release | Recovery |
| --- | --- | --- |
| Application | Approved revision built with SIT configuration | Last compatible SIT deployment |
| Schema | Reviewed forward migration with explicit RLS and grants | New corrective migration |
| Timetable | Validated unpublished version, reviewed diff and explicit approval | Reselect the last valid version and revalidate the affected term |

A failed first release leaves access closed. Later failures affect only the relevant
release path. Reverting application code cannot undo a migration or a dataset publication.

## Ownership after handover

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
  deployments, mail and recovery, and previous access and tokens are revoked.
- **Retired staging** · The staging job, secrets, test accounts, redirects and projects can
  be removed with approval once production independence is verified. If production uses the
  same mailbox, keep it active and revoke only the staging App Password. Verify production
  sign-in and recovery email after the old staging URLs stop serving the app.
