# FinCore Wallet Backend

A multi-currency digital wallet backend built with **Node.js, TypeScript, Express, PostgreSQL, and Prisma ORM**.

FinCore Wallet is designed to support secure wallet management and financial transactions across USD and NGN currencies.

## Project Overview

FinCore Wallet provides the backend foundation for a multi-currency wallet platform, with an emphasis on transaction integrity, authentication, and ledger-based accounting.

## Technology Stack

- **Runtime:** Node.js
- **Language:** TypeScript
- **Framework:** Express.js
- **Database:** PostgreSQL
- **ORM:** Prisma
- **Authentication:** JSON Web Tokens (JWT)
- **Security:** Helmet, CORS, request validation
- **Development:** TSX

## Core Features

- User registration and authentication
- JWT-protected API routes
- USD and NGN wallet creation
- Multi-currency wallet management
- Wallet-to-wallet transfer functionality between different users
- Transaction history with pagination
- Idempotency protection for transfer requests
- Database transactions and wallet locking
- Double-entry ledger architecture
- Ledger reconciliation utilities
- Health-check endpoint

## Architecture

The backend uses a ledger-based accounting structure.

Each completed internal transfer is designed to record:
- A debit against the sender's wallet ledger account.
- A corresponding credit against the receiver's wallet ledger account.
- A transaction record linking the financial entries.

This architecture supports transaction traceability and reconciliation.

## Getting Started

### Prerequisites

- Node.js
- npm
- PostgreSQL
- Git

### 1. Clone the repository

```bash
git clone https://github.com/PEC-TECH01/fincore-wallet-backend.git
cd fincore-wallet-backend
```

### 2. Install dependencies

```bash
npm install
```

### 3. Configure environment variables

Create a `.env` file in the backend root directory.

```env
PORT=5000
DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/fincore_wallet"
SHADOW_DATABASE_URL="postgresql://USER:PASSWORD@localhost:5432/fincore_wallet_shadow"
JWT_SECRET="REPLACE_WITH_A_LONG_RANDOM_SECRET"
CORS_ORIGINS="http://localhost:3000"
```

Replace the database credentials and configuration values with your own.

Never commit your `.env` file or expose production credentials.

### 4. Generate the Prisma client

```bash
npx prisma generate
```

### 5. Apply database migrations

For an existing migration history:

```bash
npx prisma migrate deploy
```

### 6. Start the development server

```bash
npm run dev
```

The API runs on the configured port, defaulting to `5000`.

## API Endpoints

Base URL:

```text
http://localhost:5000
```

| Method | Endpoint | Description |
|---|---|---|
| GET | `/api/health` | API and database health check |
| POST | `/api/auth/register` | Register a user |
| POST | `/api/auth/login` | Authenticate a user |
| GET | `/api/wallet` | Retrieve authenticated user's wallets |
| POST | `/api/transactions` | Create an internal transfer |
| GET | `/api/transactions` | Retrieve transaction history |

Protected endpoints require a valid JWT bearer token.

Example authorization header:

```text
Authorization: Bearer YOUR_JWT_TOKEN
```

Transaction history supports pagination through query parameters, for example:

```text
GET /api/transactions?page=1&limit=20
```

## Development Commands

```bash
npm run dev
npm run build
npm run start
npm run typecheck
```

- `dev` starts the development server.
- `build` compiles TypeScript.
- `start` runs the compiled application.
- `typecheck` checks TypeScript without generating build files.

## Security and Financial Integrity

FinCore Wallet is designed with financial transaction integrity in mind.

Implemented safeguards include authentication, ownership checks, transaction validation, idempotency handling, database transaction boundaries, and ledger entries.

Production deployment requires additional security review, monitoring, operational controls, and appropriate financial service integrations.

## Payment Provider Integration

External deposits and withdrawals require an approved payment or banking provider.

Live payment processing, provider webhooks, KYC/AML controls, safeguarding arrangements, and reconciliation must be configured and verified before real-money operations are enabled.

No simulated funding endpoint is presented as a real deposit service.

## Project Status

**Backend foundation developed; further production integration and verification remain in progress.**

The project still requires successful end-to-end transfer testing, final ledger reconciliation verification, payment provider integration, and deployment hardening before production financial operations.

## Repository

GitHub: https://github.com/PEC-TECH01/fincore-wallet-backend


**FinCore Wallet Backend**  
Built with TypeScript, Express, PostgreSQL, and Prisma.
