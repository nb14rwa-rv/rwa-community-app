# Database tests

These run the migrations and RLS tests on a scratch Postgres 16 database. You don't need Supabase for this. Always apply every migration in filename order: later ones change grants, roles and policies, and the tests check the final state.

```sh
createdb rwa_test
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/tests/auth-stub.sql
for f in supabase/migrations/*.sql; do psql -d rwa_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d rwa_test -f supabase/tests/rls-smoke.sql
```

Lines marked "expect 0" must print 0. Each NOTICE line confirms a blocked action, such as a bad invite code, self-approval or moving to another house.

## Admin-path test

`rls-admin.sql` covers what the smoke test doesn't: committee maker-checker, claim reject/dispute/approve, admin and auditor access, fees and payments, audit-log integrity, and the `anon` role. It asserts, so you don't read the output. A failed check aborts with `FAIL ...` and a non-zero exit, and a clean run ends with `ALL ADMIN-PATH CHECKS PASSED`.

It needs its own fresh database with every migration applied. Some of its checks depend on later migrations, such as the grant lockdown and the notices policy:

```sh
createdb rwa_admin_test
psql -d rwa_admin_test -v ON_ERROR_STOP=1 -f supabase/tests/auth-stub.sql
for f in supabase/migrations/*.sql; do psql -d rwa_admin_test -v ON_ERROR_STOP=1 -f "$f"; done
psql -d rwa_admin_test -f supabase/tests/rls-admin.sql
```

No local Postgres? Run the same files inside `docker run -d -e POSTGRES_PASSWORD=x -e POSTGRES_DB=rwa_admin_test postgres:16` using `docker exec -i <container> psql -U postgres -d rwa_admin_test < file.sql`.
