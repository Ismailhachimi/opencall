# One file for the four apps: `docker build --target api|media|voice|web .`
FROM node:26-alpine AS base
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH NEXT_TELEMETRY_DISABLED=1 TURBO_TELEMETRY_DISABLED=1
RUN npm i -g pnpm@11.6.0
WORKDIR /repo

# Dependencies are installed from manifests alone, so changing code does not reinstall them.
FROM base AS deps
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig packages/tsconfig
COPY packages/contracts/package.json packages/contracts/
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/media/package.json apps/media/
COPY apps/voice/package.json apps/voice/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/
RUN --mount=type=cache,id=pnpm-alpine,target=/pnpm/store pnpm install --frozen-lockfile

FROM deps AS packages
COPY packages packages
RUN pnpm --filter "./packages/*" build

# --- API ---
FROM packages AS api-build
COPY apps/api apps/api
RUN pnpm --filter @opencall/api build \
 && pnpm --filter @opencall/api deploy --prod --legacy /out

FROM node:26-alpine AS api
RUN apk add --no-cache ffmpeg
ENV NODE_ENV=production
WORKDIR /app
COPY --from=api-build /out .
COPY --from=packages /repo/packages/db/migrations node_modules/@opencall/db/migrations
USER node
EXPOSE 4000
CMD ["node", "--enable-source-maps", "dist/main.js"]

# --- Media worker: its native WebRTC library needs glibc, so no Alpine ---
FROM node:26-slim AS media-build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm i -g pnpm@11.6.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig packages/tsconfig
COPY packages/contracts packages/contracts
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/voice/package.json apps/voice/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/
COPY apps/media apps/media
RUN --mount=type=cache,id=pnpm-slim,target=/pnpm/store pnpm install --frozen-lockfile --filter @opencall/media...
RUN pnpm --filter @opencall/contracts --filter @opencall/media build \
 && pnpm --filter @opencall/media deploy --prod --legacy /out

FROM node:26-slim AS media
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=media-build /out .
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]

# --- Voice worker: talks with callers. Same library, same reason ---
FROM node:26-slim AS voice-build
ENV PNPM_HOME=/pnpm PATH=/pnpm:$PATH
RUN npm i -g pnpm@11.6.0
WORKDIR /repo
COPY package.json pnpm-lock.yaml pnpm-workspace.yaml ./
COPY packages/tsconfig packages/tsconfig
COPY packages/contracts packages/contracts
COPY packages/db/package.json packages/db/
COPY apps/api/package.json apps/api/
COPY apps/media/package.json apps/media/
COPY apps/web/package.json apps/web/
COPY tests/e2e/package.json tests/e2e/
COPY apps/voice apps/voice
RUN --mount=type=cache,id=pnpm-slim,target=/pnpm/store pnpm install --frozen-lockfile --filter @opencall/voice...
RUN pnpm --filter @opencall/contracts --filter @opencall/voice build \
 && pnpm --filter @opencall/voice deploy --prod --legacy /out \
 && cd /out/node_modules/onnxruntime-node/bin/napi-v6 && rm -rf win32 darwin

FROM node:26-slim AS voice
RUN apt-get update && apt-get install -y --no-install-recommends ca-certificates && rm -rf /var/lib/apt/lists/*
ENV NODE_ENV=production
WORKDIR /app
COPY --from=voice-build /out .
# Tells speech from silence. Silero VAD 6.2, MIT.
ADD --chmod=644 --checksum=sha256:1a153a22f4509e292a94e67d6f9b85e8deb25b4988682b7e174c65279d8788e3 \
  https://raw.githubusercontent.com/snakers4/silero-vad/v6.2/src/silero_vad/data/silero_vad.onnx silero_vad.onnx
USER node
CMD ["node", "--enable-source-maps", "dist/main.js"]

# --- Web ---
FROM packages AS web-build
COPY apps/web apps/web
RUN pnpm --filter @opencall/web build

FROM node:26-alpine AS web
ENV NODE_ENV=production HOSTNAME=0.0.0.0 PORT=3000
WORKDIR /app
COPY --from=web-build /repo/apps/web/.next/standalone .
COPY --from=web-build /repo/apps/web/.next/static apps/web/.next/static
COPY --from=web-build /repo/apps/web/public apps/web/public
USER node
EXPOSE 3000
CMD ["node", "apps/web/server.js"]
