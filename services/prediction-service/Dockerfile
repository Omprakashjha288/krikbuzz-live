FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/prediction-service/ ./services/prediction-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/prediction-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3005

CMD ["node", "services/prediction-service/src/server.js"]

