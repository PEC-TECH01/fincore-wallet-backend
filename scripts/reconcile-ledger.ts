
import "dotenv/config";

import { Prisma } from "@prisma/client";
import prisma from "../src/config/database";

async function reconcileLedger() {
  const issues: string[] = [];

  try {
    console.log("\nStarting FinCore Wallet ledger audit...\n");

    const transactions = await prisma.transaction.findMany({
      include: {
        ledgerEntries: {
          include: {
            ledgerAccount: true,
          },
        },
      },
      orderBy: { createdAt: "asc" },
    });

    let auditedTransactions = 0;
    let auditedTransfers = 0;

    for (const transaction of transactions) {
      const entries = transaction.ledgerEntries;

      if (transaction.status === "COMPLETED" && entries.length === 0) {
        issues.push(
          `Transaction ${transaction.reference}: Completed without ledger entries`
        );
        continue;
      }

      if (transaction.status !== "COMPLETED" && entries.length > 0) {
        issues.push(
          `Transaction ${transaction.reference}: Non-completed transaction has ledger entries`
        );
      }

      let debitTotal = new Prisma.Decimal(0);
      let creditTotal = new Prisma.Decimal(0);

      for (const entry of entries) {
        if (!entry.amount.isFinite() || entry.amount.lte(0)) {
          issues.push(
            `Transaction ${transaction.reference}: Invalid ledger entry amount`
          );
        }

        if (entry.ledgerAccount.currency !== transaction.currency) {
          issues.push(
            `Transaction ${transaction.reference}: Ledger currency mismatch`
          );
        }

        if (entry.direction === "DEBIT") {
          debitTotal = debitTotal.plus(entry.amount);
        } else {
          creditTotal = creditTotal.plus(entry.amount);
        }
      }

      if (transaction.status === "COMPLETED") {
        auditedTransactions++;

        if (!debitTotal.equals(creditTotal)) {
          issues.push(
            `Transaction ${transaction.reference}: Debits ${debitTotal} do not equal credits ${creditTotal}`
          );
        }
      }

      if (
        transaction.status === "COMPLETED" &&
        transaction.type === "TRANSFER"
      ) {
        auditedTransfers++;

        const debitEntries = entries.filter(
          (entry) => entry.direction === "DEBIT"
        );

        const creditEntries = entries.filter(
          (entry) => entry.direction === "CREDIT"
        );

        if (entries.length !== 2 || debitEntries.length !== 1 || creditEntries.length !== 1) {
          issues.push(
            `Transfer ${transaction.reference}: Expected exactly one debit and one credit`
          );
          continue;
        }

        const debit = debitEntries[0];
        const credit = creditEntries[0];

        if (
          debit.ledgerAccount.walletId !== transaction.senderWalletId ||
          credit.ledgerAccount.walletId !== transaction.receiverWalletId
        ) {
          issues.push(
            `Transfer ${transaction.reference}: Incorrect sender or receiver ledger account`
          );
        }

        if (
          !debit.amount.equals(transaction.amount) ||
          !credit.amount.equals(transaction.amount)
        ) {
          issues.push(
            `Transfer ${transaction.reference}: Ledger amounts do not match transaction amount`
          );
        }

        for (const entry of [debit, credit]) {
          if (
            entry.ledgerAccount.accountType !== "CUSTOMER_WALLET" ||
            entry.ledgerAccount.accountClass !== "LIABILITY" ||
            !entry.ledgerAccount.active
          ) {
            issues.push(
              `Transfer ${transaction.reference}: Invalid customer wallet ledger account`
            );
          }
        }
      }
    }

    console.log("Checking customer wallet balances...\n");

    const accounts = await prisma.ledgerAccount.findMany({
      where: { walletId: { not: null } },
      include: {
        wallet: true,
        ledgerEntries: true,
      },
    });

    let auditedWallets = 0;

    for (const account of accounts) {
      const wallet = account.wallet;

      if (!wallet) {
        issues.push(`Ledger account ${account.accountCode}: Wallet missing`);
        continue;
      }

      auditedWallets++;

      if (
        account.accountType !== "CUSTOMER_WALLET" ||
        account.accountClass !== "LIABILITY" ||
        account.currency !== wallet.currency
      ) {
        issues.push(
          `Wallet ${wallet.id}: Invalid ledger account configuration`
        );
        continue;
      }

      let ledgerBalance = new Prisma.Decimal(0);

      for (const entry of account.ledgerEntries) {
        if (entry.direction === "CREDIT") {
          ledgerBalance = ledgerBalance.plus(entry.amount);
        } else {
          ledgerBalance = ledgerBalance.minus(entry.amount);
        }
      }

      if (!ledgerBalance.equals(wallet.balance)) {
        issues.push(
          `Wallet ${wallet.id}: Wallet balance ${wallet.balance} differs from ledger balance ${ledgerBalance}`
        );
      }
    }

    console.log("========== FINCORE LEDGER AUDIT ==========");
    console.log(`Completed transactions: ${auditedTransactions}`);
    console.log(`Completed transfers: ${auditedTransfers}`);
    console.log(`Wallets audited: ${auditedWallets}`);
    console.log(`Issues found: ${issues.length}`);

    if (issues.length > 0) {
      console.log("\nAUDIT ISSUES:\n");

      issues.forEach((issue, index) => {
        console.log(`${index + 1}. ${issue}`);
      });

      console.log("\nAUDIT FAILED. Review issues before proceeding.");
      process.exitCode = 1;
    } else {
      console.log("\nAUDIT PASSED. No reconciliation issues found.");
    }
  } catch (error) {
    console.error("Ledger audit failed:", error);
    process.exitCode = 1;
  } finally {
    await prisma.$disconnect();
  }
}

reconcileLedger();
