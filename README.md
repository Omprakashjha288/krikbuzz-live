# Krikbuzz Live — Real-Time Cricket Platform with AI & Microservices

**Krikbuzz Live** is a production-oriented, event-driven full-stack cricket platform powered by **10 independent Node.js microservices**, **React + Vite + Tailwind CSS**, **MongoDB**, **Redis**, **RabbitMQ**, **Native WebSockets (`ws`)**, **Google Gemini AI**, and **Prometheus + Grafana** observability.

---

## Architecture Overview

```mermaid
flowchart LR
    Web["React Frontend (Vercel / Nginx)"] -->|HTTP /api/* & WS /ws| GW["API Gateway (:8080)"]
    GW --> Auth["Auth Service (:3001)"]
    GW --> Match["Match Service (:3002)"]
    GW --> Cricket["Cricket Data Service (:3003)"]
    GW --> Live["Live Feed WS (:3004)"]
    GW --> Pred["Prediction Service (:3005)"]
    GW --> Chat["Chat Service (:3006)"]
    GW --> AI["AI Service (:3007)"]
    GW --> Sim["Simulator Service (:3008)"]
    GW --> Notif["Notification Service (:3009)"]

    Sim -->|Transactional Outbox| RMQ["RabbitMQ (Topic Exchange + DLQ)"]
    Chat -->|POST /api/ai/moderate| AI
    Chat --> RMQ
    Pred --> RMQ
    AI --> RMQ

    RMQ --> Live
    RMQ --> Pred
    RMQ --> AI
    RMQ --> Notif

    Live <-->|Pub/Sub Fan-out| Redis["Redis"]
    Cricket <-->|Cache| Redis
    Chat <-->|5 msg / 10s Rate Limit| Redis

    Auth --> Mongo["MongoDB (Replica Set / Atlas)"]
    Match --> Mongo
    Sim --> Mongo
    Pred --> Mongo
    Chat --> Mongo
    AI --> Mongo
    Notif --> Mongo
```

### Why Microservices?
1. **Isolated real-time hot path:** Score ingestion and WebSocket broadcasting never wait on Gemini AI latency or third-party provider rate limits.
2. **Independent horizontal scaling:** `live-feed-service` scales out across many replicas via Redis Pub/Sub without scaling the simulator or auth database writes.
3. **Fault containment:** Provider outages or AI API failures degrade gracefully without taking down live demo matches, predictions, or chat.
4. **Defense in depth:** Only `api-gateway` (`:8080`) and `frontend` (`:3000`) are exposed publicly; internal services (`3001`–`3009`) stay on the private Docker bridge network.

---

## Technology Stack

- **Frontend:** React 18, Vite, JavaScript, Tailwind CSS, React Router, Axios, Context API, Native WebSocket client, Recharts, Lucide React
- **Backend:** Node.js, Express.js, Mongoose, Native `ws`, `http-proxy-middleware`
- **Data & Messaging:** MongoDB (Replica Set / Atlas), Redis (Cache + Pub/Sub + Rate Limiting), RabbitMQ (Durable topic exchange, retry queues, dead-letter queue)
- **Security:** JWT (`jsonwebtoken`), bcrypt (`bcryptjs`), RBAC (`fan`/`admin`), Helmet, CORS, Rate Limiting, Input Validation
- **AI:** Google Gemini REST API (Grounded Ask Match, asynchronous ball commentary, chat moderation, match summaries)
- **Observability & Testing:** Winston JSON logging, Prometheus metrics, Grafana dashboard, Jest, Supertest, Vitest, React Testing Library, Playwright, k6

---

## Folder Structure

