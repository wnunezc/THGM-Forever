FROM node:22-bookworm-slim
WORKDIR /app
COPY package*.json ./
RUN npm ci --omit=dev --no-audit --no-fund
COPY src ./src
COPY catalog.json ./catalog.json
RUN chown -R node:node /app
USER node
CMD ["node","src/index.js"]
