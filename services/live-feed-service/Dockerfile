FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/live-feed-service/ ./services/live-feed-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/live-feed-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3004

CMD ["node", "services/live-feed-service/src/server.js"]

