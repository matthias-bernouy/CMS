# Ulvia Edge image. Build context: workspace root.

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS build

WORKDIR /app
COPY package.json bun.lock tsconfig.base.json tsconfig.json build.ts ./
COPY infra/bootstrap.ts infra/execution-support.ts ./infra/
COPY infra/runtime-identity.ts ./infra/
COPY infra/images/provider/Dockerfile ./infra/images/provider/Dockerfile
COPY packages/ ./packages/

RUN bun install --frozen-lockfile
RUN bun run infra/bootstrap.ts
RUN bunx tsc --build packages/runtimes/cms-edge-server

FROM build AS runtime-source
RUN rm -rf /app/node_modules /app/packages/*/node_modules /app/packages/*/*/node_modules \
    /app/packages/runtimes/ulvia-cli/dist/bootstrap \
    /app/packages/runtimes/ulvia-provider-server/dist/bootstrap

FROM oven/bun:1.4.5-alpine@sha256:da816670775f4c2b4e990b6b1847cf5540dcdc721a42033dd331ce7a88ba6a3b AS runtime

ARG IMAGE_VERSION=dev
ARG VCS_REF=unknown

LABEL org.opencontainers.image.title="Ulvia Edge" \
      org.opencontainers.image.description="Stateless Ulvia CMS Edge runtime" \
      org.opencontainers.image.version="${IMAGE_VERSION}" \
      org.opencontainers.image.revision="${VCS_REF}" \
      io.ulvia.component="edge" \
      io.ulvia.hosting-api="1" \
      io.ulvia.stack-api="1"

WORKDIR /app
COPY --chown=bun:bun --from=runtime-source /app/package.json /app/bun.lock /app/tsconfig.base.json /app/tsconfig.json ./
COPY --chown=bun:bun --from=runtime-source /app/packages/ ./packages/

RUN chown bun:bun /app
USER bun
RUN bun install --frozen-lockfile --production --filter=@bernouy/cms-edge-server

ENV NODE_ENV=production \
    MODE=PROD \
    CMS_HOST=0.0.0.0 \
    CMS_PORT=3000

EXPOSE 3000

HEALTHCHECK --interval=30s --timeout=10s --start-period=60s --retries=5 \
    CMD ["bun", "-e", "const port=process.env.CMS_PORT||'3000'; const r=await fetch(`http://127.0.0.1:${port}/readyz`,{signal:AbortSignal.timeout(9000)}); if(r.status!==204) process.exit(1); await r.body?.cancel()"]

CMD ["bun", "run", "packages/runtimes/cms-edge-server/src/index.ts"]