```text
krikbuzz-live/
├── frontend/                  # React + Vite + Tailwind web app + Nginx Dockerfile
├── services/
│   ├── api-gateway/           # Single entry point (:8080), HTTP + WS proxy, rate limits
│   ├── auth-service/          # Signup, login, JWT, RBAC, admin user management (:3001)
│   ├── match-service/         # Match listings, scorecards, balls, commentary (:3002)
│   ├── cricket-data-service/  # Configurable third-party provider adapter (:3003)
│   ├── live-feed-service/     # Native WebSocket server + 7-step replay (:3004)
│   ├── prediction-service/    # Over-run predictions, locks, scoring, leaderboard (:3005)
│   ├── chat-service/          # Redis rate-limited fan chat + AI moderation (:3006)
│   ├── ai-service/            # Grounded Gemini Ask Match, commentary, moderation (:3007)
│   ├── simulator-service/     # Realistic cricket engine + 3s loop + outbox (:3008)
│   └── notification-service/  # Durable event consumer for user/match alerts (:3009)
├── shared/                    # Shared constants, events, validators, Mongoose models, utils
├── infrastructure/
│   ├── monitoring/            # Prometheus scrape config + Grafana provisioning & dashboard
│   ├── rabbitmq/              # RabbitMQ configuration
│   └── redis/                 # Redis configuration
├── tests/
│   ├── unit/                  # Cricket Engine & math unit tests
│   ├── integration/           # Auth, WS replay, Predictions, Chat & AI integration tests
│   ├── e2e/                   # Playwright browser tests
│   └── load/                  # k6 load test script
├── docker-compose.yml
├── .env.example
├── .gitignore
└── README.md
```

---

## Quick Start (Docker Compose)

1. **Copy environment template**
   ```bash
   cp .env.example .env
   ```
   Set a strong `JWT_SECRET`, `INTERNAL_SERVICE_KEY`, and optionally `CRICKET_API_KEY` and `GEMINI_API_KEY`.

2. **Start the full stack**
   ```bash
   docker compose up --build -d
   ```

3. **Access endpoints**
   - **Frontend:** http://localhost:3000
   - **API Gateway:** http://localhost:8080/health
   - **Service Health Matrix:** http://localhost:8080/api/health/services
   - **RabbitMQ Management:** http://localhost:15672 (`krikbuzz` / `krikbuzz_pass`)
   - **Prometheus:** http://localhost:9090
   - **Grafana:** http://localhost:3030 (`admin` / `admin`)

> **Important Note on External API Keys:** If `CRICKET_API_KEY` or `GEMINI_API_KEY` is omitted, Krikbuzz Live does **not** fake real match scores or hallucinate facts. Real matches show a configuration notice, the demo match runs continuously via the Cricket Simulator (explicitly labeled `SIMULATOR`), and Ask Match AI uses a deterministic backend-grounded answerer that refuses unsupported questions.

---

## WebSocket Reconnection & Replay Protocol

Endpoint: `ws://localhost:8080/ws?matchId=<id>&since=<seq>`

Every simulated ball event carries a strictly increasing integer `sequenceNumber` (unique index on `{ matchId, sequenceNumber }`).

On connect / reconnect:
1. Client is registered in `replaying` state with a bounded live buffer (`MAX_REPLAY_BUFFER_SIZE = 500`).
2. Server captures `highWaterSeq` from persistence.
3. Server queries all persisted balls where `since < sequenceNumber <= highWaterSeq`, sorted ascending.
4. Server emits missed balls in strict sequence order (`replayed: true`).
5. Server drains buffered live events with `sequenceNumber > highWaterSeq`, ordered & deduplicated.
6. Client switches to `live` mode for ongoing delivery.
7. Duplicate sequence numbers are dropped and gaps trigger a `sequence.gap` notification so clients can re-sync.

Slow consumers exceeding 256 KB buffered bytes are cleanly disconnected (code `1013`) to prevent memory exhaustion.

---

## Database Models & Required Indexes

