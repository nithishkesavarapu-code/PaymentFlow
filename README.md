# 💳 PaymentFlow - Scalable Payment Gateway Backend

PaymentFlow is an enterprise-grade, high-performance Payment Gateway Backend built with **TypeScript**, **Node.js**, **Express**, **PostgreSQL**, and **Redis**. It features a dynamic multi-acquirer rule-routing engine, distributed idempotency controls, HMAC-signed webhooks, merchant wallet ledgering, real-time analytics, and a built-in interactive **Developer Sandbox Dashboard**.

---

## 🌟 Key Features

- ⚡ **Dynamic Smart Routing Engine**: Evaluates configurable rules (`MIN_AMOUNT`, `UPI_HANDLE`, `CARD_TYPE`) to route transactions dynamically across multiple acquirer gateways (`ACQUIRER_ALPHA`, `ACQUIRER_BETA`, `ACQUIRER_GAMMA`).
- 🛡️ **Distributed Idempotency & Concurrency Locks**: Uses Redis atomic locks (`SET NX EX`) to prevent double-charging and race conditions on duplicate transaction attempts.
- 🔄 **High-Availability Zero-Config Fallback**: Automatically switches to an in-memory database and lock engine if PostgreSQL or Redis are offline, allowing instant local testing without setting up external databases.
- 🔑 **Multi-Tenant Merchant Authentication**: Dual authentication support via JWT tokens and API Key/Secret HTTP headers (`x-api-key`, `x-api-secret`).
- 🔔 **HMAC Webhook Notification Engine**: Dispatches webhook events to merchants with HMAC-SHA256 signature verification headers (`x-signature`).
- 💼 **Merchant Wallet Ledger & Refunds**: Supports merchant wallet top-ups, automated balance updates, and refund processing.
- 📊 **Real-Time Analytics Engine**: Aggregates total transaction volume, success/failure rates, acquirer breakdown, and payment method stats.
- 🖥️ **Developer Sandbox UI**: Includes a web-based dashboard served directly from `http://localhost:5000`.

---

## 🏗️ Architecture & Project Structure

```text
PaymentFlow/
├── src/
│   ├── app.ts                # Express application setup, middlewares & routes
│   ├── index.ts              # Server startup & database initialization
│   ├── config/               # Database (PostgreSQL pool) & Redis configuration
│   │   ├── database.ts       # PostgreSQL connection with In-Memory fallback
│   │   └── redis.ts          # Redis client with In-Memory lock store fallback
│   ├── controllers/          # Request handlers (Auth, Payment, Merchant)
│   ├── services/             # Business logic (Routing Engine, Idempotency, Webhooks)
│   ├── middlewares/          # Auth verification & Idempotency middlewares
│   ├── routes/               # API route definitions
│   ├── db/                   # SQL schemas (`init.sql`) and seed script (`seed.ts`)
│   ├── utils/                # Logger (Winston) and helper utilities
│   └── public/               # Developer Sandbox Dashboard UI
├── tests/                    # Integration & Unit test suite (Jest + Supertest)
├── Dockerfile                # Docker containerization specification
├── docker-compose.yml        # Docker Compose configuration (Node + Postgres + Redis)
├── .env.example              # Environment variables template
├── package.json              # Dependencies and NPM scripts
└── tsconfig.json             # TypeScript configuration
```

---

## 🛠️ Technology Stack

- **Runtime & Language**: Node.js, TypeScript (ES2022)
- **Framework**: Express.js
- **Database**: PostgreSQL (`pg`) with automatic In-Memory fallback
- **Cache & Locks**: Redis (`ioredis`) with automatic In-Memory fallback
- **Security & Auth**: JWT (`jsonwebtoken`), bcrypt (`bcryptjs`), HMAC-SHA256
- **Logging**: Winston
- **Testing**: Jest, Supertest, `ts-jest`
- **Containerization**: Docker, Docker Compose

---

## 🚀 Getting Started

### Prerequisites

- **Node.js** (v18 or higher)
- **npm** (v9 or higher)
- *(Optional)* **Docker & Docker Compose** (for running PostgreSQL and Redis in containers)

---

### Option 1: Quick Start (No External Databases Required)

PaymentFlow has built-in in-memory fallback engines, so you can run the server directly without installing PostgreSQL or Redis:

