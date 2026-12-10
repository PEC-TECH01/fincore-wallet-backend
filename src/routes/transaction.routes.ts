
import { Router } from "express";
import {
  createTransfer,
  getTransactionHistory,
} from "../controllers/transaction.controller";
import { authenticate } from "../middleware/auth.middleware";

const router = Router();

router.get("/", authenticate, getTransactionHistory);

router.post("/", authenticate, createTransfer);

export default router;
