
import { Request, Response } from "express";
import prisma from "../config/database";

interface AuthRequest extends Request {
  userId?: string;
}

export const getWallet = async (req: AuthRequest, res: Response) => {
  try {
    const userId = req.userId;

    if (!userId) {
      return res.status(401).json({
        success: false,
        message: "Unauthorized access",
      });
    }

    const wallets = await prisma.wallet.findMany({
      where: { userId },
      select: {
        id: true,
        balance: true,
        currency: true,
        createdAt: true,
        updatedAt: true,
        ledgerAccount: {
          select: {
            accountCode: true,
            accountType: true,
            accountClass: true,
          },
        },
      },
      orderBy: {
        currency: "asc",
      },
    });

    if (wallets.length === 0) {
      return res.status(404).json({
        success: false,
        message: "No wallets found for this account",
      });
    }

    return res.status(200).json({
      success: true,
      message: "Wallets retrieved successfully",
      data: {
        wallets,
        totalWallets: wallets.length,
      },
    });
  } catch (error) {
    console.error("Wallet retrieval error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to retrieve wallets",
    });
  }
};
