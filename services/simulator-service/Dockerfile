FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/simulator-service/ ./services/simulator-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/simulator-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3008

CMD ["node", "services/simulator-service/src/server.js"]

