-- Membership belongs to this database only. A fresh installation denies all
-- requests until an operator configures its policy. Never infer it from a client.
create schema if not exists private;

create table private.auth_policy (
  singleton boolean primary key default true check (singleton),
  environment text not null check (environment in ('staging', 'production'))
);

create table private.staging_testers (
  email text primary key check (
    email = lower(btrim(email, E' \t\r\n\f\013') collate "C") and email <> ''
  ),
  active boolean not null default true,
  added_at timestamptz not null default now()
);

alter table private.auth_policy enable row level security;
alter table private.staging_testers enable row level security;
revoke all on private.auth_policy, private.staging_testers
  from public, anon, authenticated, service_role, supabase_auth_admin;

-- Only this private, read-only predicate needs owner access to the two tables.
-- Neither caller can list addresses. No dynamic SQL or caller-controlled search path.
create function private.email_is_eligible(candidate text)
returns boolean
language sql stable security definer
set search_path = ''
as $$
  with input as (
    select lower(btrim(candidate, E' \t\r\n\f\013') collate "C") as email
  )
  select exists (
    select 1
    from private.auth_policy p cross join input i
    where length(split_part(i.email, '@', 1)) <= 64
      and i.email ~ '^[a-z0-9_+-]+([.][a-z0-9_+-]+)*@(sit[.])?singaporetech[.]edu[.]sg$'
      and case p.environment
        when 'staging' then exists (
          select 1 from private.staging_testers t
          where t.email = i.email and t.active
        )
        -- Production must be explicitly selected after SIT approval. Staff
        -- eligibility would need a separate reviewed policy change.
        when 'production' then split_part(i.email, '@', 2) = 'sit.singaporetech.edu.sg'
        else false
      end
  );
$$;

-- Supabase Auth calls this with the new user, before insertion or delivery.
create function public.before_user_created(event jsonb)
returns jsonb
language sql stable security invoker
set search_path = ''
as $$
  select case
    when private.email_is_eligible(event #>> '{user,email}') then '{}'::jsonb
    else '{"error":{"http_code":403,"message":"Registration is not available for this address."}}'::jsonb
  end;
$$;

-- Server-only RPC for checking the current verified address on every request.
create function public.email_is_eligible(candidate text)
returns boolean
language sql stable security invoker
set search_path = ''
as $$
  select private.email_is_eligible(candidate);
$$;

-- Override Postgres PUBLIC execute and Supabase's default public-schema grants.
revoke all on function private.email_is_eligible(text),
  public.before_user_created(jsonb), public.email_is_eligible(text)
  from public, anon, authenticated, service_role, supabase_auth_admin;
grant usage on schema public, private to supabase_auth_admin, service_role;
grant execute on function private.email_is_eligible(text) to supabase_auth_admin, service_role;
grant execute on function public.before_user_created(jsonb) to supabase_auth_admin;
grant execute on function public.email_is_eligible(text) to service_role;
