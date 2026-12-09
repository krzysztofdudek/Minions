FROM node:22-bookworm-slim
RUN apt-get update \
 && apt-get install -y --no-install-recommends git ca-certificates python3 \
 && rm -rf /var/lib/apt/lists/*
ENV PLAYWRIGHT_BROWSERS_PATH=/ms-playwright NODE_PATH=/usr/local/lib/node_modules
RUN npm install -g playwright@1.49.0 \
 && playwright install --with-deps chromium \
 && rm -rf /var/lib/apt/lists/*
ENV MINIONS_DEV_CONTAINER=1
