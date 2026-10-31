# Production container (see docker-compose.yml for full stack with PostgreSQL)
#
# Node 24, not 20 — and please do not downgrade this without re-reading the note.
# Node's web-streams TransformStream has a shutdown race: a write is scheduled, the readable side
# is cancelled (a client navigating away mid-response), the controller's algorithms are cleared,
# and the pending write then reaches performTransform and throws an internal TypeError:
#     ⨯ [TypeError: controller[kState].transformAlgorithm is not a function] { digest: '…' }
# Upstream: nodejs/node#62036 (fixed in Node 24.15.0); surfaced for Next.js apps as
# vercel/next.js#68319 and discussion #75995. Next.js streams every App Router response, so this
# fires on ordinary mobile behaviour — tapping a product then hitting Back — not on bad input.
# It is not an application defect and cannot be fixed in app code.
#
# Measured on this repository, production build, identical workload:
#   node v20.20.2 → 25 aborted streaming requests produced 1 unhandled TypeError
#   node v24.21.0 → 145 aborted streaming requests produced 0 unhandled errors of any kind
# Compatibility verified under Node 24.21.0 before this change: Prisma 5.22 client executes a
# real query (engines allow >=16.13), sharp 0.35.5 encodes and re-reads a PNG via N-API, and
# next@15.5.27 declares engines ">= 20.0.0". The deps stage below already runs
# `npm rebuild sharp` and `prisma generate`, so both native pieces are rebuilt for whatever
# Node this image ships — the bump is self-consistent. All suites re-run green against a
# Node 24 server: smoke 60/0, api-regressions 84/0, recovery 53, unit 124/124.
FROM node:24-bookworm-slim AS deps
RUN apt-get update -qq && apt-get install -y -qq openssl ca-certificates && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY package.json package-lock.json* ./
# prisma schema needed for the postinstall `prisma generate` (use PROD schema: postgresql + correct binaryTargets)
COPY prisma ./prisma
RUN npm ci --ignore-scripts && npx prisma generate --schema prisma/schema.prod.prisma && npm rebuild sharp --foreground-scripts

FROM node:24-bookworm-slim AS builder
RUN apt-get update -qq && apt-get install -y -qq openssl && rm -rf /var/lib/apt/lists/*
WORKDIR /app
COPY --from=deps /app/node_modules ./node_modules
COPY . .
ENV NEXT_TELEMETRY_DISABLED=1
# cap Node heap so `next build` fits in small VPS RAM (2GB, no swap by default)
ENV NODE_OPTIONS=--max-old-space-size=614
# production build uses the PostgreSQL schema (same as `npm run build` script)
# Catalogue/admin routes render at request time. Do not pass live DB credentials
# as build arguments (they leak through image provenance/cache metadata).
# DATABASE_URL is supplied only to the running container.
# minimize build-time memory: no webpack cache, single worker
ENV WEBPACK_CACHE=false NEXT_PRIVATE_WORKER_THREADS=1
# `next build` imports every route module to collect page data, and lib/session-token.ts
# refuses to initialise in production without SESSION_SECRET — so the build, not just the
# running container, needs one. This value exists ONLY in this builder stage: ENV does not
# propagate to the runner stage, and the running container gets the real secret from the
# platform environment. It is deliberately a fixed build-only string rather than the
# production key, so the signing secret never lands in image history or layer cache.
# Do NOT default it to the real SESSION_SECRET.
ARG SESSION_SECRET=build-only-not-a-runtime-secret-0000000000000000000000000000
ENV SESSION_SECRET=$SESSION_SECRET
RUN npx prisma generate --schema prisma/schema.prod.prisma && npm run build

FROM node:24-bookworm-slim AS runner
# util-linux provides setpriv, which the entrypoint uses to drop from root to the app
# user AFTER it has fixed ownership of the mounted uploads volume (see below).
RUN apt-get update -qq && apt-get install -y -qq openssl util-linux && rm -rf /var/lib/apt/lists/* \
 && groupadd --system --gid 1001 sinzo \
 && useradd --system --uid 1001 --gid sinzo --home-dir /app --shell /usr/sbin/nologin sinzo
WORKDIR /app
ENV NODE_ENV=production
COPY --from=builder /app/.next ./.next
COPY --from=builder /app/node_modules ./node_modules
COPY --from=builder /app/public ./public
COPY --from=builder /app/package.json ./package.json
COPY --from=builder /app/prisma ./prisma
# The entrypoint needs the schema safety net after runtime DATABASE_URL is set.
COPY --from=builder /app/scripts/ensure-db.js ./scripts/ensure-db.js
COPY --from=builder /app/scripts/abandoned-worker.js ./scripts/abandoned-worker.js
COPY --from=builder /app/next.config.mjs ./next.config.mjs
# entrypoint: runs prisma/migrate-from-neon.js first when MIGRATE_ON_BOOT is set in the panel, then the app
COPY --from=builder /app/docker-entrypoint.sh /usr/local/bin/sinzo-entrypoint.sh
# The app only needs to write inside public/uploads (WhatsApp media) — everything else is
# read-only at runtime. Owning the tree as the unprivileged user is what lets the container
# stop running as root without breaking uploads.
RUN chmod +x /usr/local/bin/sinzo-entrypoint.sh \
 && mkdir -p /app/public/uploads/wa \
 && chown -R sinzo:sinzo /app
EXPOSE 3000
# Deliberately NOT `USER sinzo`: the entrypoint has to start as root so it can chown a
# pre-existing, root-owned `uploads:` volume from an earlier deployment, and it drops to
# sinzo itself with setpriv before exec'ing the app. A brand-new deployment never needs
# that step, and an upgrade heals on the first boot instead of failing every upload.
ENTRYPOINT ["/usr/local/bin/sinzo-entrypoint.sh"]
# ensure DB columns on container start (runs before next start)
CMD ["npm", "run", "start"]
