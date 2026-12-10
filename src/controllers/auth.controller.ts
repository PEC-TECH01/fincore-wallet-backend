
import { Request, Response } from "express";
import { randomUUID } from "crypto";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import prisma from "../config/database";

const BCRYPT_ROUNDS = 12;
const MIN_PASSWORD_LENGTH = 8;
const MAX_PASSWORD_BYTES = 72;

const isValidEmail = (email: string): boolean => {
  return (
    email.length <= 254 &&
    /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)
  );
};

const isPrismaUniqueError = (error: unknown): boolean => {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    error.code === "P2002"
  );
};

const getJwtSecret = (): string => {
  const secret = process.env.JWT_SECRET;

  if (!secret || Buffer.byteLength(secret, "utf8") < 32) {
    throw new Error("JWT_SECRET is missing or too short");
  }

  return secret;
};

export const register = async (req: Request, res: Response) => {
  try {
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid request body",
      });
    }

    const { firstName, lastName, email, password } = req.body;

    if (
      typeof firstName !== "string" ||
      typeof lastName !== "string" ||
      typeof email !== "string" ||
      typeof password !== "string"
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required and must be valid",
      });
    }

    const cleanFirstName = firstName.trim();
    const cleanLastName = lastName.trim();
    const normalizedEmail = email.trim().toLowerCase();

    if (
      !cleanFirstName ||
      !cleanLastName ||
      !normalizedEmail
    ) {
      return res.status(400).json({
        success: false,
        message: "All fields are required",
      });
    }

    if (cleanFirstName.length > 80 || cleanLastName.length > 80) {
      return res.status(400).json({
        success: false,
        message: "Names must not exceed 80 characters",
      });
    }

    if (!isValidEmail(normalizedEmail)) {
      return res.status(400).json({
        success: false,
        message: "Please provide a valid email address",
      });
    }

    if (password.length < MIN_PASSWORD_LENGTH) {
      return res.status(400).json({
        success: false,
        message: "Password must be at least 8 characters",
      });
    }

    if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(400).json({
        success: false,
        message: "Password must not exceed 72 UTF-8 bytes",
      });
    }

    const existingUser = await prisma.user.findUnique({
      where: { email: normalizedEmail },
      select: { id: true },
    });

    if (existingUser) {
      return res.status(409).json({
        success: false,
        message: "Email is already registered",
      });
    }

    const hashedPassword = await bcrypt.hash(
      password,
      BCRYPT_ROUNDS
    );

    const usdWalletId = randomUUID();
    const ngnWalletId = randomUUID();

    const user = await prisma.user.create({
      data: {
        firstName: cleanFirstName,
        lastName: cleanLastName,
        email: normalizedEmail,
        password: hashedPassword,

        wallets: {
          create: [
            {
              id: usdWalletId,
              currency: "USD",
              ledgerAccount: {
                create: {
                  accountCode: `WALLET-${usdWalletId}`,
                  accountType: "CUSTOMER_WALLET",
                  accountClass: "LIABILITY",
                  currency: "USD",
                },
              },
            },
            {
              id: ngnWalletId,
              currency: "NGN",
              ledgerAccount: {
                create: {
                  accountCode: `WALLET-${ngnWalletId}`,
                  accountType: "CUSTOMER_WALLET",
                  accountClass: "LIABILITY",
                  currency: "NGN",
                },
              },
            },
          ],
        },
      },

      select: {
        id: true,
        firstName: true,
        lastName: true,
        email: true,
        createdAt: true,
        wallets: {
          select: {
            id: true,
            balance: true,
            currency: true,
          },
        },
      },
    });

    return res.status(201).json({
      success: true,
      message: "Account created successfully",
      data: user,
    });
  } catch (error) {
    if (isPrismaUniqueError(error)) {
      return res.status(409).json({
        success: false,
        message: "Email is already registered",
      });
    }

    console.error("Registration error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to create account",
    });
  }
};

export const login = async (req: Request, res: Response) => {
  try {
    if (
      !req.body ||
      typeof req.body !== "object" ||
      Array.isArray(req.body)
    ) {
      return res.status(400).json({
        success: false,
        message: "Invalid request body",
      });
    }

    const { email, password } = req.body;

    if (
      typeof email !== "string" ||
      typeof password !== "string" ||
      !email.trim() ||
      !password
    ) {
      return res.status(400).json({
        success: false,
        message: "Email and password are required",
      });
    }

    const normalizedEmail = email.trim().toLowerCase();

    if (!isValidEmail(normalizedEmail)) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    if (Buffer.byteLength(password, "utf8") > MAX_PASSWORD_BYTES) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const user = await prisma.user.findUnique({
      where: { email: normalizedEmail },
    });

    if (!user) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const passwordMatches = await bcrypt.compare(
      password,
      user.password
    );

    if (!passwordMatches) {
      return res.status(401).json({
        success: false,
        message: "Invalid email or password",
      });
    }

    const secret = getJwtSecret();

    const token = jwt.sign(
      { userId: user.id },
      secret,
      {
        algorithm: "HS256",
        expiresIn: "1h",
      }
    );

    return res.status(200).json({
      success: true,
      message: "Login successful",
      data: {
        token,
        user: {
          id: user.id,
          firstName: user.firstName,
          lastName: user.lastName,
          email: user.email,
        },
      },
    });
  } catch (error) {
    console.error("Login error:", error);

    return res.status(500).json({
      success: false,
      message: "Unable to log in",
    });
  }
};
