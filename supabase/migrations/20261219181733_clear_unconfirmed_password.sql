-- A repeat signup can retain the first registrant's password. Discard any
-- pre-verification credential in the very transaction that confirms the
-- address, including for direct Supabase signups. A failed subsequent password
-- setup then leaves only inbox-based recovery, never the earlier password.
create function private.clear_unconfirmed_password()
returns trigger
language plpgsql security invoker
set search_path = ''
as $$
begin
  new.encrypted_password := null;
  return new;
end;
$$;

revoke all on function private.clear_unconfirmed_password()
  from public, anon, authenticated, service_role;

create trigger bacmods_clear_unconfirmed_password
before update of email_confirmed_at on auth.users
for each row
when (old.email_confirmed_at is null and new.email_confirmed_at is not null)
execute function private.clear_unconfirmed_password();
