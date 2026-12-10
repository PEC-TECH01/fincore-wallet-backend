
-- FinCore Wallet: safe multi-currency and ledger migration

-- 1. Create required enums
CREATE TYPE "Currency" AS ENUM ('USD', 'NGN');

CREATE TYPE "LedgerAccountClass" AS ENUM (
    'ASSET',
    'LIABILITY',
    'EQUITY',
    'REVENUE',
    'EXPENSE'
);

CREATE TYPE "LedgerAccountType" AS ENUM (
    'CUSTOMER_WALLET',
    'SAFEGUARDING',
    'PROVIDER_CLEARING',
    'FEE_REVENUE',
    'FX_CLEARING'
);

-- 2. Convert existing currency columns without dropping values
ALTER TABLE "Wallet"
ALTER COLUMN "currency" DROP DEFAULT;

ALTER TABLE "Wallet"
ALTER COLUMN "currency" TYPE "Currency"
USING ("currency"::"Currency");

ALTER TABLE "Wallet"
ALTER COLUMN "currency" SET DEFAULT 'USD';

ALTER TABLE "Transaction"
ALTER COLUMN "currency" DROP DEFAULT;

ALTER TABLE "Transaction"
ALTER COLUMN "currency" TYPE "Currency"
USING ("currency"::"Currency");

ALTER TABLE "Transaction"
ALTER COLUMN "currency" SET DEFAULT 'USD';

-- 3. Add provider tracking fields
ALTER TABLE "Transaction"
ADD COLUMN "providerName" TEXT,
ADD COLUMN "providerReference" TEXT;

-- 4. Create LedgerAccount table
CREATE TABLE "LedgerAccount" (
    "id" TEXT NOT NULL,
    "accountCode" TEXT NOT NULL,
    "accountType" "LedgerAccountType" NOT NULL,
    "accountClass" "LedgerAccountClass" NOT NULL,
    "currency" "Currency" NOT NULL,
    "walletId" TEXT,
    "active" BOOLEAN NOT NULL DEFAULT true,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "LedgerAccount_pkey" PRIMARY KEY ("id")
);

-- 5. Add the new ledger relationship temporarily as nullable
ALTER TABLE "LedgerEntry"
ADD COLUMN "ledgerAccountId" TEXT;

-- 6. Create one customer ledger account for each existing wallet
-- Reusing the wallet ID keeps the mapping deterministic.
INSERT INTO "LedgerAccount" (
    "id",
    "accountCode",
    "accountType",
    "accountClass",
    "currency",
    "walletId",
    "createdAt",
    "updatedAt"
)
SELECT
    w."id",
    'WALLET-' || w."id",
    'CUSTOMER_WALLET'::"LedgerAccountType",
    'LIABILITY'::"LedgerAccountClass",
    w."currency",
    w."id",
    CURRENT_TIMESTAMP,
    CURRENT_TIMESTAMP
FROM "Wallet" w;

-- 7. Transfer existing ledger-entry relationships
UPDATE "LedgerEntry" le
SET "ledgerAccountId" = la."id"
FROM "LedgerAccount" la
WHERE la."walletId" = le."walletId";

-- 8. Require every ledger entry to have an account
ALTER TABLE "LedgerEntry"
ALTER COLUMN "ledgerAccountId" SET NOT NULL;

-- 9. Remove old ledger relationship only after transferring it
ALTER TABLE "LedgerEntry"
DROP CONSTRAINT "LedgerEntry_walletId_fkey";

DROP INDEX "LedgerEntry_transactionId_walletId_direction_key";

DROP INDEX "LedgerEntry_walletId_createdAt_idx";

ALTER TABLE "LedgerEntry"
DROP COLUMN "walletId";

-- 10. Replace wallet uniqueness with user + currency uniqueness

DROP INDEX "Wallet_userId_key";

-- 11. Create ProviderWebhookEvent table
CREATE TABLE "ProviderWebhookEvent" (
    "id" TEXT NOT NULL,
    "provider" TEXT NOT NULL,
    "eventId" TEXT NOT NULL,
    "eventType" TEXT NOT NULL,
    "payload" JSONB NOT NULL,
    "processed" BOOLEAN NOT NULL DEFAULT false,
    "processedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ProviderWebhookEvent_pkey" PRIMARY KEY ("id")
);

-- 12. Create indexes
CREATE UNIQUE INDEX "LedgerAccount_accountCode_key"
ON "LedgerAccount"("accountCode");

CREATE UNIQUE INDEX "LedgerAccount_walletId_key"
ON "LedgerAccount"("walletId");

CREATE INDEX "ProviderWebhookEvent_processed_createdAt_idx"
ON "ProviderWebhookEvent"("processed", "createdAt");

CREATE UNIQUE INDEX "ProviderWebhookEvent_provider_eventId_key"
ON "ProviderWebhookEvent"("provider", "eventId");

CREATE INDEX "LedgerEntry_ledgerAccountId_createdAt_idx"
ON "LedgerEntry"("ledgerAccountId", "createdAt");

CREATE UNIQUE INDEX "LedgerEntry_transactionId_ledgerAccountId_direction_key"
ON "LedgerEntry"("transactionId", "ledgerAccountId", "direction");

CREATE INDEX "Transaction_providerName_providerReference_idx"
ON "Transaction"("providerName", "providerReference");

CREATE INDEX "Wallet_userId_idx"
ON "Wallet"("userId");

CREATE UNIQUE INDEX "Wallet_userId_currency_key"
ON "Wallet"("userId", "currency");

-- 13. Create new foreign keys
ALTER TABLE "LedgerAccount"
ADD CONSTRAINT "LedgerAccount_walletId_fkey"
FOREIGN KEY ("walletId") REFERENCES "Wallet"("id")
ON DELETE SET NULL ON UPDATE CASCADE;

ALTER TABLE "LedgerEntry"
ADD CONSTRAINT "LedgerEntry_ledgerAccountId_fkey"
FOREIGN KEY ("ledgerAccountId") REFERENCES "LedgerAccount"("id")
ON DELETE RESTRICT ON UPDATE CASCADE;
