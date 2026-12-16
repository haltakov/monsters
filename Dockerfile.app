FROM node:26.12.1-alpine AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

# The static export inlines the API origin at build time.
ARG NEXT_PUBLIC_API_URL="https://api.monstersdna.com"
ENV NEXT_PUBLIC_API_URL="$NEXT_PUBLIC_API_URL"
ARG NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID=""
ENV NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID="$NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID"

# Fail before installing/building instead of shipping a healthy-looking site
# with tracking disabled and a /js/script.js endpoint that always returns 503.
RUN node -e 'if (!/^pa-[A-Za-z0-9_-]+$/.test(process.env.NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID || "")) { console.error("Set NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID as a Coolify build variable (pa-… from the MonstersDNA Plausible installation snippet)."); process.exit(1); }'

RUN npm install --global corepack@0.36.0 && corepack enable && corepack prepare pnpm@11.18.0 --activate

WORKDIR /workspace

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml .npmrc ./
COPY apps/web/package.json apps/web/package.json
COPY apps/api/package.json apps/api/package.json
COPY packages/game-core/package.json packages/game-core/package.json

RUN pnpm install --frozen-lockfile --filter @monsters/web...

COPY packages/game-core packages/game-core
COPY apps/web apps/web
COPY deploy/check-analytics.mjs deploy/check-analytics.mjs

RUN pnpm --filter @monsters/game-core build \
  && pnpm --filter @monsters/web build


# Copy the Nginx server, its linked libraries and configuration only.
FROM debian:trixie-slim AS nginx
RUN apt-get update && apt-get install -y --no-install-recommends nginx gettext-base \
 && mkdir -p /runtime/lib \
 && ldd /usr/sbin/nginx | awk '$2 == "=>" && $3 ~ /^\// && $1 !~ /^(libc|libm|libpthread|libdl)\.so/ {print $3}' | xargs cp -L -t /runtime/lib/
ARG NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID
COPY deploy/nginx.conf.template /site.template
RUN PLAUSIBLE_SCRIPT_ID="$NEXT_PUBLIC_PLAUSIBLE_SCRIPT_ID" envsubst '$PLAUSIBLE_SCRIPT_ID' < /site.template > /site.conf
FROM gcr.io/distroless/nodejs22-debian13:nonroot@sha256:985b7a195968208e02e7af9713e0941b395b71a0cc861f218991076a73a28533
COPY --from=nginx /usr/sbin/nginx /usr/sbin/nginx
COPY --from=nginx /runtime/lib/ /usr/lib/
COPY --from=nginx /etc/nginx/mime.types /etc/nginx/mime.types
COPY --from=nginx /site.conf /etc/nginx/site.conf
COPY deploy/runtime.conf /etc/nginx/nginx.conf
COPY --from=builder /workspace/apps/web/out /usr/share/nginx/html
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=5 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/healthz',{redirect:'manual'}).then(r=>process.exit(r.status>=200&&r.status<400?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/sbin/nginx", "-e", "/dev/stderr", "-g", "daemon off;"]
