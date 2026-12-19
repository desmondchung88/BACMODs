-- Reserve a send before Auth can replace the account's active PKCE challenge.
-- One timestamp per user, shared by all instances and browsers.
create table private.password_recovery_requests (
  user_id uuid primary key references auth.users(id) on delete cascade,
  requested_at timestamptz not null
);
alter table private.password_recovery_requests enable row level security;
revoke all on private.password_recovery_requests
  from public, anon, authenticated, service_role, supabase_auth_admin;

create function private.claim_password_recovery(candidate text)
returns boolean
language plpgsql volatile security definer
set search_path = ''
as $$
declare
  address text := lower(btrim(candidate) collate "C");
  cutoff timestamptz := statement_timestamp() - interval '60 seconds';
begin
  if not private.email_is_eligible(address) then
    return false;
  end if;

  -- Also respect the actual Auth send time if delivery followed the reservation.
  -- The unique index serializes concurrent claims even on first use.
  insert into private.password_recovery_requests as pending (user_id, requested_at)
    select id, statement_timestamp() from auth.users
    where email = address and not is_sso_user and deleted_at is null
      and (recovery_sent_at is null or recovery_sent_at <= cutoff)
  on conflict (user_id) do update set requested_at = excluded.requested_at
    where pending.requested_at <= cutoff;
  return found;
end;
$$;

create function public.claim_password_recovery(candidate text)
returns boolean
language sql volatile security invoker
set search_path = ''
as $$
  select private.claim_password_recovery(candidate);
$$;

revoke all on function private.claim_password_recovery(text), public.claim_password_recovery(text)
  from public, anon, authenticated, service_role, supabase_auth_admin;
grant execute on function private.claim_password_recovery(text), public.claim_password_recovery(text)
  to service_role;
