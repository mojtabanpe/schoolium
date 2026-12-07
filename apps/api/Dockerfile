# The production server is in Iran, where registry.npmjs.org is often unreachable
# (2026-10-25: two deploys died downloading pnpm). Packages come from a mirror instead;
# override with `--build-arg NPM_REGISTRY=...`. A mirror cannot swap a package: every
# tarball is checked against the sha512 in pnpm-lock.yaml, and pnpm itself against the
# hash pinned below (taken from registry.npmjs.org) — update both when pnpm changes.
ARG NPM_REGISTRY=https://package-mirror.liara.ir/repository/npm
# Same for Debian (`apt-get` crawled for 25 minutes against deb.debian.org). apt still
# checks every package against Debian's own signing key, so plain HTTP is fine here.
ARG DEBIAN_MIRROR=http://linux-mirror.liara.ir/repository
ARG PNPM=pnpm@11.5.1+sha512.93f7b57422ea7068257235b4c16eb60762eb68e1dc23723199cc739043ea9be2c4143274a399d8c6defa2b1176226d9ca1c4b63482d6200c1a8fbaa78c1d1485

FROM node:22-bookworm-slim AS dependencies
ARG NPM_REGISTRY
ARG PNPM
ARG DEBIAN_MIRROR

ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
# For every pnpm command, not just the installs: `pnpm nx` re-runs an install of its
# own when the workspace has grown since the last one. pnpm 11 ignores npm_config_*.
ENV pnpm_config_registry=$NPM_REGISTRY/
ENV DATABASE_URL=postgresql://build:build@127.0.0.1:5432/build
RUN sed -i \
    -e "s#http://deb.debian.org/debian-security#$DEBIAN_MIRROR/debian-security#" \
    -e "s#http://deb.debian.org/debian#$DEBIAN_MIRROR/debian#" \
    /etc/apt/sources.list.d/debian.sources \
  && apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare "$PNPM" --activate

WORKDIR /workspace
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
# @prisma/engines' postinstall downloads the schema engine from binaries.prisma.sh,
# which no mirror carries and which the server's network throttles to a trickle (the
# build stalled there for 20 minutes). Its cache lives in a persistent mount instead, so
# it is downloaded once per Prisma version; the postinstall copies it into
# node_modules, which is where `prisma migrate` reads it. After a Prisma upgrade, seed
# the mount on the server from an image that has the new engine (see README).
RUN --mount=type=cache,id=gam-api-pnpm,target=/pnpm/store \
  --mount=type=cache,id=gam-api-prisma,target=/root/.cache/prisma \
  pnpm install --frozen-lockfile

FROM dependencies AS builder

COPY . .
RUN pnpm nx run api:prune

FROM node:22-bookworm-slim AS runtime
ARG NPM_REGISTRY
ARG PNPM
ARG DEBIAN_MIRROR

ENV NODE_ENV=production
ENV PORT=3000
ENV PNPM_HOME=/pnpm
ENV PATH=$PNPM_HOME:$PATH
ENV COREPACK_NPM_REGISTRY=$NPM_REGISTRY
# For every pnpm command, not just the installs: `pnpm nx` re-runs an install of its
# own when the workspace has grown since the last one. pnpm 11 ignores npm_config_*.
ENV pnpm_config_registry=$NPM_REGISTRY/
RUN sed -i \
    -e "s#http://deb.debian.org/debian-security#$DEBIAN_MIRROR/debian-security#" \
    -e "s#http://deb.debian.org/debian#$DEBIAN_MIRROR/debian#" \
    /etc/apt/sources.list.d/debian.sources \
  && apt-get update \
  && apt-get install -y --no-install-recommends openssl \
  && rm -rf /var/lib/apt/lists/*
RUN corepack enable && corepack prepare "$PNPM" --activate

WORKDIR /app
COPY --from=builder /workspace/dist/apps/api/package.json ./
COPY --from=builder /workspace/dist/apps/api/pnpm-lock.yaml ./
RUN --mount=type=cache,id=gam-api-pnpm,target=/pnpm/store \
  pnpm install --prod --frozen-lockfile --ignore-scripts
COPY --from=builder /workspace/dist/apps/api/main.js ./main.js

USER node
EXPOSE 3000
CMD ["node", "main.js"]
