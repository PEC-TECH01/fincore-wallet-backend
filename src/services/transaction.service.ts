
import { Prisma } from "@prisma/client";
import prisma from "../config/database";

interface TransferInput {
  senderUserId: string;
  senderWalletId: string;
  receiverWalletId: string;
  amount: string;
  idempotencyKey: string;
  description?: string;
}

interface TransferResult {
  transaction: {
    id: string;
    reference: string;
    amount: Prisma.Decimal;
    currency: string;
    status: string;
  };
  senderBalance: Prisma.Decimal;
  receiverBalance: Prisma.Decimal;
  replayed: boolean;
}

export class TransferError extends Error {
  constructor(
    message: string,
    public readonly statusCode: number
  ) {
    super(message);
    this.name = "TransferError";
  }
}

export async function transferFunds(
  input: TransferInput
): Promise<TransferResult> {
  const {
    senderUserId,
    senderWalletId,
    receiverWalletId,
    amount,
    idempotencyKey,
    description,
  } = input;

  if (
    typeof senderUserId !== "string" ||
    !senderUserId.trim() ||
    typeof senderWalletId !== "string" ||
    !senderWalletId.trim() ||
    typeof receiverWalletId !== "string" ||
    !receiverWalletId.trim()
  ) {
    throw new TransferError("Required wallet information is missing", 400);
  }

  if (senderWalletId === receiverWalletId) {
    throw new TransferError("You cannot transfer to the same wallet", 400);
  }

  if (
    description !== undefined &&
    (
      typeof description !== "string" ||
      description.trim().length > 250
    )
  ) {
    throw new TransferError(
      "Description must be text with a maximum of 250 characters",
      400
    );
  }

  if (typeof idempotencyKey !== "string") {
    throw new TransferError("A valid idempotency key is required", 400);
  }

  const key = idempotencyKey.trim();

  if (key.length < 16 || key.length > 255) {
    throw new TransferError("A valid idempotency key is required", 400);
  }

  // Transfers accept a maximum of two decimal places.
  if (
    typeof amount !== "string" ||
    !/^(0|[1-9]\d{0,14})(\.\d{1,2})?$/.test(amount)
  ) {
    throw new TransferError(
      "Invalid transfer amount. Use a maximum of two decimal places.",
      400
    );
  }

  const transferAmount = new Prisma.Decimal(amount);

  if (!transferAmount.isFinite() || transferAmount.lte(0)) {
    throw new TransferError("Transfer amount must be greater than zero", 400);
  }

  const transferDescription =
    description?.trim() || "Wallet transfer";

  try {
    return await prisma.$transaction(
      async (tx) => {
        const existing = await tx.transaction.findUnique({
          where: { idempotencyKey: key },
        });

        // Safely handle a repeated transfer request.
        if (existing) {
          if (
            existing.type !== "TRANSFER" ||
            existing.senderWalletId !== senderWalletId ||
            existing.receiverWalletId !== receiverWalletId ||
            !existing.amount.equals(transferAmount)
          ) {
            throw new TransferError(
              "Idempotency key has already been used for a different request",
              409
            );
          }

          if (existing.status !== "COMPLETED") {
            throw new TransferError(
              "The earlier transfer is not completed",
              409
            );
          }

          const wallets = await tx.wallet.findMany({
            where: {
              id: { in: [senderWalletId, receiverWalletId] },
            },
            select: {
              id: true,
              userId: true,
              currency: true,
              balance: true,
              ledgerAccount: {
                select: {
                  id: true,
                  accountType: true,
                  accountClass: true,
                  currency: true,
                  active: true,
                },
              },
            },
          });

          const sender = wallets.find(
            (wallet) => wallet.id === senderWalletId
          );

          const receiver = wallets.find(
            (wallet) => wallet.id === receiverWalletId
          );

          if (!sender || !receiver) {
            throw new TransferError("Wallet not found", 404);
          }

          if (
            sender.userId !== senderUserId ||
            receiver.userId === senderUserId ||
            sender.userId === receiver.userId
          ) {
            throw new TransferError(
              "Wallet ownership verification failed",
              403
            );
          }

          if (
            sender.currency !== existing.currency ||
            receiver.currency !== existing.currency
          ) {
            throw new TransferError(
              "Transfer currency verification failed",
              409
            );
          }

          const senderAccount = sender.ledgerAccount;
          const receiverAccount = receiver.ledgerAccount;

          const accountsValid =
            !!senderAccount &&
            !!receiverAccount &&
            senderAccount.active &&
            receiverAccount.active &&
            senderAccount.accountType === "CUSTOMER_WALLET" &&
            receiverAccount.accountType === "CUSTOMER_WALLET" &&
            senderAccount.accountClass === "LIABILITY" &&
            receiverAccount.accountClass === "LIABILITY" &&
            senderAccount.currency === sender.currency &&
            receiverAccount.currency === receiver.currency;

          if (!accountsValid || !senderAccount || !receiverAccount) {
            throw new TransferError(
              "Transfer ledger account integrity check failed",
              409
            );
          }

          const entries = await tx.ledgerEntry.findMany({
            where: { transactionId: existing.id },
          });

          const debit = entries.filter(
            (entry) => entry.direction === "DEBIT"
          );

          const credit = entries.filter(
            (entry) => entry.direction === "CREDIT"
          );

          if (
            entries.length !== 2 ||
            debit.length !== 1 ||
            credit.length !== 1 ||
            debit[0].ledgerAccountId !== senderAccount.id ||
            credit[0].ledgerAccountId !== receiverAccount.id ||
            !debit[0].amount.equals(existing.amount) ||
            !credit[0].amount.equals(existing.amount)
          ) {
            throw new TransferError(
              "Transfer ledger integrity check failed",
              409
            );
          }

          return {
            transaction: {
              id: existing.id,
              reference: existing.reference,
              amount: existing.amount,
              currency: existing.currency,
              status: existing.status,
            },
            senderBalance: sender.balance,
            receiverBalance: receiver.balance,
            replayed: true,
          };
        }

        // Lock wallets in a consistent order to reduce deadlocks.
        const walletIds = [senderWalletId, receiverWalletId].sort();

        await tx.$queryRaw`
          SELECT id
          FROM "Wallet"
          WHERE id IN (${Prisma.join(walletIds)})
          ORDER BY id
          FOR UPDATE
        `;

        const sender = await tx.wallet.findFirst({
          where: {
            id: senderWalletId,
            userId: senderUserId,
          },
          include: { ledgerAccount: true },
        });

        const receiver = await tx.wallet.findUnique({
          where: { id: receiverWalletId },
          include: { ledgerAccount: true },
        });

        if (!sender) {
          throw new TransferError("Sender wallet not found", 404);
        }

        if (!receiver) {
          throw new TransferError("Receiver wallet not found", 404);
        }

        if (sender.userId === receiver.userId) {
          throw new TransferError(
            "Transfers between your own wallets are not supported",
            400
          );
        }

        if (sender.currency !== receiver.currency) {
          throw new TransferError(
            "Transfers must use wallets with the same currency",
            400
          );
        }

        const accounts = [sender.ledgerAccount, receiver.ledgerAccount];

        if (
          accounts.some(
            (account) =>
              !account ||
              !account.active ||
              account.accountType !== "CUSTOMER_WALLET" ||
              account.accountClass !== "LIABILITY"
          )
        ) {
          throw new TransferError(
            "A valid active customer wallet liability account is required",
            409
          );
        }

        const senderAccount = sender.ledgerAccount!;
        const receiverAccount = receiver.ledgerAccount!;

        if (
          senderAccount.currency !== sender.currency ||
          receiverAccount.currency !== receiver.currency
        ) {
          throw new TransferError(
            "Wallet and ledger account currencies do not match",
            409
          );
        }

        if (sender.balance.lt(transferAmount)) {
          throw new TransferError("Insufficient wallet balance", 400);
        }

        const senderBalance = sender.balance.minus(transferAmount);
        const receiverBalance = receiver.balance.plus(transferAmount);

        const transaction = await tx.transaction.create({
          data: {
            type: "TRANSFER",
            status: "COMPLETED",
            amount: transferAmount,
            currency: sender.currency,
            idempotencyKey: key,
            senderWalletId,
            receiverWalletId,
            description: transferDescription,
          },
        });

        await tx.wallet.update({
          where: { id: senderWalletId },
          data: { balance: senderBalance },
        });

        await tx.wallet.update({
          where: { id: receiverWalletId },
          data: { balance: receiverBalance },
        });

        await tx.ledgerEntry.createMany({
          data: [
            {
              transactionId: transaction.id,
              ledgerAccountId: senderAccount.id,
              direction: "DEBIT",
              amount: transferAmount,
            },
            {
              transactionId: transaction.id,
              ledgerAccountId: receiverAccount.id,
              direction: "CREDIT",
              amount: transferAmount,
            },
          ],
        });

        return {
          transaction: {
            id: transaction.id,
            reference: transaction.reference,
            amount: transaction.amount,
            currency: transaction.currency,
            status: transaction.status,
          },
          senderBalance,
          receiverBalance,
          replayed: false,
        };
      },
      {
        isolationLevel: Prisma.TransactionIsolationLevel.Serializable,
        maxWait: 5000,
        timeout: 10000,
      }
    );
  } catch (error) {
    if (error instanceof TransferError) {
      throw error;
    }

    if (
      error instanceof Prisma.PrismaClientKnownRequestError &&
      (error.code === "P2002" || error.code === "P2034")
    ) {
      throw new TransferError(
        "Transfer conflict detected. Retry using the same idempotency key.",
        409
      );
    }

    throw error;
  }
}
