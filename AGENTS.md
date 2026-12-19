# BACMODS — instructions for AI agents

BACMODS is an unofficial timetable planner for SIT Applied Computing students.

**Before any task, read [`docs/AGENT_GUIDE.md`](docs/AGENT_GUIDE.md).** It holds the rules every
agent follows: hard rules on data, secrets and the database, conventions, and the definition of done.

**Current** · Next.js 16 loads synthetic data from `src/lib/mock/`. `src/hooks/use-plan.ts`
owns browser state. `src/lib/schemas/` defines the data contracts. CI runs tests only.

**Pilot** · Supabase Auth verifies identity. Next.js on Vercel checks access before reading
published terms. Plans stay in the browser. Staging and SIT production use separate projects.

After the agent guide, read the source-of-truth documents relevant to your task before starting work.

- [Architecture diagram](docs/INFRASTRUCTURE.md#pilot-runtime), environments and deployments
- [Database migration workflow](docs/DATABASE_MIGRATIONS.md) for every schema change and hosted database release
- [`docs/PLAN.md`](docs/PLAN.md) for milestones, data contracts and open questions
- [`docs/AUTHENTICATION.md`](docs/AUTHENTICATION.md) for school sign-in, saved plans and SMTP
- [`docs/MIGRATION.md`](docs/MIGRATION.md) for SIT launch, handover and staging retirement
- [`design.md`](design.md) for design tokens, components, states and copy

The most important rules, in short:

- Never commit real timetable data or any `.env*` file other than `.env.example`.
- The Supabase secret key is server-only. Never use `NEXT_PUBLIC_` for it.
- Follow the six-step migration workflow. Add a new migration for each schema change and enable RLS on every table.
- All work happens on a branch and reaches `main` only through a pull request. Never commit to `main`.
- Every commit has a title plus a 3–5 sentence summary of what was done (see the guide's Git section).
- Don't deploy to production or touch the cloud database unless the owner asks.
- Keep staging on synthetic timetables. Leave groupmates' existing projects and datasets untouched.
- This is Next.js 16: read the bundled docs in `node_modules/next/dist/docs/` before using a Next API.
