# Schoolium — پلتفرم مدرسه

An Nx monorepo for a Persian (fa-IR) school platform: two independent Angular apps, a
NestJS API, PostgreSQL via Prisma, and a governed Spartan UI layer.

> Stack: **Nx 22.7.5 · Angular 21.2 · NestJS 11 ·
> Prisma 7.9 · PostgreSQL · Spartan (Brain + Helm) · Tailwind 4 · pnpm 11.5**.

## Workspace layout

```text
apps/
  client      Angular customer-facing application   (serve :4200)
  dashboard   Angular internal/admin application     (serve :4201)
  site        Public school website (default template; host-resolved) (serve :4202)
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

- `type:app` (client, dashboard, site) may import only `type:ui`, `type:data-access`, `type:shared`, `type:util`.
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

- Prisma schema: `apps/api/prisma/schema.prisma` (School, Teacher, Student, SchoolClass, Enrollment, Grade, SchoolMembership).
- `PrismaService` (adapter `@prisma/adapter-pg`) + global `PrismaModule`; the DB client is never exposed to Angular.
- DB is configured **only** through `DATABASE_URL`. Copy `.env.example` → `apps/api/.env` (gitignored).
- Local Postgres: `docker compose up -d` (needs Docker; not started here).

Targets on `api`: `prisma-generate`, `db-validate`, `db-migrate` (`migrate deploy`), `db-seed`.

## Multi-tenancy & roles

- **Platform vs school**: `User.role = SUPER_ADMIN` is the platform operator (cross-school,
  not membership-bound). Every other user is scoped by `SchoolMembership` (User↔School with
  a school-level `SchoolRole`: ADMIN/TEACHER/STUDENT/PARENT), resolved server-side per request —
  revoking a membership takes effect immediately (no membership claims in the JWT).
- **Registration**: `POST /auth/register` always creates a `STUDENT`; a submitted `role` is
  accepted for compatibility but ignored. Privileged roles are granted only by a SUPER_ADMIN
  via `PATCH /api/admin/users/:id/role` or by the seed. Memberships are managed via
  `GET/POST /api/admin/schools/:id/members` and `DELETE /api/admin/schools/:id/members/:userId`.
- **Scoping**: list endpoints intersect with the caller's member schools; a client-supplied
  `schoolId` is never trusted (403 when outside the memberships). Single-record reads outside
  the caller's schools return 404 (no existence leak); writes return 403. `POST /schools` and
  `GET /requests` are SUPER_ADMIN-only; `PATCH /schools/:id` also allows an ADMIN member of
  that school. The public school directory (`GET /schools`, anonymous) is unchanged; authenticated
  school users see only their own schools there.
- **Demo**: the fixed demo user is an ADMIN member of `DEMO_SCHOOL_CODE` (seeded), stays
  read-only via the global `DemoReadOnlyGuard` and pinned to that school.
- **CORS is fail-closed**: only origins listed in `API_CORS_ORIGINS` are allowed; unset/empty
  means no origin is allowed (no CORS headers). There is no permissive fallback.

### Applying schema changes

Migrations are additive Prisma migrations under `apps/api/prisma/migrations`. On an existing
database run `pnpm nx run api:db-migrate` (`prisma migrate deploy`) then `pnpm nx run api:db-seed`
(idempotent; creates the demo membership and, when `SEED_SCHOOL_ADMIN_PASSWORD` is set, a
school-level admin). Never edit the database by hand.

## Environment variables

Copy `.env.example` to `apps/api/.env`. Key values: `DATABASE_URL`, `PORT`, `API_CORS_ORIGINS`
(comma-separated app origins; **fail-closed** — unset means no origin is allowed),
`SCHOOL_TIMEZONE`, `SEED_ADMIN_PASSWORD` (platform super admin) and the optional
`SEED_SCHOOL_ADMIN_PASSWORD` (school-level admin for cross-school QA). No secrets are committed.

## Getting started

```sh
pnpm install
cp .env.example apps/api/.env          # then edit DATABASE_URL
docker compose up -d                    # local Postgres (requires Docker)
pnpm nx run api:db-migrate              # apply migrations to your target DB
pnpm nx run-many -t serve -p client dashboard api   # :4200 / :4201 / :3000
```

## School public site (default template)

`apps/site` is one shared Angular app that serves **every school's public website** (Persian RTL,
responsive: home / about / news / contact). The school is resolved from the browser host:
`<subdomain>.schoolium.ir` → subdomain → `GET /api/public/sites/:subdomain`.

- Data: `SchoolSite` (1:1 with School; unique `subdomain`, template, brand colour, logo, tagline,
  about, phone, address, `published`) and `SchoolNews`, added by migration `*_add_school_sites`.
  Reserved labels (`www`, `dashboard`, `api`, …) live in `apps/api/src/app/site/reserved-subdomains.ts`.
- Public API (no auth, GET only): `/api/public/sites/:subdomain[/news[/:id]]` — whitelisted fields of
  **published** sites only; unknown/unpublished → 404. No user/student/teacher data is reachable.
- Admin API: `GET|PUT /api/schools/:schoolId/site`, `GET|POST /api/schools/:schoolId/news`,
  `PATCH|DELETE …/news/:id` — school ADMIN of that school or platform SUPER_ADMIN; the demo user is
  read-only. Only SUPER_ADMIN may change an assigned subdomain. Panel page: «سایت مدرسه».
- Local dev: `pnpm nx run-many -t serve -p api site` → http://localhost:4202 (dev fallback subdomain
  `rajaei`, seeded; override with `?site=<subdomain>`, remembered per session; dev builds only).
- **Needed for P3 (not in this repo yet)**: wildcard DNS `*.schoolium.ir`; wildcard TLS certificate
  (DNS-01); nginx server for `*.schoolium.ir` serving `dist/apps/site/browser` (SPA fallback) and
  proxying `/api` to the API; exclude the reserved hosts (`www`, `dashboard`, `api`) from the wildcard
  server; add the site origin(s) to `API_CORS_ORIGINS` only if the site is ever served cross-origin;
  `dist/apps/site` added to the deploy pipeline; sitemap/SEO (SPA is client-rendered today).

## Verify

```sh
pnpm nx run-many -t lint
pnpm nx run-many -t typecheck -p ui data-access shared-types
pnpm nx run-many -t build -p client dashboard site api ui ui-helm
pnpm nx run-many -t test
pnpm nx graph
```

## Notes / next steps

- The first vertical slice (dashboard «کلاس‌ها», client «مدارس») proves the full dependency chain
  and Persian rendering; extend with real auth, more feature libraries and migrations as needed.
- `apps/api/.env` and `apps/api/src/generated` are gitignored; regenerate the client with
  `pnpm nx run api:prisma-generate`.
