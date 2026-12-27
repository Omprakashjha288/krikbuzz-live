FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/ai-service/ ./services/ai-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/ai-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3007

CMD ["node", "services/ai-service/src/server.js"]

