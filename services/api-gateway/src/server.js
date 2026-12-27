'use strict';

const http = require('http');
const { createGatewayApp, logger } = require('./app');

const PORT = Number(process.env.API_GATEWAY_PORT || process.env.PORT) || 8080;
const { app, wsProxy } = createGatewayApp();
const server = http.createServer(app);

// Upgrade WebSocket requests on /ws to live-feed-service
server.on('upgrade', (req, socket, head) => {
  if (req.url && req.url.startsWith('/ws')) {
    wsProxy.upgrade(req, socket, head);
  } else {
    socket.destroy();
  }
});

server.listen(PORT, () => {
  logger.info(`API Gateway listening on port ${PORT}`);
});

function shutdown() {
  logger.info('Shutting down API Gateway...');
  server.close(() => process.exit(0));
}

process.on('SIGTERM', shutdown);
process.on('SIGINT', shutdown);

