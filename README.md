# Schoolium — پلتفرم مدرسه

An Nx monorepo for a Persian (fa-IR) school platform: two independent Angular apps, a
NestJS API, PostgreSQL via Prisma, and a governed Spartan UI layer.

> Stack mirrors the proven `gam-monorepo` toolchain: **Nx 22.7.5 · Angular 21.2 · NestJS 11 ·
> Prisma 7.9 · PostgreSQL · Spartan (Brain + Helm) · Tailwind 4 · pnpm 11.5**.

## Workspace layout

```text
apps/
  client      Angular customer-facing application   (serve :4200)
  dashboard   Angular internal/admin application     (serve :4201)
  api         NestJS HTTP API (global prefix /api)   (serve :3000)
libs/
  spartan/    Spartan-owned Helm components + config  → @spartan-ng/helm/*   (type:spartan)
  ui/         Product-owned wrappers (AppButton, …)   → @schoolium/ui        (type:ui)
  data-access/ Typed HTTP services + API_URL token    → @schoolium/data-access (type:data-access)
  shared/
    types/    Shared domain models (transport shapes) → @schoolium/shared/types (type:shared)
```

## UI ownership rule (enforced)

`@nx/enforce-module-boundaries` (see `eslint.config.mjs`) uses **allow-list** constraints, so the
check is on the directly-imported project (Nx's `notDependOnLibsWithTags` is transitive and would
wrongly flag `app → ui → spartan`):

- `type:app` (client, dashboard) may import only `type:ui`, `type:data-access`, `type:shared`, `type:util`.
  → Apps must **never** import `@spartan-ng/helm` or `libs/spartan` directly.
- `type:ui` may import `type:spartan` — it is the only layer that wraps Helm.
- `type:spartan` may import only `type:util`/`type:shared` — never apps, wrappers or features.
- `type:data-access` may import only `type:shared`/`type:util`.

Reusable visual primitives live in `libs/ui`; app/feature-specific components stay in the apps.

## Persian typography & numerals

- **Vazirmatn** is the default font (self-hosted at `apps/*/public/fonts/vazirmatn-variable.woff2`,
  `@font-face` in each app's `styles.scss`), applied at the document root.
- Both apps set `lang="fa" dir="rtl"` and `LOCALE_ID: fa-IR` via `provideFaLocale()` from `@schoolium/ui`.
- `FaNumberPipe` and `formatFaNumber`/`toPersianDigits` render user-visible numbers with Persian
  digits (`۰۱۲۳۴۵۶۷۸۹`) at the presentation boundary. IDs, form-model values and API payloads stay
  machine-readable — localize only when displaying.

## API, PostgreSQL & Prisma

- Prisma schema: `apps/api/prisma/schema.prisma` (School, Teacher, Student, SchoolClass, Enrollment, Grade).
- `PrismaService` (adapter `@prisma/adapter-pg`) + global `PrismaModule`; the DB client is never exposed to Angular.
- DB is configured **only** through `DATABASE_URL`. Copy `.env.example` → `apps/api/.env` (gitignored).
- Local Postgres: `docker compose up -d` (needs Docker; not started here).

Targets on `api`: `prisma-generate`, `db-validate`, `db-migrate` (`migrate deploy`), `db-seed`.

## Environment variables

Copy `.env.example` to `apps/api/.env`. Key values: `DATABASE_URL`, `PORT`, `API_CORS_ORIGINS`
(comma-separated app origins), `SCHOOL_TIMEZONE`. No secrets are committed.

## Getting started

```sh
pnpm install
cp .env.example apps/api/.env          # then edit DATABASE_URL
docker compose up -d                    # local Postgres (requires Docker)
pnpm nx run api:db-migrate              # apply migrations to your target DB
pnpm nx run-many -t serve -p client dashboard api   # :4200 / :4201 / :3000
```

## Verify

```sh
pnpm nx run-many -t lint
pnpm nx run-many -t typecheck -p ui data-access shared-types
pnpm nx run-many -t build -p client dashboard api ui ui-helm
pnpm nx run-many -t test
pnpm nx graph
```

## Notes / next steps

- The first vertical slice (dashboard «کلاس‌ها», client «مدارس») proves the full dependency chain
  and Persian rendering; extend with real auth, more feature libraries and migrations as needed.
- `apps/api/.env` and `apps/api/src/generated` are gitignored; regenerate the client with
  `pnpm nx run api:prisma-generate`.
