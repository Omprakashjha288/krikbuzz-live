FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/api-gateway/ ./services/api-gateway/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/api-gateway --omit=dev

ENV NODE_ENV=production
EXPOSE 8080

CMD ["node", "services/api-gateway/src/server.js"]

