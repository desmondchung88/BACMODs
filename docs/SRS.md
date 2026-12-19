# BACMODS requirements and pilot scope

The baseline is the professor's *BACMODS Software Requirements Specification*, v2.3, dated
24 August 2026. Use its IDs when planning, reviewing and testing a change. The SRS describes a
BAC-only planning companion. Students complete enrolment in the official SIT system.

## Baseline requirements

| System requirement | Priority | Behaviour and evidence |
| --- | --- | --- |
| SYS-01 · Curriculum | Must | SW-FR-01–03. Show configured programmes, intakes for the programme, and trimesters for the intake. Mark the upcoming trimester. |
| SYS-02 · Module selection | Must | SW-FR-04–07. Use the module list for the selected programme, intake and trimester. Select mandatory modules by default. Students can add or remove listed optional modules and Unrestricted Electives. Label Unrestricted Electives and reject out-of-list selections. SW-FR-08 (Should) shows available title, credits and description. |
| SYS-03 · Timetable | Should | SW-FR-09–12. Load classes and sections for selected modules, generate one initial section per class where available, display the weekly timetable with time and venue, and expose the alternatives. |
| SYS-04 · Interaction | Should | SW-FR-13–17. Allow selection and deselection, keep at most one section per class, and update immediately. Highlight every conflicting entry when day, time and teaching weeks overlap. Keep clashing options selectable. |
| SYS-05 · Save and export | Could | SW-FR-18–21 individually carry Should priority. Save locally, restore against intake, trimester and dataset version or warn on mismatch, and provide a printable timetable and browser PDF export. SW-FR-22 (Could) covers iCalendar. |
| SYS-06 · Enrolment guidance | Could | SW-FR-23–24. Explain that official SIT information prevails and open the configured enrolment link in a new tab. |

SW-DAT-01–04 (Must) cover reading the approved workbook, validating required fields, uniqueness
and relationships, transforming rows to validated JSON, and preserving the last valid publication
on a failed import. SW-DAT-05 (Should) records dataset version, source filename and generation time.
Keep the ERD deferred while data approval is pending.

| Non-functional requirement | Priority | Acceptance evidence in v2.3 |
| --- | --- | --- |
| NFR-PERF-01, NFR-PERF-02 | Must | On the acceptance laptop and pilot dataset, all 10 initial generations take ≤5 seconds. At least 95% of 50 section changes update the timetable and clashes in ≤1 second. |
| NFR-REL-01, NFR-DATA-01 | Must | Repeated tests give identical timetables and clashes. Every non-empty input row is either converted or reported. |
| NFR-PRIV-01, NFR-SEC-01 | Must | The original privacy test checks browser traffic and storage for personal fields and transmitted plans. The original MVP excludes accounts, email and credentials. Production uses HTTPS and keeps secrets out of Git and browser code. See the auth change below. |
| NFR-COMP-01 | Must | The primary workflow passes on current stable Chrome, Edge and Safari at acceptance. |
| NFR-ACC-01 | Should | Primary workflow works by keyboard and has zero critical automated WCAG 2.2 AA findings. |
| NFR-MNT-01 | Could | Isolate import, module validation and clash logic from UI and demonstrate ≥80% branch coverage for those modules. |

## Pilot scope

- **Access.** The team approved Supabase Auth before Setup. The proposed production pilot
  covers the exact student domain `sit.singaporetech.edu.sg`, subject to SIT approval.
  [Staging](AUTHENTICATION.md#eligibility-by-environment) also admits individually approved
  staff testers. Both groups require an active staging entry to test there. Supabase verifies
  mailbox access with a one-time code. Returning users sign in with their verified email and password.
  The [authentication plan](AUTHENTICATION.md) includes resends, password recovery,
  session expiry and sign-out. Document this change to §2.3 and NFR-PRIV-01 with the
  professor. The original baseline above remains unchanged pending that review.
- **Plan recovery.** Supabase manages session persistence. Save timetable choices separately in
  browser storage scoped to the signed-in account, programme, intake and trimester. Reopening the
  same browser or signing back in after expiry restores that account's plan. The detailed flow is
  in [design.md §7](../design.md#7-states).
- **Data and hosting.** The team chose isolated staging with synthetic timetables and
  controlled test accounts. A tester's school email is personal data. Include the
  authentication provider, mail delivery, account identifiers in browser storage and
  retention in the privacy review. Keep test evidence free of credentials and identifiers.
  Production requires separate [projects](INFRASTRUCTURE.md#environments). SIT approval
  for the [hosting arrangement](MIGRATION.md#production-ownership), production sender
  and real timetable release remains pending.
- **Delivery.** The pilot covers setup, eligible module selection, timetable generation, clash
  highlighting, browser save/restore, auto-pick, plan sharing, print/PDF, iCalendar export and
  official enrolment guidance. Document what a student sends when sharing a plan in the
  NFR-PRIV-01 update. Acceptance includes the browser, performance and accessibility checks above.
  [Milestones and tests](PLAN.md#5-milestones)

## Proposed admin workflow

The [integrated admin panel](PLAN.md#proposed-admin-panel) is a proposal for professor
discussion at the planner demonstration. SW-DAT-01–05 describe the import behaviour.
The panel is outside the current baseline and will not be built for the staging demo.

Professor approval would allow development with synthetic workbooks. Before any real
workbook reaches the hosted service, obtain separate SIT approval for where files are
processed, who can access them, temporary storage, retention and deletion. Real sources
and extracts stay outside the checkout, GitHub, CI and staging.
