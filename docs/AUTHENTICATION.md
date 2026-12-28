# Authentication and plan ownership

**Current implementation** · Local loopback development keeps the disabled preview and
sample planner. With Auth enabled, [PlannerPage](../src/components/auth/Access.tsx) checks
the current verified account and database eligibility before [RequireSetup](../src/components/layout/RequireSetup.tsx)
looks for a saved plan. Staging has the policy and signup hook configured. Keep registration
closed pending deployment and hosted checks. Only synthetic timetables ship in this build.

## Pilot access model

Supabase Auth owns credentials, verification and sessions. Next.js owns authorisation.
SMTP delivers messages. The integration uses `@supabase/supabase-js` and
[`@supabase/ssr`](https://supabase.com/docs/guides/auth/server-side/creating-a-client) for cookie-based sessions.

| Boundary | Behaviour |
| --- | --- |
| Registration | Request a code with a school email. The [Before User Created hook](https://supabase.com/docs/guides/auth/auth-hooks/before-user-created-hook) enforces [eligibility](#eligibility-by-environment) even for direct Supabase signups. The form can check the domain without seeing the tester list. |
| Verification | Enter the six-digit code from the [confirmation template](https://supabase.com/docs/guides/auth/auth-email-templates) (`{{ .Token }}`) and choose a BACMODS password. Supabase verifies the code before the server saves the password. Invalid, expired and reused codes grant no access. |
| Returning user | Sign in with the verified email and password. Refresh sessions and recover passwords on the same environment's origin. |
| Protected request | Next.js checks the session, current verified address and eligibility before Setup, planner pages, shares or cached data. Deny access if configuration or the eligibility check is unavailable. |

**Open sample planner** is local-only. After sign-in the app resumes a saved plan or opens
Setup. A validated share code and internal destination can survive sign-in. Replacing a
different saved plan requires confirmation. [Screen states](../design.md#7-states)

### First confirmation and repeat registration

The server supplies a random, disposable password to request the signup email. Supabase
can retain the original password on [repeat signup](https://github.com/supabase/auth/blob/v2.200.0/internal/api/signup.go#L181-L188).
The [first-confirmation trigger](../supabase/migrations/20261219181733_clear_unconfirmed_password.sql)
clears any earlier password when the email first becomes confirmed, including for direct signups.
This happens in the same database transaction. The handler checks eligibility and sets the
chosen password before returning session cookies. If setup fails after confirmation, use
password recovery. Previously confirmed accounts keep their passwords.

**Release prerequisite.** Keep registration closed until the [migration workflow](DATABASE_MIGRATIONS.md)
is complete for that project and the matching app is deployed. The trigger depends on
Supabase-managed `auth.users` columns. Retest first confirmation and subsequent password
sign-in on Auth upgrades. If confirmation breaks, close registration and ship a reviewed
forward migration. Rolling back the app alone leaves the trigger active.

Registration and resend give the same app response for acceptance, hook rejection and
address cooldown. Delivery timing and direct Auth responses can still reveal eligibility.
Keep tester records private and limit requests. Before production, check whether server
egress shares [Auth rate limits](https://supabase.com/docs/guides/auth/rate-limits) across users.

### Bot protection

Hosted clients send sign-in, registration, resend, OTP verification and recovery requests to
`POST /auth/attempt`. The [handler](../src/app/auth/handle.ts) requires a human verdict from
[Vercel BotID Basic](https://vercel.com/docs/botid/get-started) before calling the database or
Auth. An unavailable check stops the request. The [staging firewall](INFRASTRUCTURE.md#staging-firewall)
limits attempts by IP. Session checks, sign-out and completing an existing reset with its
matching cookies use `POST /auth/session`. Each endpoint rejects actions assigned to the other.

Sign-in, registration, resend and requesting a reset also need a fresh
[Turnstile response](https://developers.cloudflare.com/turnstile/get-started/client-side-rendering/).
Next.js checks its presence and shape. [Supabase Auth](https://supabase.com/docs/guides/auth/auth-captcha)
verifies it once using the secret configured there. OTP verification uses BotID and rate
limits. On that screen only **Resend code** depends on the widget. A failed check during
recovery still gives the generic response once the request has reached Auth. It can consume
the address's one-minute reservation. Wait a minute and retry if no email arrives.

The Vercel rules only cover requests through the app. Keep Supabase CAPTCHA, rate limits,
the eligibility hook and server checks enabled independently. Local Auth tests can omit the
widget only outside Vercel with loopback request, app and Supabase hosts. CI uses a simulated
widget and a separate disposable Supabase test. Hosted checks remain a release task.

### Session and recovery

The browser posts to [the auth handler](../src/app/auth/handle.ts) on the configured
origin. The server SDK handles session tokens in HTTP-only cookies. The proxy refreshes cookies.
Protected pages verify the current user with Supabase Auth and query eligibility using a separate
server client on each request. Deny access if either check fails. Active tabs recheck on
visibility changes, reconnect and at one-minute intervals. A denial ends planner access
immediately. Brief outages preserve the loaded plan. After three consecutive failed online
checks, hide it until a successful retry. New protected requests always require live checks.
An active view can keep working offline. A newly opened, restored or reactivated planner
waits for a fresh check of the same account, including on Back, Forward and tab return.
Discard results from checks started before the view was hidden. The Setup page and
Your plan sheet retain unsubmitted fields in memory while the view is unavailable.
Restore them only in the same account and page after a successful check. Closing
the sheet, applying the plan or signing out discards the draft.

Recovery uses [per-request PKCE verifiers](https://supabase.com/docs/guides/auth/sessions/pkce-flow).
Open the email in the same browser that requested it. Keep the Supabase Site URL equal to
`APP_URL`. The recovery redirect uses `APP_URL/auth/callback` with the SDK's `sb_flow_id`
query parameter. Verify that the template and redirect preserve it. The callback replaces
the single-use code with a separate HTTP-only cookie for that flow. Only the non-secret
flow identifier reaches the reset form. Require both matching cookies and check the current
account's eligibility before changing its password. Recovery never issues a planner session.

Apply the [recovery migration](../supabase/migrations/20261219190735_serialize_password_recovery.sql)
before deploying the app. The server alone can call `claim_password_recovery`. It checks
eligibility and reserves one request per account across tabs, devices and server instances.
The private RLS table retains one user ID and timestamp per requesting account until account
deletion. Keep the 60-second interval aligned with Auth. A failed send also uses the interval.
If the RPC is unavailable, requests fail closed. Restore it with a reviewed forward migration.

During cooldown the app skips the Auth request so it cannot replace the earlier challenge.
This safeguard covers requests through BACMODS. Direct Auth requests and subsequent sends
can still supersede an earlier link. The app stops new requests when the browser sends eight
pending verifier cookies. Simultaneous starts can exceed that count. Verifiers last 15
minutes, including those for skipped requests. The code cookie lasts five minutes after
opening the link. Use the newest email when multiple messages arrive for the
same account. Request a fresh link for emails issued before per-flow recovery was deployed.
Sign out to clear pending recovery cookies. Retest the SDK's experimental flow ID option
and cookie names on dependency upgrades.

Choosing the current password consumes the one-use code. Return to the email form
and count down the remaining send interval using the verified recovery timestamp.
If the timestamp is missing or invalid, wait a full minute. The replacement URL
keeps just a browser deadline so refreshing preserves the countdown. The database
still enforces the interval even if the browser timer is inaccurate.

Verify the hosted recovery template and Outlook delivery after deployment, including whether
mail scanners consume the link before the tester opens it.
Next.js excludes callback requests from its development access log. Check hosted
logging and redaction separately before testing recovery with a real inbox.

## Eligibility by environment

| Environment | Exact email domain | Additional requirement |
| --- | --- | --- |
| Staging students | `sit.singaporetech.edu.sg` | Active entry for the full address |
| Staging staff, including professors | `singaporetech.edu.sg` | Active entry for the full address |
| SIT production | Proposed student domain `sit.singaporetech.edu.sg` | SIT approves the audience before launch. Staff access needs explicit approval. Staging membership has no effect. |

Each Supabase project has its own Auth users, sessions, eligibility policy and hook
configuration under either [ownership option](MIGRATION.md#production-ownership).
An eligible tester can use the same inbox in production but must register and verify
again. Never copy staging users or tester entries into production.

Trim surrounding whitespace and lowercase the address consistently for comparison. Validate
the address and compare the entire domain. Reject unlisted subdomains, suffix matches and
lookalikes. Preserve dots and plus tags when matching the full address.

The hook checks eligibility at account creation. Next.js must repeat the check on **each
protected request** using the current confirmed address from Supabase Auth. A valid session
alone cannot establish current eligibility after an address change or suspension.

### Project policy and hook

The migration creates two empty tables in the unexposed `private` schema with RLS enabled.
The single row in `private.auth_policy` selects the policy. No row means deny all. Only the
[local seed](../supabase/seed.sql) selects `staging` automatically. Never seed a hosted project.

| Caller | Entry point | Contract |
| --- | --- | --- |
| Supabase Auth | `public.before_user_created(event jsonb)` | Read `user.email` and return an empty object for approval or a generic 403 error. |
| Trusted Next.js server | `public.email_is_eligible(candidate text)` | Pass the current confirmed address from Supabase Auth using the server secret. Require a true result before serving protected data. |

Both use the same private predicate. Neither entry point accepts the environment from the
caller. Browser roles cannot execute these functions or read the tables. A hook alone cannot
revoke access for an existing session.

**Hosted activation is separate.** After approval, apply the reviewed migration to the
intended project with signups closed. In staging, insert one policy row with
`environment = staging` and select **Auth Hooks → Before User Created → Postgres → public →
before_user_created**. Verify the hook and server checks before opening registration.
Never switch staging to production to bypass the list. On the fresh production project, select
`production` only if SIT approves the student-only policy. Otherwise leave it unconfigured
until a reviewed migration implements the approved scope.

### Proposed admin access

The [admin panel](PLAN.md#proposed-admin-panel) awaits professor approval. Role-based access
control (RBAC) would give named operators only the actions assigned to them in that
environment. A staff domain, professor status or staging tester entry alone grants no
administrative rights. Production staff sign-in still needs SIT approval and a reviewed
eligibility change before any staff role can be used there.

After sign-in, show **Admin** only to assigned operators. Next.js must check the session,
current eligibility and the required permission on every admin page and server request,
including direct uploads, preview, history, publish and restore. Keep role assignments
server-controlled and separate from tester membership. Deny access if the role is missing,
revoked or cannot be verified.

If approved, test direct requests from an ordinary student, a staff tester without a role
and an operator whose role was revoked mid-session. Verify that someone allowed only to
upload cannot publish or restore.

### Managing staging testers

Only authorised project operators manage the list. Use lowercase, trimmed school addresses
with one entry per mailbox. An empty list blocks all staging signups.

Once deployed, use **bacmods-staging → Table Editor → private → staging_testers**.
Membership changes require no migration, PR or redeployment.

| Action | Operator change | Effect |
| --- | --- | --- |
| Add a tester | Insert the approved school `email` with `active = true`. Keep one row per normalised address. | The tester can register and verify their own inbox. Adding a row creates no account or invitation. |
| Suspend or reinstate | Set `active` to `false` or `true`. | The next protected request uses the new status, including for an existing session. |
| Remove a tester | Delete the row. | The address loses eligibility. Auth account deletion and clearing browser data are separate actions. |

Use real addresses only for consenting, approved testers in staging. Treat them as personal
data, keep them out of Git and test evidence, and use synthetic timetables throughout.

## Browser state

[use-plan.ts](../src/hooks/use-plan.ts) scopes plans by account ID, programme, intake and term.
Each account has its own active pointer, store and pending edits.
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

### Staging settings

| Setting | Staging decision |
| --- | --- |
| Password | Minimum 10 characters, maximum 72 UTF-8 bytes, no required character classes |
| Confirmation | Require email confirmation before first sign-in. Use a six-digit code for signup. |
| Email OTP expiration | 600 seconds (10 minutes). [Recovery links share this expiry](https://supabase.com/docs/guides/auth/auth-email-passwordless). |
| Sending limits | 60 emails per hour for the project. Each user has a [60-second wait](https://supabase.com/docs/guides/auth/rate-limits) before repeating a request of the same type. |

The signup and recovery templates are configured. Local Mailpit tests do not verify the
hosted SMTP quota. Check the limits, delivery, expiry and recovery redirects on staging.
Review passwordless sign-in separately before opening registration.
SIT production needs its own settings review. [Personal Gmail's ceiling](https://support.google.com/mail/answer/22839?hl=en)
is **500 emails per day per account**, shared across all projects using that mailbox.

[Brevo](https://help.brevo.com/hc/en-us/articles/14925263522578) is a fallback candidate
if Gmail delivery fails. Free addresses may be rewritten.

## Acceptance criteria

- On staging, an authorised tester checks verification and recovery in their own SIT Outlook
  inbox, including the sender, subject prefix and destination of any links. Repeat for the
  approved production sender, with production links and no staging prefix.
- Test UI and direct signup with synthetic local accounts for both domains. Allow active
  entries only. Reject an empty list, missing or inactive entries, and external or lookalike
  domains even if listed. Reject incorrect, expired and reused codes. Test resend and recovery.
- Suspend a tester with a live session and a warm cache. The next protected request must fail.
  Repeat after changing to an ineligible address. Confirm the browser cannot read or edit the list.
- Signed-out and unverified requests receive no protected data, even via share links or
  after a verified user warms the cache.
- In one browser, A's picks survive expiry and sign-in. B sees only B's state. Logs,
  screenshots and CI traces exclude addresses, credentials, codes and recovery links.
