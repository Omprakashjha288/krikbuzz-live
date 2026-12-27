FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/cricket-data-service/ ./services/cricket-data-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/cricket-data-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3003

CMD ["node", "services/cricket-data-service/src/server.js"]

