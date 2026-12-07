# BACMODS requirements and meeting decisions

The baseline is the professor's *BACMODS Software Requirements Specification*, v2.3, dated
24 August 2026. Use its IDs when planning, reviewing and testing a change. The SRS describes a
BAC-only planning companion. Students complete enrolment in the official SIT system.

## Baseline requirements

| System requirement | Priority | Behaviour and evidence |
| --- | --- | --- |
| SYS-01 · Curriculum | Must | SW-FR-01–03. Show configured programmes, intakes for the programme, and trimesters for the intake. Mark the upcoming trimester. |
| SYS-02 · Module selection | Must | SW-FR-04–07. The baseline limits choices to the configured trimester, selects mandatory modules by default, lets students add/remove optional modules, labels Unrestricted Electives and validates the resulting set. SW-FR-08 (Should) shows available title, credits and description. The pilot eligibility decision is open. |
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

## Pilot decisions since v2.3

As recorded on 7 December 2026:

- **Access.** The team approved Supabase Auth before Setup. Registration is restricted to the exact
  domain `sit.singaporetech.edu.sg`. Supabase verifies mailbox access with a one-time code sent to
  the student's SIT Outlook inbox. Returning students use their verified email and password.
  Document this change to §2.3 and NFR-PRIV-01 with the professor.
- **Plan recovery.** Supabase manages session persistence. Save timetable choices separately in
  browser storage scoped to the signed-in account, programme, intake and trimester. Reopening the
  same browser or signing back in after expiry restores that account's plan. The detailed flow is
  in [design.md §7](../design.md#7-states).
- **Data and hosting.** Continue the frontend shell and local regression work with synthetic data.
  SIT approval to release real timetable data and approval for SIT-owned Vercel and Supabase
  accounts are separate pending decisions. Free tiers are the planning assumption.
- **Delivery scope.** The repo roadmap includes auto-pick and share codes. The original privacy
  acceptance measure includes checking for plan transmission, so include server-backed sharing in
  the professor's pilot scope decision. Print/PDF and official guidance also appear in the SRS
  Week 5 milestone despite their system-level Could priorities.

Keep the professor's module eligibility and pilot acceptance decisions open in
[PLAN.md §7](PLAN.md#7-risks-and-open-questions). For subsequent meetings, record the agreed
change, date, affected requirement IDs and any outstanding approval here, then update the
corresponding milestone and acceptance check in the plan.
