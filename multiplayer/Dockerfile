FROM node:22-bookworm-slim
WORKDIR /game
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY . .
USER node
CMD ["node","--experimental-strip-types","multiplayer/server.ts","--cloud"]
