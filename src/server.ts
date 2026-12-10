
import "dotenv/config";

import express, { Request, Response, NextFunction } from "express";
import cors from "cors";
import helmet from "helmet";
import { createServer } from "http";

import prisma from "./config/database";
import authRoutes from "./routes/auth.routes";
import walletRoutes from "./routes/wallet.routes";
import transactionRoutes from "./routes/transaction.routes";

const app = express();

const PORT = Number(process.env.PORT) || 5000;

if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65535) {
  throw new Error("Invalid PORT configuration");
}

// CORS configuration
const configuredOrigins = process.env.CORS_ORIGINS
  ?.split(",")
  .map((origin) => origin.trim())
  .filter(Boolean);

const allowedOrigins =
  configuredOrigins && configuredOrigins.length > 0
    ? configuredOrigins
    : process.env.NODE_ENV !== "production"
      ? [
          "http://localhost:3000",
          "http://localhost:5173",
          "http://localhost:4173",
        ]
      : [];

if (
  process.env.NODE_ENV === "production" &&
  allowedOrigins.length === 0
) {
  console.warn(
    "CORS_ORIGINS is not configured. Browser requests from other origins will be blocked."
  );
}

app.use(helmet());

app.use(
  cors({
    origin: (origin, callback) => {
      // Allow requests without an Origin header, such as server-to-server
      // requests and local API testing tools.
      if (!origin || allowedOrigins.includes(origin)) {
        return callback(null, true);
      }

      return callback(new Error("Origin not allowed by CORS"));
    },
    methods: ["GET", "POST", "PUT", "PATCH", "DELETE"],
    allowedHeaders: ["Content-Type", "Authorization", "Idempotency-Key"],
    optionsSuccessStatus: 204,
  })
);

app.use(express.json({ limit: "10kb" }));
app.use(
  express.urlencoded({
    extended: false,
    limit: "10kb",
  })
);

// Health check
app.get("/api/health", async (_req: Request, res: Response) => {
  try {
    await prisma.$queryRaw`SELECT 1`;

    return res.status(200).json({
      success: true,
      message: "FinCore Wallet API is running",
      database: "Connected",
    });
  } catch (error) {
    console.error("Health check error:", error);

    return res.status(503).json({
      success: false,
      message: "Database connection failed",
    });
  }
});

// API routes
app.use("/api/auth", authRoutes);
app.use("/api/wallet", walletRoutes);
app.use("/api/transactions", transactionRoutes);

// 404 handler
app.use((_req: Request, res: Response) => {
  return res.status(404).json({
    success: false,
    message: "Route not found",
  });
});

// Centralized error handler
app.use(
  (
    error: Error & { status?: number; type?: string },
    _req: Request,
    res: Response,
    _next: NextFunction
  ) => {
    console.error("API error:", error);

    if (error.message === "Origin not allowed by CORS") {
      return res.status(403).json({
        success: false,
        message: "Origin not allowed",
      });
    }

    if (error.type === "entity.too.large") {
      return res.status(413).json({
        success: false,
        message: "Request payload is too large",
      });
    }

    if (error.type === "entity.parse.failed") {
      return res.status(400).json({
        success: false,
        message: "Invalid JSON request body",
      });
    }

    return res.status(error.status && error.status >= 400 && error.status < 500
      ? error.status
      : 500).json({
      success: false,
      message: "An unexpected server error occurred",
    });
  }
);

// HTTP server
const server = createServer(app);

server.listen(PORT, () => {
  console.log(`FinCore Wallet API running on port ${PORT}`);
});

// Graceful shutdown
let isShuttingDown = false;

const shutdown = (signal: string) => {
  if (isShuttingDown) return;

  isShuttingDown = true;

  console.log(`${signal} received. Shutting down FinCore Wallet API...`);

  server.close(async (error) => {
    if (error) {
      console.error("HTTP server shutdown error:", error);
      process.exitCode = 1;
    }

    try {
      await prisma.$disconnect();
      console.log("Database connection closed successfully.");
    } catch (disconnectError) {
      console.error("Database shutdown error:", disconnectError);
      process.exitCode = 1;
    }
  });
};

process.on("SIGTERM", () => shutdown("SIGTERM"));
process.on("SIGINT", () => shutdown("SIGINT"));