1. **Clone & Install Dependencies**:
   ```bash
   git clone <repository-url>
   cd PaymentFlow
   npm install
   ```

2. **Copy Environment File**:
   ```bash
   cp .env.example .env
   ```

3. **Start Development Server**:
   ```bash
   npm run dev
   ```

4. **Access the Application**:
   - **Developer Sandbox Dashboard**: [http://localhost:5000](http://localhost:5000)
   - **Health Check Endpoint**: [http://localhost:5000/health](http://localhost:5000/health)

---

### Option 2: Run with Docker Compose (Production Environment)

To run the full stack with dedicated PostgreSQL 16 and Redis 7 containers:

```bash
docker-compose up --build
```

---

## 🔐 Default Demo Merchant Credentials

On server startup, the database is automatically seeded with demo data:

| Credential | Value |
| :--- | :--- |
| **Demo Email** | `demo@paymentflow.dev` |
| **Demo Password** | `Password@123` |
| **API Key** | `pf_pub_demo1234567890paymentflow` |
| **API Secret** | `pf_sec_demo9876543210paymentflow` |

---

## ⚙️ Environment Variables (`.env`)

| Variable | Default Value | Description |
| :--- | :--- | :--- |
| `PORT` | `5000` | Port on which the HTTP server listens |
| `NODE_ENV` | `development` | Environment mode (`development` / `production`) |
| `DB_HOST` | `localhost` | PostgreSQL host |
| `DB_PORT` | `5432` | PostgreSQL port |
| `DB_USER` | `postgres` | PostgreSQL username |
| `DB_PASSWORD` | `postgres` | PostgreSQL password |
| `DB_NAME` | `paymentflow_db` | PostgreSQL database name |
| `REDIS_HOST` | `localhost` | Redis host |
| `REDIS_PORT` | `6379` | Redis port |
| `JWT_SECRET` | `super_secret_jwt_payment_flow_key_2026` | Secret key for JWT auth tokens |
| `IDEMPOTENCY_TTL_SECONDS` | `86400` | Expiry duration for idempotency locks (24h) |

---

## 📡 API Reference

### 🔐 Authentication (`/api/v1/auth`)

| Method | Endpoint | Description | Auth Required |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/auth/register` | Register a new merchant | No |
| `POST` | `/api/v1/auth/login` | Login and retrieve JWT token | No |
| `GET` | `/api/v1/auth/me` | Get current merchant profile | Yes (JWT / API Key) |

### 💳 Payments (`/api/v1/payments`)

*(Requires authentication header: `Authorization: Bearer <token>` OR `x-api-key: <key>` & `x-api-secret: <secret>`)*

| Method | Endpoint | Description | Idempotency |
| :--- | :--- | :--- | :--- |
| `POST` | `/api/v1/payments/charge` | Process a payment transaction | Supported (`x-idempotency-key`) |
| `GET` | `/api/v1/payments/:id` | Fetch details of a transaction | - |
| `POST` | `/api/v1/payments/:id/refund` | Process a refund for a transaction | - |
| `GET` | `/api/v1/payments` | List transactions with filtering | - |

### ⚙️ Merchant Settings & Rules (`/api/v1/merchant`)

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/merchant/wallet` | View merchant wallet balance |
| `POST` | `/api/v1/merchant/wallet/topup` | Top-up merchant wallet balance |
| `GET` | `/api/v1/merchant/routing-rules` | Fetch dynamic routing rules |
| `POST` | `/api/v1/merchant/routing-rules` | Create a new routing rule |
| `DELETE` | `/api/v1/merchant/routing-rules/:id` | Delete a routing rule |
| `POST` | `/api/v1/merchant/webhook-settings` | Update webhook endpoint URL |
| `GET` | `/api/v1/merchant/webhook-logs` | Retrieve dispatched webhook logs |

### 📊 Analytics & System Health

| Method | Endpoint | Description |
| :--- | :--- | :--- |
| `GET` | `/api/v1/analytics` | Fetch merchant volume, success rates, & acquirer breakdown |
| `GET` | `/health` | System health check (Database & Redis connection status) |

---

## 🧪 Testing

Run the automated test suite powered by **Jest** and **Supertest**:

```bash
npm test
```

---

## 📜 License

This project is licensed under the **ISC License**.
