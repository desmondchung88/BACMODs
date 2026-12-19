# Database migration workflow

Use this sequence for every BACMODS schema change, including tables, functions, grants
and row level security (RLS) policies. [Timestamped SQL files](../supabase/migrations)
define the schema. Each Supabase project tracks its own applied versions.
**Merging a PR does not change either hosted database.** An authorised operator applies
pending migrations separately from the application deployment and timetable publication.

## Six steps from development to production

| Step | Who | What happens |
| --- | --- | --- |
| 1. Create | Contributor or agent | On a branch from current `main`, create a new timestamped SQL file with the [Supabase CLI](#authoring-a-migration). |
| 2. Open a PR | Contributor or agent | Commit the migration, relevant tests and docs together. Describe the expected changes, application compatibility, validation and recovery plan. |
| 3. Test | GitHub Actions | [CI](../.github/workflows/ci.yml) starts disposable Supabase, applies the migrations and local seed, then runs the [database and signup tests](../supabase/tests). It uses synthetic accounts and Mailpit. |
| 4. Merge | PR reviewer and maintainer | Review the SQL and permissions. Require passing `checks`, `auth-db`, `e2e` and PR guards. Merge through GitHub and verify CI on the resulting `main` revision. |
| 5. Apply to staging | Authorised staging operator | [Preview, approve, apply and verify](#hosted-release) the pending versions on `bacmods-staging` in Singapore. Test the affected behaviour with synthetic timetables. |
| 6. Apply to production | SIT-authorised operator | After staging validation and separate SIT approval, repeat the [hosted release](#hosted-release) against the SIT project using the same tested revision. Verify production independently. |

## Authoring a migration

Run `npm ci` from the repo root to install the locked CLI. Choose a descriptive name
in place of `add_share_codes`.

```powershell
npx supabase migration new add_share_codes
```

Edit the generated `supabase/migrations/<timestamp>_<name>.sql` before committing.
Enable RLS on every new table and grant only the required privileges. Test both allowed
and denied operations. Use synthetic fixtures only. When existing data matters, test the
upgrade from the previous schema with synthetic rows as well as a clean install.

The [`auth-db` job](../.github/workflows/ci.yml) runs
[`auth_eligibility.sql`](../supabase/tests/auth_eligibility.sql) and
[`signup.mjs`](../supabase/tests/signup.mjs) by name. Extend the relevant test or add
an explicit CI step for a new file. Check the PR run to confirm it executed.

Never change, rename or delete a committed migration. Add a new one for corrections.
Never change hosted schemas manually in the Dashboard or SQL Editor. Managing
[staging tester rows](AUTHENTICATION.md#managing-staging-testers) is a data operation
and requires no migration or redeployment.

## Hosted release

These PowerShell commands use Supabase CLI v3.
Only one operator should apply changes to a project at a time. Agents need the owner's
explicit request in the current session before accessing a hosted database. Approval
to inspect a project does not authorise a push.

### Verify the revision and target

Use a clean checkout of the approved commit from merged `main`. Never push migrations from
an unmerged branch. Confirm the SHA against the successful CI run and, for production,
the staging validation record. Stop if the working tree has changes or the SHA differs.

```powershell
git status --short --branch
git rev-parse HEAD
```

Run `npm ci` at that revision so `npx` uses the locked CLI. Sign in with
`npx supabase login` if needed.

```powershell
npm ci
if ($LASTEXITCODE -ne 0) { throw 'Dependency installation failed' }
npx supabase --version
npx supabase projects list
```

Match the organisation, project name, region and reference ID against the intended dashboard.
For each release, enter that project's reference ID. Passing it explicitly avoids relying
on a previous link. Keep passwords, tokens and connection strings out of commands and PRs.

### Preview pending migrations

```powershell
$projectRef = Read-Host "Verified Supabase project reference ID"
if ($projectRef -cnotmatch '^[a-z]{20}$') { throw 'Expected a Supabase project reference ID' }
npx supabase migration list --remote=$projectRef
if ($LASTEXITCODE -ne 0) { throw 'Could not verify migration history' }
npx supabase db push --remote=$projectRef --skip-vault --dry-run
```

Check the CLI target. Compare the [migration history](https://supabase.com/docs/reference/cli/supabase-migration-list)
with the dry run. The local column lists file timestamps and the remote column lists versions
recorded in `supabase_migrations.schema_migrations`. A fresh database can have all files pending.
Staging and production may start at different versions. Review **every** pending file in order,
including earlier PRs. A dry run lists pending migrations without executing their SQL.
Matching timestamps alone cannot prove that the schemas match.

Stop on any command failure, unexpected version, history gap or target mismatch. If nothing
is pending, skip the push. Otherwise obtain explicit approval for that project, SHA and
pending set. Confirm how to restore affected data before any destructive change.
For production, verify every pending change has passed staging.

### Apply and verify

With approval, use the same checkout, PowerShell session and target. If anything changes,
repeat the preview and confirm approval covers the new set. Cancel if the CLI shows a
different destination or pending versions.
The [push](https://supabase.com/docs/reference/cli/supabase-db-push) applies the pending
migrations. Keep Vault updates disabled and never include the [local seed](../supabase/seed.sql)
on hosted projects.

```powershell
if ($projectRef -cnotmatch '^[a-z]{20}$') { throw 'Repeat the target check and preview' }
npx supabase db push --remote=$projectRef --skip-vault
if ($LASTEXITCODE -ne 0) { throw 'Push failed. Stop and inspect the project history.' }
```

After a successful push, repeat the history check and dry run.

```powershell
npx supabase migration list --remote=$projectRef
if ($LASTEXITCODE -ne 0) { throw 'Could not verify migration history' }
npx supabase db push --remote=$projectRef --skip-vault --dry-run
```

Confirm all expected versions are recorded and nothing remains pending. Check the changed
objects, RLS, grants and affected user flows. Record the target, commit, applied versions,
approval and validation results without sensitive data. Stop promotion if validation fails.

For initial Auth setup, creating the SQL functions leaves [project policy and hook activation](AUTHENTICATION.md#project-policy-and-hook)
as separate steps. Keep hosted signups closed until both the hook and server checks are verified.
Never copy staging accounts or tester rows into production.

## Failure and recovery

Stop the release. Record the failing version and a sanitised error. Inspect the target's
history and actual schema for partial changes before retrying. Never reset a hosted database,
force older files with `--include-all` or mark a migration applied just to clear an error.
[History repair](https://supabase.com/docs/reference/cli/supabase-migration-repair) changes
tracking records and needs separate review and authorisation.

If an applied migration needs correction, start at step 1 with a new forward migration.
If a failed file blocks later migrations, resolve the underlying cause with the database
owner before retrying. Rolling back the application leaves schema changes in place.
See [release boundaries and handover](MIGRATION.md#release-boundaries).
