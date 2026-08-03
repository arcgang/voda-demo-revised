# voda-demo-revised

Vodacom Shop Demo — relational database schema and seed data.

## Database setup

```bash
# Apply schema (idempotent)
psql $DATABASE_URL -f db/migration.sql

# Seed / fully reset demo data (idempotent — safe to re-run)
psql $DATABASE_URL -f db/seed.sql
# or via npm:
npm run db:seed

# Tear down all tables
psql $DATABASE_URL -f db/teardown.sql
```

## Demo reset procedure

Re-running `db/seed.sql` between rehearsal runs is sufficient to restore all
canonical market and product rows — the script uses `ON CONFLICT … DO UPDATE`
upsert semantics so every value is reset even if rows were modified or deleted
after the initial seed.

## Running tests

```bash
npm run test:migration
```
