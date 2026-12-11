# Database tests

These run the migrations and RLS tests on a scratch Postgres 16 database. You don't need Supabase for this. Always apply every migration in filename order: later ones change grants, roles and policies, and the tests check the final state.

```sh
bash scripts/db-test.sh
```

This starts a throwaway `postgres:16` Docker container (`rwa-db-test`, no published port), builds two fresh databases (`rwa_test`, `rwa_admin_test`) with `auth-stub.sql` and every migration in filename order, runs both test files, removes the container, and prints `DB TESTS PASSED`. It needs Docker running; no local Postgres or Supabase. The first run pulls `postgres:16`. `bash scripts/db-test.sh --keep` migrates `rwa_test` only, skips the RLS tests and leaves the container running (remove it with `docker rm -f rwa-db-test`).

`rls-smoke.sql` has no assertions, so its "expect 0" lines still need a human to read them; only `rls-admin.sql` fails the run by itself.

Lines marked "expect 0" must print 0. Each NOTICE line confirms a blocked action, such as a bad invite code, self-approval or moving to another house.

## Admin-path test

`rls-admin.sql` covers what the smoke test doesn't: committee maker-checker, claim reject/dispute/approve, admin and auditor access, fees and payments, audit-log integrity, and the `anon` role. It asserts, so you don't read the output. A failed check aborts with `FAIL ...` and a non-zero exit, and a clean run ends with `ALL ADMIN-PATH CHECKS PASSED`.

The runner gives it its own fresh database with every migration applied. Some of its checks depend on later migrations, such as the grant lockdown and the notices policy.
