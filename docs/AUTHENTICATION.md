# Authentication and plan ownership

**Current shell** · [AuthScreen](../src/components/auth/AuthScreen.tsx) has disabled forms.
[RequireSetup](../src/components/layout/RequireSetup.tsx) checks for a configured plan.
It provides no authentication. Local email confirmation is off in [Supabase config](../supabase/config.toml).

## Pilot access model

Supabase Auth owns credentials, verification and sessions. Next.js owns authorisation.
SMTP delivers messages. The proposed integration uses `@supabase/supabase-js` and
[`@supabase/ssr`](https://supabase.com/docs/guides/auth/server-side/creating-a-client) for cookie-based sessions.

| Boundary | Behaviour |
| --- | --- |
| Registration | School email and a separate BACMODS password. The form, server and [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) match the exact normalised domain `sit.singaporetech.edu.sg`. Subdomains and lookalikes fail. |
| Verification | Supabase checks the six-digit code from the [confirmation template](https://supabase.com/docs/guides/auth/auth-email-templates) (`{{ .Token }}`). Resends are rate-limited. Invalid, expired and reused codes grant no access. |
| Returning student | Email and password sign-in, session refresh and password recovery on the same environment's origin. |
| Protected request | Next.js verifies the session, confirmed email, domain and staging eligibility before Setup, planner pages, shares or cached data. Missing hosted configuration denies access. |
| Staging | A private tester list is proposed for both the signup hook and server checks. The school domain alone admits too broad an audience. |

**Open sample planner** is local-only. After sign-in the app resumes a saved plan or opens
Setup. A validated share code and internal destination can survive sign-in. Replacing a
different saved plan requires confirmation. [Screen states](../design.md#7-states)

## Browser state

[use-plan.ts](../src/hooks/use-plan.ts) currently keys plans by programme, intake and term.
M2 adds the Supabase user ID to that scope and isolates active pointers and pending edits.
Mock and legacy plans remain separate. Sign-out clears visible state across tabs. Reopening
an expired session requires sign-in before restoring picks.

Storage belongs to the browser profile and origin. Account scoping prevents accidental
cross-account display, but a user with access to the profile can inspect local storage.
Plan records and [share payloads](../src/lib/schemas/plan.ts) contain no credentials.

## Email delivery

Local and CI auth tests use synthetic accounts and [Mailpit](https://supabase.com/docs/guides/local-development/cli/getting-started)
with no external delivery. For hosted mail, each [Supabase Auth project](https://supabase.com/docs/guides/auth/auth-smtp)
sets its own sender name and templates. SIT approval is required before production can use
the staging Gmail address. The proposed settings for that shared address are below.

| Supabase project | Sender name | Example subject | Google App Password label |
| --- | --- | --- | --- |
| Staging | BACMODS Staging | `[STAGING] Verify your BACMODS account` | `BACMODS-Supabase-Staging` |
| SIT production, if approved | BACMODS | `Verify your BACMODS account` | `BACMODS-Supabase-Production` |

Both projects would use `smtp.gmail.com:587` with STARTTLS and the same mailbox address as
sender and username. Store each [App Password](https://support.google.com/accounts/answer/185833?hl=en)
only in its project's SMTP settings. The labels above identify independently revocable credentials.
Mailbox access, recovery and sending limits remain shared. Changing the Google account password
revokes both App Passwords. See [handover](MIGRATION.md#ownership-after-handover).

Prefix every staging subject, including recovery, with `[STAGING]` so the environment stays
visible even if Outlook displays a saved contact name. Delivery to SIT Outlook is unverified.

The [built-in Supabase sender](https://supabase.com/docs/guides/auth/auth-smtp) is team-only
and limited to two messages per hour. The dashboard's custom SMTP default is 30 per hour.
For 30–40 registrations plus resends, the proposed initial Supabase limit is **60 emails
per hour per project**. [Personal Gmail's ceiling](https://support.google.com/mail/answer/22839?hl=en)
is **500 emails per day per account**, shared across all projects using that mailbox.

[Brevo](https://help.brevo.com/hc/en-us/articles/14925263522578) is a fallback candidate
if Gmail delivery fails. Free addresses may be rewritten.

## Acceptance criteria

- On staging, an authorised tester checks verification and recovery in their own SIT Outlook
  inbox, including the sender, subject prefix and destination of any links. Repeat for the
  approved production sender, with production links and no staging prefix.
- Direct signup and UI signup enforce the same eligibility rules. Verification, resend and
  recovery work in the intended environment.
- Signed-out and unverified requests receive no protected data, even via share links or
  after a verified user warms the cache.
- In one browser, A's picks survive expiry and sign-in. B sees only B's state. Logs,
  screenshots and CI traces exclude addresses, credentials, codes and recovery links.
