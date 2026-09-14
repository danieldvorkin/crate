# syntax=docker/dockerfile:1.7
#
# Crate — one image with everything the engine needs:
#   Node 22 (server + built client) · Python 3.11 + spotdl · ffmpeg · Deno
#
# Runtime state and the library live under /data (mount a volume there).

# ---------------------------------------------------------------- client build
FROM node:22-bookworm-slim AS client
WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --ignore-scripts
COPY client client
RUN npm run build -w client

# ---------------------------------------------------------------- runtime
FROM node:22-bookworm-slim

ENV DEBIAN_FRONTEND=noninteractive
RUN apt-get update \
 && apt-get install -y --no-install-recommends ffmpeg python3 python3-venv ca-certificates curl \
 && rm -rf /var/lib/apt/lists/*

# Deno: yt-dlp needs a JS runtime for YouTube's signature challenge
COPY --from=denoland/deno:bin-2.2.11 /deno /usr/local/bin/deno

# spotdl in its own venv, pinned to what Crate was built against
RUN python3 -m venv /opt/spotdl \
 && /opt/spotdl/bin/pip install --no-cache-dir --upgrade pip \
 && /opt/spotdl/bin/pip install --no-cache-dir "spotdl==4.5.2" "yt-dlp>=2026.8.19"

WORKDIR /app
COPY package.json package-lock.json ./
COPY client/package.json client/
COPY server/package.json server/
RUN npm ci --omit=dev --ignore-scripts -w server
COPY server server
COPY --from=client /app/client/dist client/dist

ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=3333 \
    SPOTDL_PYTHON=/opt/spotdl/bin/python \
    CRATE_DATA_DIR=/data/state \
    CRATE_LIBRARY_DIR=/data/library \
    PYTHONUNBUFFERED=1

RUN mkdir -p /data/state /data/library
VOLUME ["/data"]
EXPOSE 3333

HEALTHCHECK --interval=30s --timeout=5s --start-period=20s \
  CMD curl -fsS http://localhost:3333/api/health || exit 1

CMD ["node", "server/src/index.js"]
