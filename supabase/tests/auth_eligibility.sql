-- Disposable local Postgres only. Abort on the first failed assertion.
begin;
set local plpgsql.check_asserts = on;

do $$
declare
  caller text;
  relation regclass;
begin
  assert (select environment from private.auth_policy) = 'staging', 'expected local staging seed';
  assert not exists (select from private.staging_testers), 'expected fresh empty list';
  foreach relation in array array['private.auth_policy'::regclass, 'private.staging_testers'::regclass,
      'private.password_recovery_requests'::regclass] loop
    assert (select relrowsecurity from pg_class where oid = relation), 'missing RLS';
    foreach caller in array array['anon','authenticated','service_role','supabase_auth_admin'] loop
      assert not has_table_privilege(caller, relation, 'SELECT,INSERT,UPDATE,DELETE,TRUNCATE'),
        'unexpected direct access to private table';
    end loop;
  end loop;
  foreach caller in array array['anon','authenticated'] loop
    assert not has_function_privilege(caller, 'private.email_is_eligible(text)', 'EXECUTE');
    assert not has_function_privilege(caller, 'public.email_is_eligible(text)', 'EXECUTE');
    assert not has_function_privilege(caller, 'public.before_user_created(jsonb)', 'EXECUTE');
    assert not has_function_privilege(caller, 'private.clear_unconfirmed_password()', 'EXECUTE');
  end loop;
  foreach caller in array array['anon','authenticated','supabase_auth_admin'] loop
    assert not has_function_privilege(caller, 'private.claim_password_recovery(text)', 'EXECUTE');
    assert not has_function_privilege(caller, 'public.claim_password_recovery(text)', 'EXECUTE');
  end loop;
  assert not has_function_privilege('service_role', 'public.before_user_created(jsonb)', 'EXECUTE');
  assert not has_function_privilege('supabase_auth_admin', 'public.email_is_eligible(text)', 'EXECUTE');
end;
$$;

-- Check both public entry points against the same cases. No session claims
-- or signup metadata can grant access.
create function pg_temp.check_access(address text, expected boolean)
returns void language plpgsql as $$
declare
  result jsonb;
begin
  assert public.email_is_eligible(address) is not distinct from expected, 'unexpected server decision';
  result := public.before_user_created(jsonb_build_object('user', jsonb_build_object(
    'email', address, 'user_metadata', jsonb_build_object('environment', 'production', 'active', true)
  )));
  if expected then
    assert result = '{}'::jsonb, 'unexpected hook denial';
  else
    assert result #>> '{error,http_code}' = '403', 'expected a signup denial';
  end if;
end;
$$;

select pg_temp.check_access('synthetic.student@sit.singaporetech.edu.sg', false);
insert into private.staging_testers (email, active) values
  ('synthetic.student@sit.singaporetech.edu.sg', true),
  ('synthetic.staff@singaporetech.edu.sg', true),
  ('synthetic.off@sit.singaporetech.edu.sg', false),
  ('synthetic@outside.invalid', true),
  ('synthetic@extra.sit.singaporetech.edu.sg', true),
  ('synthetic@sit.singaporetech.edu.sg.invalid', true),
  ('synthetic@@singaporetech.edu.sg', true);

select pg_temp.check_access('  Synthetic.Student@SIT.SingaporeTech.edu.sg ', true);
select pg_temp.check_access(E'\tSynthetic.Student@SIT.SingaporeTech.edu.sg\r\n', true);
select pg_temp.check_access('synthetic.staff@singaporetech.edu.sg', true);
select pg_temp.check_access(address, false) from unnest(array[
  null, '', 'synthetic@@singaporetech.edu.sg', 'synthetic@outside.invalid',
  'synthetic@extra.sit.singaporetech.edu.sg', 'synthetic@sit.singaporetech.edu.sg.invalid',
  'synthetic.off@sit.singaporetech.edu.sg', 'synthetic.missing@singaporetech.edu.sg',
  'syntheticstudent@sit.singaporetech.edu.sg', 'synthetic.student+alias@sit.singaporetech.edu.sg'
]) as address;

-- Exercise the grants under the actual caller roles.
insert into auth.users (id, email)
  select gen_random_uuid(), email from private.staging_testers
  where email in ('synthetic.student@sit.singaporetech.edu.sg','synthetic.off@sit.singaporetech.edu.sg');
set local role supabase_auth_admin;
do $$
begin
  assert public.before_user_created('{"user":{"email":"synthetic.staff@singaporetech.edu.sg"}}') = '{}'::jsonb;
  assert public.before_user_created('{}') #>> '{error,http_code}' = '403';
end;
$$;
reset role;
set local role service_role;
do $$
begin
  assert public.email_is_eligible('synthetic.student@sit.singaporetech.edu.sg');
  assert not public.claim_password_recovery('synthetic.staff@singaporetech.edu.sg'), 'no Auth user';
  assert not public.claim_password_recovery('synthetic.off@sit.singaporetech.edu.sg'), 'inactive tester';
  assert public.claim_password_recovery(' Synthetic.Student@SIT.SingaporeTech.edu.sg ');
  assert not public.claim_password_recovery('synthetic.student@sit.singaporetech.edu.sg'), 'duplicate';
end;
$$;
reset role;

update private.password_recovery_requests set requested_at = now() - interval '2 minutes';
update auth.users set recovery_sent_at = statement_timestamp() where email = 'synthetic.student@sit.singaporetech.edu.sg';
do $$
begin
  assert not public.claim_password_recovery('synthetic.student@sit.singaporetech.edu.sg'), 'recent send';
  update auth.users set recovery_sent_at = now() - interval '2 minutes' where email = 'synthetic.student@sit.singaporetech.edu.sg';
  assert public.claim_password_recovery('synthetic.student@sit.singaporetech.edu.sg'), 'expired cooldown';
  delete from auth.users where email = 'synthetic.student@sit.singaporetech.edu.sg';
  assert not exists(select from private.password_recovery_requests), 'orphaned cooldown';
end;
$$;

update private.staging_testers set active = false;
select pg_temp.check_access('synthetic.staff@singaporetech.edu.sg', false);
update private.staging_testers set active = true where email = 'synthetic.staff@singaporetech.edu.sg';
select pg_temp.check_access('synthetic.staff@singaporetech.edu.sg', true);
delete from private.staging_testers where email = 'synthetic.student@sit.singaporetech.edu.sg';
select pg_temp.check_access('synthetic.student@sit.singaporetech.edu.sg', false);

delete from private.auth_policy;
select pg_temp.check_access('synthetic.staff@singaporetech.edu.sg', false);
select pg_temp.check_access('synthetic.student@sit.singaporetech.edu.sg', false);
insert into private.auth_policy (environment) values ('production');
select pg_temp.check_access('synthetic.student@sit.singaporetech.edu.sg', true);
select pg_temp.check_access('synthetic.staff@singaporetech.edu.sg', false);
select pg_temp.check_access('synthetic@outside.invalid', false);
select pg_temp.check_access('synthetic@extra.sit.singaporetech.edu.sg', false);
rollback;
