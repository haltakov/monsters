FROM node:26.15.1-alpine@sha256:5f34ae846dc28d3666d2929d94301a3cf79ca946c36f467525ee869dfb171e33 AS builder

ENV PNPM_HOME="/pnpm"
ENV PATH="$PNPM_HOME:$PATH"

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

RUN node -e 'const id=require("./apps/web/src/lib/net/hosted.json").analytics; if (!/^pa-[A-Za-z0-9_-]+$/.test(id)) process.exit(1); require("fs").writeFileSync("/analytics-id", id)'
RUN pnpm --filter @monsters/game-core build \
  && pnpm --filter @monsters/web build


# Copy the Nginx server, its linked libraries and configuration only.
FROM debian:trixie-slim AS nginx
RUN apt-get update && apt-get install -y --no-install-recommends nginx gettext-base \
 && mkdir -p /runtime/lib \
 && ldd /usr/sbin/nginx | awk '$2 == "=>" && $3 ~ /^\// && $1 !~ /^(libc|libm|libpthread|libdl)\.so/ {print $3}' | xargs cp -L -t /runtime/lib/
COPY --from=builder /analytics-id /analytics-id
COPY deploy/nginx.conf.template /site.template
RUN PLAUSIBLE_SCRIPT_ID="$(cat /analytics-id)" envsubst '$PLAUSIBLE_SCRIPT_ID' < /site.template > /site.conf
FROM gcr.io/distroless/nodejs26-debian13:nonroot@sha256:1999add58ac3e8267655ac284abb7a518edd4bc39c2d41fa77beb50844421661
COPY --from=nginx /usr/sbin/nginx /usr/sbin/nginx
COPY --from=nginx /runtime/lib/ /usr/lib/
COPY --from=nginx /etc/nginx/mime.types /etc/nginx/mime.types
COPY --from=nginx /site.conf /etc/nginx/site.conf
COPY deploy/runtime.conf /etc/nginx/nginx.conf
COPY --from=builder /workspace/apps/web/out /usr/share/nginx/html
EXPOSE 3000
HEALTHCHECK --interval=10s --timeout=5s --start-period=90s --retries=5 CMD ["/nodejs/bin/node", "-e", "fetch('http://127.0.0.1:3000/healthz',{redirect:'manual'}).then(r=>process.exit(r.status>=200&&r.status<400?0:1),()=>process.exit(1))"]
ENTRYPOINT ["/usr/sbin/nginx", "-e", "/dev/stderr", "-g", "daemon off;"]
