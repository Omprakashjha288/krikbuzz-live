'use strict';

const client = require('prom-client');

function createMetricsRegistry(serviceName) {
  const register = new client.Registry();
  register.setDefaultLabels({ service: serviceName });
  client.collectDefaultMetrics({ register });

  const httpRequestsTotal = new client.Counter({
    name: 'krikbuzz_http_requests_total',
    help: 'Total HTTP requests received',
    labelNames: ['method', 'route', 'status_code'],
    registers: [register],
  });

  const httpRequestDuration = new client.Histogram({
    name: 'krikbuzz_http_request_duration_seconds',
    help: 'HTTP request duration in seconds',
    labelNames: ['method', 'route', 'status_code'],
    buckets: [0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1, 2.5, 5],
    registers: [register],
  });

  const wsConnectionsGauge = new client.Gauge({
    name: 'krikbuzz_ws_connections_active',
    help: 'Active WebSocket connections',
    labelNames: ['match_id'],
    registers: [register],
  });

  const mongoQueryDuration = new client.Histogram({
    name: 'krikbuzz_mongo_query_duration_seconds',
    help: 'MongoDB query duration in seconds',
    labelNames: ['operation', 'collection'],
    buckets: [0.002, 0.005, 0.01, 0.025, 0.05, 0.1, 0.25, 0.5, 1],
    registers: [register],
  });

  const simulatorDeliveryLatency = new client.Histogram({
    name: 'krikbuzz_simulator_delivery_latency_seconds',
    help: 'Latency to generate and persist a simulated delivery',
    buckets: [0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 3, 5],
    registers: [register],
  });

  const providerFailuresTotal = new client.Counter({
    name: 'krikbuzz_cricket_provider_failures_total',
    help: 'Total third-party cricket provider request failures',
    labelNames: ['provider', 'operation'],
    registers: [register],
  });

  const aiFailuresTotal = new client.Counter({
    name: 'krikbuzz_ai_request_failures_total',
    help: 'Total AI service request failures',
    labelNames: ['task'],
    registers: [register],
  });

  const rabbitmqQueueDepth = new client.Gauge({
    name: 'krikbuzz_rabbitmq_queue_depth',
    help: 'Current message depth of RabbitMQ queues',
    labelNames: ['queue'],
    registers: [register],
  });

  function metricsMiddleware(req, res, next) {
    const start = process.hrtime.bigint();
    res.on('finish', () => {
      const durationSec = Number(process.hrtime.bigint() - start) / 1e9;
      const route = req.route ? req.route.path : req.path || 'unknown';
      const labels = {
        method: req.method,
        route,
        status_code: String(res.statusCode),
      };
      httpRequestsTotal.inc(labels);
      httpRequestDuration.observe(labels, durationSec);
    });
    next();
  }

  async function metricsEndpoint(_req, res) {
    res.set('Content-Type', register.contentType);
    res.end(await register.metrics());
  }

  return {
    register,
    metricsMiddleware,
    metricsEndpoint,
    httpRequestsTotal,
    httpRequestDuration,
    wsConnectionsGauge,
    mongoQueryDuration,
    simulatorDeliveryLatency,
    providerFailuresTotal,
    aiFailuresTotal,
    rabbitmqQueueDepth,
  };
}

module.exports = { createMetricsRegistry };

