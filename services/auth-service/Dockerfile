FROM node:20-alpine

WORKDIR /app

COPY package.json ./
COPY shared/ ./shared/
COPY services/auth-service/ ./services/auth-service/

RUN npm install --workspace=@krikbuzz/shared --workspace=@krikbuzz/auth-service --omit=dev

ENV NODE_ENV=production
EXPOSE 3001

CMD ["node", "services/auth-service/src/server.js"]

