# BACMODS

Unofficial timetable planner for SIT Applied Computing students. Enrolment stays in the
official SIT system.

## Architecture

**Running today** · Next.js 16 and React 19 render a synthetic timetable. The browser owns
the plan and calculates clashes. The sample planner runs without cloud credentials.

| Component | In this checkout | Pilot design |
| --- | --- | --- |
| Access | [Auth preview](src/components/auth/AuthScreen.tsx) and [Setup check](src/components/layout/RequireSetup.tsx) | Supabase Auth verifies school email. Next.js authorises each protected request. |
| Timetable | [Bundled fixtures](src/lib/mock) | The importer publishes versioned terms to Supabase. Next.js serves one validated term at a time. |
| Student choices | [usePlanState](src/hooks/use-plan.ts) and browser storage | Plans stay local, scoped to the account. Explicit sharing creates a separate server record. |
| Delivery | [GitHub Actions](.github/workflows) runs checks and browser tests | Passing `main` builds deploy to synthetic staging. SIT production requires a separate approval. |

**Planned staging access** · Approved students and staff, including project professors,
use their own SIT inboxes with synthetic timetables. The [private tester allowlist](docs/AUTHENTICATION.md#managing-staging-testers)
applies only to staging. SIT production will have independent accounts and eligibility rules.

[System diagram and environments](docs/INFRASTRUCTURE.md) · [Auth and sessions](docs/AUTHENTICATION.md) ·
[SIT migration](docs/MIGRATION.md) · [Milestones](docs/PLAN.md#5-milestones) ·
[Requirements](docs/SRS.md) · [UI](design.md)

## Local development

With Node.js 24, run `npm ci` and `npm run dev`, then open [localhost:3000](http://localhost:3000).
Everyday UI and planner work needs no Docker or cloud credentials. GitHub Actions runs the
Docker browser tests. Once deployment is enabled, the team will review passing `main` changes
on one [shared staging site](docs/INFRASTRUCTURE.md#deployment-workflow).

See the [agent guide](docs/AGENT_GUIDE.md#2-environment-and-commands) for local integration tests and contribution rules.
This repository is public. Real timetable data, student details and credentials stay out of Git.

## Database changes

Follow the [six-step database migration workflow](docs/DATABASE_MIGRATIONS.md). Each schema
change gets a new timestamped SQL file and a PR. GitHub Actions tests it on disposable
Supabase. After merge, authorised operators apply the changes to staging first, then to
SIT production after validation and separate approval.
