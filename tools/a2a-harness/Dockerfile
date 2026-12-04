ARG BASE_IMAGE=node:24.13.1-bookworm-slim
FROM ${BASE_IMAGE}
WORKDIR /opt/devmesh-harness
COPY package.json package-lock.json ./
RUN npm ci --omit=dev && npx playwright install --with-deps chromium
COPY instrument.cjs node-reporter.cjs check.mjs ./
ENV PLAYWRIGHT_BROWSERS_PATH=/root/.cache/ms-playwright
RUN chmod -R a+rX /root && mkdir -p /workspace
WORKDIR /workspace
