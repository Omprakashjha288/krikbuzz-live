FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/notification-service/ ./services/notification-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/notification-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3009

CMD ["node", "services/notification-service/src/server.js"]

