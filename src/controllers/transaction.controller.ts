
import { Request, Response } from "express";
import prisma from "../config/database";
import {
  transferFunds,
  TransferError,
} from "../services/transaction.service";

interface AuthRequest extends Request {
  userId?: string;
}

export const createTransfer = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const {
      senderWalletId,
      receiverWalletId,
      amount,
      idempotencyKey,
      description,
    } = req.body ?? {};

    if (
      typeof senderWalletId !== "string" ||
      typeof receiverWalletId !== "string" ||
      typeof amount !== "string" ||
      typeof idempotencyKey !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Please provide valid wallet IDs, amount, and idempotency key",
      });
    }

    if (
      description !== undefined &&
      (
        typeof description !== "string" ||
        description.trim().length > 250
      )
    ) {
      return res.status(400).json({
        success: false,
        message:
          "Description must be text with a maximum of 250 characters",
      });
    }

    const result = await transferFunds({
      senderUserId: userId,
      senderWalletId,
      receiverWalletId,
      amount,
      idempotencyKey,
      description,
    });

    return res.status(200).json({
      success: true,
      message: result.replayed
        ? "Previous transfer request retrieved successfully"
        : "Transfer completed successfully",
      data: result,
    });
  } catch (error) {
    if (error instanceof TransferError) {
      return res.status(error.statusCode).json({
        success: false,
        message: error.message,
      });
    }

    console.error("Transfer controller error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to process transfer at this time",
    });
  }
};

// Retrieve only transactions belonging to the authenticated user.
export const getTransactionHistory = async (
  req: AuthRequest,
  res: Response
) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Authentication required",
      });
    }

    const rawPage = req.query.page ?? "1";
    const rawLimit = req.query.limit ?? "20";

    if (
      typeof rawPage !== "string" ||
      typeof rawLimit !== "string" ||
      !/^\d+$/.test(rawPage) ||
      !/^\d+$/.test(rawLimit)
    ) {
      return res.status(400).json({
        success: false,
        message: "Page and limit must be positive integers",
      });
    }

    const parsedPage = Number(rawPage);
    const parsedLimit = Number(rawLimit);

    if (
      !Number.isSafeInteger(parsedPage) ||
      !Number.isSafeInteger(parsedLimit) ||
      parsedPage < 1 ||
      parsedLimit < 1
    ) {
      return res.status(400).json({
        success: false,
        message: "Page and limit must be positive integers",
      });
    }

    const page = parsedPage;
    const limit = Math.min(parsedLimit, 100);
    const skip = (page - 1) * limit;

    if (!Number.isSafeInteger(skip)) {
      return res.status(400).json({
        success: false,
        message: "Requested page is too large",
      });
    }

    const where = {
      OR: [
        {
          senderWallet: {
            is: { userId },
          },
        },
        {
          receiverWallet: {
            is: { userId },
          },
        },
      ],
    };

    const [transactions, total] = await prisma.$transaction([
      prisma.transaction.findMany({
        where,
        select: {
          id: true,
          reference: true,
          type: true,
          status: true,
          amount: true,
          currency: true,
          description: true,
          createdAt: true,
          updatedAt: true,
          senderWallet: {
            select: {
              id: true,
            },
          },
          receiverWallet: {
            select: {
              id: true,
            },
          },
        },
        orderBy: [
          { createdAt: "desc" },
          { id: "desc" },
        ],
        skip,
        take: limit,
      }),
      prisma.transaction.count({ where }),
    ]);

    return res.status(200).json({
      success: true,
      message: "Transaction history retrieved successfully",
      data: {
        transactions,
        pagination: {
          page,
          limit,
          total,
          totalPages: Math.ceil(total / limit),
        },
      },
    });
  } catch (error) {
    console.error("Transaction history error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve transaction history",
    });
  }
};
