-- Synthetic data only. Never put real APA data here.
-- Disposable local Supabase exercises the stricter staging policy. No testers
-- are seeded. Never replace an existing project policy or seed hosted projects.
insert into private.auth_policy (environment) values ('staging')
on conflict (singleton) do nothing;
