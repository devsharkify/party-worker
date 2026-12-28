# API image. Build from the repository root:
#   docker build -f deploy/Dockerfile -t partyworker-api .
FROM node:22-bookworm-slim

# ffmpeg: worker name strip on videos. openssl: Prisma.
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg openssl ca-certificates \
 && npm install -g pnpm@9.15.9

WORKDIR /app
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml tsconfig.base.json turbo.json ./
COPY packages/shared/package.json packages/shared/
COPY apps/api/package.json apps/api/
RUN pnpm install --frozen-lockfile --filter "@pw/api..."

COPY packages/shared packages/shared
COPY apps/api apps/api
RUN pnpm --filter @pw/shared build \
 && pnpm --filter @pw/api exec prisma generate \
 && pnpm --filter @pw/api build \
 && mkdir -p apps/api/.storage && chown -R node:node apps/api/.storage

ENV NODE_ENV=production
WORKDIR /app/apps/api
USER node
EXPOSE 4000
CMD ["node", "dist/src/main.js"]
