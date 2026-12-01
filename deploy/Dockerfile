# Spectral server image (authored by Claude, V5). NOT built in the authoring sandbox (no Docker daemon);
# CI job "docker" is the first real build. See docs/DEPLOYMENT.md.
# Contents: Node 22 + native ngspice (Debian) + the recognition/simulation server + the built single-file UI.

# ---- build the UI ----
# Release base: Debian 13 (trixie), whose ngspice 44.2 passes the frozen kit validator 42/42 (required in CI).
# Debian 12's ngspice 39 exits 1 on the kit's .control-only netlists: bench/results/docker-image-reference-2026-11-27.md
ARG BASE=node:22-trixie-slim
FROM ${BASE} AS ui
WORKDIR /src
RUN npm init -y >/dev/null && npm install --no-audit --no-fund react@19 react-dom@19 && npm install -g bun@1
COPY core ./core
COPY recognition/src ./recognition/src
COPY prototype ./prototype
# No private claude.ai preview link in a hosted build (same as the judge bundle).
RUN cd prototype && SPECTRAL_STANDALONE_URL= bun build.mjs

# ---- runtime ----
FROM ${BASE}
RUN apt-get update && apt-get install -y --no-install-recommends ngspice ca-certificates \
 && rm -rf /var/lib/apt/lists/*
WORKDIR /app
# runtime deps only: sharp (image preprocessing) + tsx (runs the TypeScript server).
# Installed BEFORE copying package.json: there tsx is a devDependency, and --omit=dev would drop it.
RUN npm init -y >/dev/null && npm install --no-audit --no-fund sharp@^0.35.4 tsx@^4.19.0 && npm cache clean --force
COPY package.json ./
COPY core ./core
COPY sim ./sim
COPY recognition ./recognition
COPY --from=ui /src/prototype/dist/index.html ./prototype/dist/index.html
# The page embeds three OFL fonts: their license texts and sources travel with the image.
COPY prototype/fonts/*-OFL.txt prototype/fonts/SOURCES.md ./licenses/fonts/
ENV NODE_ENV=production \
    HOST=0.0.0.0 \
    PORT=8787 \
    NGSPICE_BIN=/usr/bin/ngspice \
    SPECTRAL_STATIC_FILE=/app/prototype/dist/index.html
# The server refuses to start if a vision key is set on 0.0.0.0 without SPECTRAL_ACCESS_PASSCODE.
USER node
EXPOSE 8787
HEALTHCHECK --interval=30s --timeout=5s --retries=3 \
  CMD node -e "fetch('http://127.0.0.1:'+process.env.PORT+'/api/health').then(r=>process.exit(r.ok?0:1)).catch(()=>process.exit(1))"
CMD ["/app/node_modules/.bin/tsx", "recognition/server/server.ts"]
