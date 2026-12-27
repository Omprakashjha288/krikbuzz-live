FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/chat-service/ ./services/chat-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/chat-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3006

CMD ["node", "services/chat-service/src/server.js"]