All Mongoose models live in `shared/models/`:
- `User` — unique index on `email`
- `Match` — unique index on `matchId`, compound index `{ status, featured, lastUpdatedAt }`
- `Player` — unique index on `playerId`
- `Ball` — unique index on `{ matchId, sequenceNumber }`
- `ScoreSnapshot` — index on `{ matchId, sequenceNumber: -1 }`
- `Prediction` — unique index on `{ userId, matchId, inningsNumber, overNumber }`
- `Chat` — index on `{ matchId, timestamp: -1 }`
- `Commentary` — unique index on `{ matchId, ballSequence }`
- `InningsStats` — unique index on `{ matchId, inningsNumber }`
- `Notification` — index on `{ userId, createdAt: -1 }`
- `OutboxEvent` — transactional outbox ledger guaranteeing no lost RabbitMQ events
- `ProcessedEvent` — unique index on `{ eventId, consumer }` for idempotent consumers

---

## Prediction Scoring Rules

- Buckets: `0-5`, `6-10`, `11+`
- Exact bucket: **10 points**
- Adjacent bucket: **3 points**
- Wrong bucket: **0 points**
- Predictions lock server-side as soon as the target over begins (`legalBalls > (overNumber - 1) * 6`).

---

## Grounded AI Design

For **Ask Match AI** (`POST /api/ai/ask`):
1. Verified match metadata, `InningsStats`, and recent `Ball` records are loaded from MongoDB.
2. Backend code computes exact aggregates (top scorer, leading wicket-taker, fours/sixes, run rate, required run rate).
3. Only that verified JSON payload is sent to Gemini with a strict instruction forbidding invention.
4. Unsupported or off-topic questions are explicitly refused.
5. AI commentary runs asynchronously over RabbitMQ (`commentary.requested` -> `commentary.generated`) and never blocks live score updates.

---

## Running Tests

```bash
# Install workspace & frontend dependencies
npm install
npm --prefix frontend install

# Backend unit & integration tests (Jest + Supertest + ws)
npm test

# Frontend tests (Vitest + React Testing Library)
npm run test:frontend

# Production frontend build
npm run build:frontend

# E2E tests (requires running stack at http://localhost:3000)
npm run test:e2e

# k6 load test (requires k6 installed)
y
```

---

## Scaling to 100,000 Concurrent Fans

This repository includes the architectural foundation required for high scale, **not** a claim that a single Docker laptop hits 100,000 users:
1. Run multiple stateless `live-feed-service` containers behind an L7 load balancer supporting sticky/long-lived WebSockets (Envoy / NGINX / AWS ALB).
2. Use a clustered **managed Redis** Pub/Sub backbone (or Redis Sharded Pub/Sub) so every WS node receives updates with minimal latency.
3. Tune Linux kernel file descriptor limits (`ulimit -n`), ephemeral port ranges, and Node.js heap/event-loop monitoring per WS pod.
4. Put CDN caching in front of static assets and read-heavy REST endpoints (`GET /api/matches`).
5. Validate actual capacity progressively with `k6` (`tests/load/k6-live-load.js`) before claiming target concurrency.

---

## Deployment Checklist

- **Frontend:** Deploy `frontend/` to Vercel with `VITE_API_BASE_URL` and `VITE_WS_BASE_URL` pointing to the deployed API Gateway (`https://` & `wss://`).
- **Backend Microservices:** Deploy each service container (Railway, Render, Fly.io, AWS ECS/EKS, or GKE) inside a private VPC network; expose only `api-gateway` publicly with WebSocket upgrade support enabled.
- **Databases & Broker:** MongoDB Atlas (replica set), managed Redis (TLS), managed RabbitMQ (CloudAMQP / Amazon MQ).
- **Third-Party Cricket Provider:** Verify licensing, commercial redistribution rights, and rate limits before enabling in production.

---

## Known Limitations

- Real cricket provider polling requires a valid `CRICKET_API_KEY`; without it, only the clearly labeled demo simulator produces live matches.
- Gemini AI requires a valid `GEMINI_API_KEY`; without it, grounded fallback commentary, moderation rules, and backend-computed Ask Match answers are used.
- Local Docker validation and live k6 stress testing to 100,000 concurrent fans must be executed in a Docker-enabled/cloud environment.

