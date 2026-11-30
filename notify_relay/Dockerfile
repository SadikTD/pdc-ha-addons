FROM node:22-bookworm-slim

# Chromium runs Slack/Discord web; Xvfb gives it a screen; x11vnc + noVNC show
# that screen in the sidebar for signing in. Noto fonts cover emoji and Bangla.
RUN apt-get update \
 && apt-get install -y --no-install-recommends chromium xvfb x11vnc novnc fonts-noto-core fonts-noto-color-emoji ca-certificates \
 && rm -rf /var/lib/apt/lists/*

WORKDIR /app
COPY package.json package-lock.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY relay.mjs server.mjs ./
COPY www/ ./www/

ENV NODE_ENV=production
CMD ["node", "server.mjs"]
