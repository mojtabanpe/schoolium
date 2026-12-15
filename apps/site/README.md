# School public site (`apps/site`)

Two production builds share one codebase:

| Configuration                         | Command                             | Output                           | Use                         |
| ------------------------------------- | ----------------------------------- | -------------------------------- | --------------------------- |
| **Demo** (prerender + demo SEO)       | `pnpm nx run site:build:production` | `dist/apps/site/browser`         | `demo.schoolium.ir`         |
| **Real schools** (CSR, neutral shell) | `pnpm nx run site:build-schools`    | `dist/apps/site-schools/browser` | `*.schoolium.ir` (not demo) |

### Local dev with a real school host

1. API on port 3000 with migrated DB and a published school.
2. Open `http://<subdomain>.localhost:4202` (for example `habib-jiroft.localhost:4202`).
3. The site sends `X-School-Subdomain` to the API in dev so tenant resolution matches production Host headers.

Demo profile (default `nx serve site`): `http://localhost:4202`.
