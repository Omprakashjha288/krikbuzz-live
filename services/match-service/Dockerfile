FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/match-service/ ./services/match-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/match-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3002

CMD ["node", "services/match-service/src/server.js"]

