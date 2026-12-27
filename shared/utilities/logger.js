'use strict';

const winston = require('winston');

function createLogger(serviceName) {
  const level = process.env.LOG_LEVEL || 'info';
  const isProd = process.env.NODE_ENV === 'production';

  return winston.createLogger({
    level,
    defaultMeta: { service: serviceName },
    format: winston.format.combine(
      winston.format.timestamp(),
      winston.format.errors({ stack: true }),
      isProd
        ? winston.format.json()
        : winston.format.combine(
            winston.format.json()
          )
    ),
    transports: [new winston.transports.Console()],
  });
}

module.exports = { createLogger };

