/**
 * Idempotent, lossless upgrade helper: master (f8c9293) -> feat/gam-base-demo.
 *
 * Why this exists:
 * `master` created PascalCase tables (`"User"`, `"School"`, `"SiteRequest"`,
 * `"SchoolSite"`, `"SchoolNews"`, ...) and `enum "Role"` in schema `public`.
 * `feat/gam-base-demo` uses Gam's 34 migrations + Schoolium's 5 multi-tenant
 * migrations (snake_case tables in `public`, also creating `enum "Role"`).
 * Running `prisma migrate deploy` directly on a `master` DB fails with:
 *   ERROR: type "Role" already exists (42710).
 *
 * What this script does (two phases, both idempotent):
 *   Phase 1 (`--archive`):
 *     Moves all `master` tables, `_prisma_migrations`, and enums (`"Role"`,
 *     `"SchoolRole"`) from `public` into schema `legacy_master` without
 *     deleting a single row. After this, `prisma migrate deploy` succeeds.
 *   Phase 2 (`--import`):
 *     Copies preserved rows from `legacy_master` into the new `public` tables:
 *       - `"SiteRequest"`      -> `site_requests`
 *       - `"School"`+`"SchoolSite"` -> `schools` + `app_records` (`public.site_settings`)
 *       - `"SchoolNews"`       -> `app_records` (`public.announcements`)
 *       - `"User"`             -> `users`
 *       - `"SchoolMembership"` -> `school_memberships`
 *     Original `legacy_master` schema stays intact for audit or rollback.
 *
 * Usage:
 *   DATABASE_URL=... pnpm exec tsx apps/api/prisma/upgrade-from-master.ts --archive
 *   cd apps/api && DATABASE_URL=... pnpm exec prisma migrate deploy --config prisma.config.ts
 *   DATABASE_URL=... pnpm exec tsx apps/api/prisma/upgrade-from-master.ts --import
 */
import 'dotenv/config';
import { Client } from 'pg';

const MASTER_TABLES = [
  '_prisma_migrations',
  'Grade',
  'Enrollment',
  'SchoolClass',
  'Student',
  'Teacher',
  'SchoolNews',
  'SchoolSite',
  'SchoolMembership',
  'SiteRequest',
  'RefreshToken',
  'School',
  'User',
];

const MASTER_TYPES = ['SchoolRole', 'Role'];

