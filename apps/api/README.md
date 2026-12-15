# GAM API

NestJS API for GAM. PostgreSQL is accessed through Prisma; the dashboard,
public website, and room application all use this backend.

## Local first run

1. Create a local `.env` from the root `.env.example` and replace every
   placeholder. Keep this file out of Git.
2. Start PostgreSQL (the only local container), then apply the committed Prisma
   migrations and the idempotent seed:

   ```bash
   docker compose up -d
   pnpm nx run api:db-migrate
   pnpm nx run api:db-seed
   ```

3. Start the API on the host:

   ```bash
   pnpm nx serve api
   ```

The readiness endpoint is
`GET http://localhost:3000/api/health/ready`.

## First production/server run

For an empty installation, store `DATABASE_URL`, both JWT secrets, and all
`SEED_ADMIN_*` values in the server or CI secret manager. Then run:

```bash
pnpm install --frozen-lockfile
pnpm nx run api:db-migrate
pnpm nx run api:db-seed
pnpm nx build api
```

`db-migrate` uses `prisma migrate deploy`, so it only applies committed
migrations. The seed is safe to run more than once: permissions and role
mappings are upserted, and an existing administrator is not deleted. On later
runs, the seed does not replace that administrator's password.

Do not place real passwords or JWT secrets in the repository. After the first
successful login, rotate or remove the `SEED_ADMIN_PASSWORD` secret from the
deployment environment.

To move the verified local dataset instead, export it once:

```bash
pnpm nx run api:db-export-data
```

Copy `.local/gam-postgres-seed.json`, its `.sha256` file, and the
`.local/storage` directory to the server. On a fresh database run migrations
and the idempotent import; do not run `db-seed` first because this dataset
already contains the administrator, permissions, and role mappings:

```bash
pnpm nx run api:db-migrate
DATA_SEED_PATH=/secure/path/gam-postgres-seed.json pnpm nx run api:db-import-data
```

The JSON contains personal data and password hashes. It is ignored by Git and
must only be transferred through a secure channel.

## Provision a real trial school (CLI)

One-off, idempotent provisioning for a non-demo school (`is_demo=false`): default
public site template (settings + one hero slide), no demo seed data, and a single
`ADMIN` membership for that school. Subdomains must not be on the reserved list
(`www`, `api`, `dashboard`, `room`, `admin`, `demo` for provisioning only; `demo` remains a valid school host for tenant resolution).

Apply migrations first (`pnpm nx run api:db-migrate`), then:

```bash
cd apps/api
pnpm exec tsx prisma/provision-trial-school.ts \
  --name "نام مدرسه" \
  --code SCH-UNIQUE-001 \
  --subdomain school-subdomain \
  --city "شهر" \
  --admin-name "نام مدیر" \
  --admin-email admin@school.example \
  --admin-username admin_user \
  --trial-end 2027-02-15 \
  --password-file /secure/path/admin-password.txt
```

Optional: `--rotate-password` on a re-run to issue a new password (still written
only to `--password-file`). JSON on stdout omits the password.

Nx wrapper: `pnpm nx run api:provision-trial-school -- --name "..." ...`

Integration tests: `pnpm nx run api:test` with `DATABASE_URL` set runs
`provision-trial-school.integration.spec.ts` against PostgreSQL.

## Scope of this phase

- PostgreSQL, Prisma, NestJS, JWT authentication, role/permission checks, and
  the initial administrator seed are enabled.
- The frontend runtime has no Supabase dependency or fallback.
- The imported rows are served from PostgreSQL `app_records`; users, roles,
  permissions, sessions and audit data use canonical Prisma models. Storage
  objects are served locally by NestJS.

## Local Supabase import

The local import keeps the source unchanged. Existing users are transformed
into the Prisma `users` model while every public row is also retained losslessly
in `app_records`. Storage metadata is retained there as well, and the
actual objects are copied to the ignored `.local/storage` directory mounted at
`/app/storage` in the API container.
