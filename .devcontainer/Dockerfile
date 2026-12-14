FROM node:24-bookworm-slim AS node24
FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates python3 \
 && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NODE_PATH=/usr/local/lib/node_modules
RUN npm install -g playwright@1.49.0 \
 && playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*
# Lawcheck needs Node 24; the suite stays on Node 22, so Lawcheck gets a Node 24 of its own and the command lawcheck starts it under that Node
COPY --from=node24 /usr/local/bin/node /opt/node24/bin/node
COPY --from=node24 /usr/local/lib/node_modules/npm /opt/node24/lib/node_modules/npm
RUN /opt/node24/bin/node /opt/node24/lib/node_modules/npm/bin/npm-cli.js install -g --prefix /opt/lawcheck lawcheck@0.1.0 \
 && printf '#!/bin/sh\nexec /opt/node24/bin/node /opt/lawcheck/lib/node_modules/lawcheck/dist/bin.cjs "$@"\n' > /usr/local/bin/lawcheck \
 && chmod 755 /usr/local/bin/lawcheck
ENV MINIONS_DEV_CONTAINER=1
