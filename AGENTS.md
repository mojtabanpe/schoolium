<!-- nx configuration start-->
<!-- Leave the start & end comments to automatically receive updates. -->

# General Guidelines for working with Nx

- For navigating/exploring the workspace, invoke the `nx-workspace` skill first - it has patterns for querying projects, targets, and dependencies
- When running tasks (for example build, lint, test, e2e, etc.), always prefer running the task through `nx` (i.e. `nx run`, `nx run-many`, `nx affected`) instead of using the underlying tooling directly
- Prefix nx commands with the workspace's package manager (e.g., `pnpm nx build`, `npm exec nx test`) - avoids using globally installed CLI
- You have access to the Nx MCP server and its tools, use them to help the user
- For Nx plugin best practices, check `node_modules/@nx/<plugin>/PLUGIN.md`. Not all plugins have this file - proceed without it if unavailable.
- NEVER guess CLI flags - always check nx_docs or `--help` first when unsure

## Scaffolding & Generators

- For scaffolding tasks (creating apps, libs, project structure, setup), ALWAYS invoke the `nx-generate` skill FIRST before exploring or calling MCP tools

## When to use nx_docs

- USE for: advanced config options, unfamiliar flags, migration guides, plugin configuration, edge cases
- DON'T USE for: basic generator syntax (`nx g @nx/react:app`), standard commands, things you already know
- The `nx-generate` skill handles generator discovery internally - don't call nx_docs just to look up generator syntax

<!-- nx configuration end-->

# Schoolium conventions

- **Stack is pinned to the `gam-monorepo` toolchain**: Nx 22.7.5, Angular 21.2, NestJS 11,
  Prisma 7.9 + PostgreSQL, Spartan (Brain + Helm) alpha, Tailwind 4, pnpm. Do not upgrade
  versions casually; keep generators compatible with the installed Nx.
- **UI ownership**: apps import reusable primitives only from `@schoolium/ui`. `@schoolium/ui` is
  the sole consumer of `@spartan-ng/helm` (Spartan Helm lives in `libs/spartan`). Boundaries are
  allow-list constraints in `eslint.config.mjs` (`onlyDependOnLibsWithTags`) — Nx's
  `notDependOnLibsWithTags` is transitive and must NOT be used for the app→spartan rule.
- **Every project carries a `type:` tag** (`type:app|ui|spartan|data-access|shared|util|feature`).
- **Persian-first UI**: Vazirmatn font, `dir="rtl"`, `LOCALE_ID: fa-IR` (`provideFaLocale()`), and
  `FaNumberPipe`/`formatFaNumber` for display. Localize at the presentation boundary only — keep
  ids, form-model values, URLs and API payloads machine-readable.
- **No e2e projects** by design (generators run with `--e2eTestRunner=none`). Dashboard serve port
  is fixed at `4201`; client at `4200`; API at `3000` with global prefix `/api`.
- **Database**: configure only via `DATABASE_URL` env. Add changes as Prisma migrations; run
  `api:prisma-generate` after schema edits. Never expose Prisma to Angular.
- Follow the `nx-angular-nestjs-platform` and `spartan` skills for structure and UI work.
