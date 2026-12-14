# syntax=docker/dockerfile:1

FROM node:22-bookworm-slim AS build
WORKDIR /app
RUN corepack enable
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN pnpm install --frozen-lockfile
COPY . .
RUN pnpm build

FROM node:22-bookworm-slim AS runtime
ENV NODE_ENV=production
WORKDIR /app
RUN corepack enable \
  && groupadd --system --gid 10001 lunar \
  && useradd --system --uid 10001 --gid lunar --home-dir /app lunar
COPY package.json pnpm-lock.yaml ./
COPY patches ./patches
RUN pnpm install --prod --frozen-lockfile
COPY --from=build --chown=lunar:lunar /app/dist ./dist
COPY --from=build --chown=lunar:lunar /app/static ./static
COPY --from=build --chown=lunar:lunar /app/src ./src
COPY --from=build --chown=lunar:lunar /app/config.js ./config.js
ENV PORT=16723
EXPOSE 16723
USER lunar
CMD ["node", "src/server.js"]
