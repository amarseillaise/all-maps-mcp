# The HTTP server (REST + MCP over HTTP) in a container. Secrets come at run time from --env-file, never from the image.
FROM oven/bun:1.4.4-slim

WORKDIR /app
COPY package.json bun.lock ./
RUN bun install --frozen-lockfile --production
COPY src ./src

# 0.0.0.0: inside a container 127.0.0.1 is unreachable from outside it; publish the port on the host's loopback instead.
# /data keeps the daily request counters of the Yandex modules across restarts; mount a volume there.
ENV MAPS_MCP_HTTP_HOST=0.0.0.0 \
    MAPS_MCP_HTTP_PORT=8787 \
    MAPS_MCP_STATE_DIR=/data
RUN mkdir /data && chown bun:bun /data
VOLUME /data
USER bun
EXPOSE 8787

CMD ["bun", "--no-env-file", "src/index.ts", "--http"]
