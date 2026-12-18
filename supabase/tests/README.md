# Database tests

These run the migration and an RLS smoke test on a scratch Postgres 16 database. You don't need Supabase for this.

```sh
createdb rwa_test
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/tests/auth-stub.sql
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261210000000_initial_schema.sql
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261218000000_receipts_bucket.sql
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261218010000_security_hardening.sql
psql -d rwa_test -v ON_ERROR_STOP=1 -f supabase/migrations/20261218020000_audit_log_limits.sql
psql -d rwa_test -f supabase/tests/rls-smoke.sql
```

Lines marked "expect 0" must print 0. Each NOTICE line confirms a blocked action, such as a bad invite code, self-approval or moving to another house.
