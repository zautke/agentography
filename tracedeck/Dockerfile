FROM node:24-alpine AS build
WORKDIR /app
RUN corepack enable

COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY tracedeck/server/package.json tracedeck/server/package.json
COPY tracedeck/web/package.json tracedeck/web/package.json
COPY packages packages
RUN pnpm install --frozen-lockfile

COPY tracedeck/server tracedeck/server
COPY tracedeck/web tracedeck/web
ARG GRAFANA_PORT
ARG GRAFANA_DASH_METRICS_UID
ARG GRAFANA_DASH_TRACES_UID
ENV GRAFANA_PORT=$GRAFANA_PORT \
    GRAFANA_DASH_METRICS_UID=$GRAFANA_DASH_METRICS_UID \
    GRAFANA_DASH_TRACES_UID=$GRAFANA_DASH_TRACES_UID
RUN pnpm build

FROM node:24-alpine
WORKDIR /app
ENV NODE_ENV=production
COPY --from=build /app/node_modules ./node_modules
# Same relative depth as in the build stage: pnpm's symlinks point at /app/node_modules/.pnpm.
COPY --from=build /app/packages ./packages
COPY --from=build /app/tracedeck/server/node_modules ./tracedeck/server/node_modules
COPY --from=build /app/tracedeck/server/package.json ./tracedeck/server/package.json
COPY --from=build /app/tracedeck/server/dist ./tracedeck/server/dist
COPY --from=build /app/tracedeck/web/dist ./tracedeck/web/dist
USER node
# The SSE client resumes with /api/stream?since=<cursor per session> — the URL
# grows with the session count and blew past Node's 16 KB default header cap at
# ~750 sessions (HTTP 431, dashboard shows "disconnected" with empty lanes).
# ponytail: 1 MB ≈ 25k sessions; paginate/POST the resume protocol beyond that.
CMD ["node", "--max-http-header-size=1048576", "tracedeck/server/dist/index.js"]
