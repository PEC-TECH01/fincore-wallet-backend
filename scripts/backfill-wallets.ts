
import { randomUUID } from "crypto";
import prisma from "../src/config/database";

async function main() {
  console.log("Starting USD and NGN wallet backfill...");

  const users = await prisma.user.findMany({
    select: {
      id: true,
      email: true,
      wallets: {
        select: {
          id: true,
          currency: true,
          ledgerAccount: {
            select: {
              id: true,
              currency: true,
              accountClass: true,
              accountType: true,
            },
          },
        },
      },
    },
  });

  let walletsCreated = 0;
  let accountsCreated = 0;

  for (const user of users) {
    for (const currency of ["USD", "NGN"] as const) {
      await prisma.$transaction(async (tx) => {
        let wallet = await tx.wallet.findUnique({
          where: {
            userId_currency: {
              userId: user.id,
              currency,
            },
          },
          include: {
            ledgerAccount: true,
          },
        });

        if (!wallet) {
          wallet = await tx.wallet.create({
            data: {
              id: randomUUID(),
              userId: user.id,
              currency,
              balance: 0,
            },
            include: {
              ledgerAccount: true,
            },
          });

          walletsCreated++;
        }

        if (wallet.ledgerAccount) {
          if (
            wallet.ledgerAccount.currency !== currency ||
            wallet.ledgerAccount.accountType !== "CUSTOMER_WALLET" ||
            wallet.ledgerAccount.accountClass !== "LIABILITY"
          ) {
            throw new Error(
              `Inconsistent ledger account for wallet ${wallet.id}`
            );
          }

          return;
        }

        await tx.ledgerAccount.create({
          data: {
            accountCode: `WALLET-${wallet.id}`,
            accountType: "CUSTOMER_WALLET",
            accountClass: "LIABILITY",
            currency,
            walletId: wallet.id,
          },
        });

        accountsCreated++;
      });
    }

    console.log(`Processed customer: ${user.email}`);
  }

  console.log("\nBackfill completed.");
  console.log("Wallets created:", walletsCreated);
  console.log("Ledger accounts created:", accountsCreated);
}

main()
  .catch((error) => {
    console.error("Backfill failed:", error);
    process.exitCode = 1;
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