async function archiveMaster(db: Client): Promise<void> {
  const { rows } = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.tables
       WHERE table_schema = 'public' AND table_name = 'SiteRequest'
     ) AS exists`,
  );
  if (!rows[0]?.exists) {
    console.log(
      'No legacy master PascalCase tables found in public — skipping archive.',
    );
    return;
  }

  await db.query('BEGIN');
  try {
    await db.query('CREATE SCHEMA IF NOT EXISTS legacy_master');
    for (const table of MASTER_TABLES) {
      await db.query(
        `DO $$ BEGIN
           IF EXISTS (
             SELECT 1 FROM information_schema.tables
             WHERE table_schema = 'public' AND table_name = '${table}'
           ) THEN
             EXECUTE 'ALTER TABLE public."${table}" SET SCHEMA legacy_master';
           END IF;
         END $$;`,
      );
    }
    for (const typeName of MASTER_TYPES) {
      await db.query(
        `DO $$ BEGIN
           IF EXISTS (
             SELECT 1 FROM pg_type t
             JOIN pg_namespace n ON n.oid = t.typnamespace
             WHERE n.nspname = 'public' AND t.typname = '${typeName}'
           ) THEN
             EXECUTE 'ALTER TYPE public."${typeName}" SET SCHEMA legacy_master';
           END IF;
         END $$;`,
      );
    }
    await db.query('COMMIT');
    console.log('Archived legacy master schema into `legacy_master`.');
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function importFromLegacy(db: Client): Promise<void> {
  const { rows: schemaCheck } = await db.query<{ exists: boolean }>(
    `SELECT EXISTS (
       SELECT 1 FROM information_schema.schemata WHERE schema_name = 'legacy_master'
     ) AS exists`,
  );
  if (!schemaCheck[0]?.exists) {
    console.log('No `legacy_master` schema present — nothing to import.');
    return;
  }

  await db.query('BEGIN');
  try {
    // 1. SiteRequest -> site_requests
    const reqRes = await db.query(`
      INSERT INTO public.site_requests
        (id, full_name, contact, school_name, plan, message, status, created_at, updated_at)
      SELECT
        id::uuid, "fullName", contact, "schoolName", plan, message, status, "createdAt", "updatedAt"
      FROM legacy_master."SiteRequest"
      ON CONFLICT (id) DO NOTHING
    `);

    // 2. School (+ SchoolSite) -> schools
    const schoolRes = await db.query(`
      INSERT INTO public.schools
        (id, name, code, subdomain, city, is_demo, published, created_at, updated_at)
      SELECT
        s.id::uuid,
        s.name,
        s.code,
        COALESCE(ss.subdomain, lower(regexp_replace(s.code, '[^a-zA-Z0-9-]', '-', 'g'))),
        s.city,
        false,
        COALESCE(ss.published, false),
        s."createdAt",
        s."updatedAt"
      FROM legacy_master."School" s
      LEFT JOIN legacy_master."SchoolSite" ss ON ss."schoolId" = s.id
      ON CONFLICT (id) DO NOTHING
    `);

    // 3. User -> users
    const userRes = await db.query(`
      INSERT INTO public.users
        (id, email, username, password_hash, full_name, role, is_active, created_at, updated_at)
      SELECT
        id::uuid,
        email,
        username,
        "passwordHash",
        "displayName",
        role::text::public."Role",
        "isActive",
        "createdAt",
        "updatedAt"
      FROM legacy_master."User"
      ON CONFLICT (id) DO NOTHING
    `);

    // 4. SchoolMembership -> school_memberships
    const memRes = await db.query(`
      INSERT INTO public.school_memberships
        (id, user_id, school_id, school_role, created_at)
      SELECT
        id::uuid,
        "userId"::uuid,
        "schoolId"::uuid,
        "schoolRole"::text::public."Role",
        "createdAt"
      FROM legacy_master."SchoolMembership"
      ON CONFLICT (user_id, school_id) DO NOTHING
    `);

    // 5. SchoolSite -> app_records (public.site_settings)
    const { rows: sites } = await db.query<{
      schoolId: string;
      schoolName: string;
      brandColor: string;
      logoUrl: string | null;
      tagline: string | null;
      about: string | null;
      phone: string | null;
      address: string | null;
    }>(`
      SELECT
        ss."schoolId",
        s.name AS "schoolName",
        ss."brandColor",
        ss."logoUrl",
        ss.tagline,
        ss.about,
        ss.phone,
        ss.address
      FROM legacy_master."SchoolSite" ss
      JOIN legacy_master."School" s ON s.id = ss."schoolId"
    `);

    let siteSettingsCount = 0;
    for (const site of sites) {
      const pairs: [string, string | null][] = [
        ['school_name', site.schoolName],
        ['primary_color', site.brandColor],
        ['logo_url', site.logoUrl],
        ['school_tagline', site.tagline],
        ['about_text', site.about],
        ['contact_phone', site.phone],
        ['contact_address', site.address],
      ];
      for (const [key, value] of pairs) {
        if (!value) continue;
        const r = await db.query(
          `INSERT INTO public.app_records (school_id, source_table, source_id, payload, imported_at)
           VALUES ($1::uuid, 'public.site_settings', $2, $3::jsonb, now())
           ON CONFLICT (school_id, source_table, source_id) DO NOTHING`,
          [site.schoolId, key, JSON.stringify({ key, value })],
        );
        siteSettingsCount += r.rowCount ?? 0;
      }
    }

    // 6. SchoolNews -> app_records (public.announcements)
    const newsRes = await db.query(`
      INSERT INTO public.app_records
        (school_id, source_table, source_id, payload, imported_at)
      SELECT
        n."schoolId"::uuid,
        'public.announcements',
        n.id,
        jsonb_build_object(
          'id', n.id,
          'title', n.title,
          'content', n.body,
          'is_published', n.published,
          'created_at', n."createdAt",
          'updated_at', n."updatedAt"
        ),
        now()
      FROM legacy_master."SchoolNews" n
      ON CONFLICT (school_id, source_table, source_id) DO NOTHING
    `);

    await db.query('COMMIT');
    console.log(
      JSON.stringify(
        {
          imported: {
            site_requests: reqRes.rowCount ?? 0,
            schools: schoolRes.rowCount ?? 0,
            users: userRes.rowCount ?? 0,
            school_memberships: memRes.rowCount ?? 0,
            site_settings_rows: siteSettingsCount,
            announcements_from_news: newsRes.rowCount ?? 0,
          },
        },
        null,
        2,
      ),
    );
  } catch (error) {
    await db.query('ROLLBACK');
    throw error;
  }
}

async function main() {
  const mode = process.argv[2];
  if (mode !== '--archive' && mode !== '--import') {
    console.error('Usage: upgrade-from-master.ts --archive | --import');
    process.exit(1);
  }
  const url = process.env['DATABASE_URL'];
  if (!url) {
    console.error('DATABASE_URL is required');
    process.exit(1);
  }
  const db = new Client({ connectionString: url });
  await db.connect();
  try {
    if (mode === '--archive') {
      await archiveMaster(db);
    } else {
      await importFromLegacy(db);
    }
  } finally {
    await db.end();
  }
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});
