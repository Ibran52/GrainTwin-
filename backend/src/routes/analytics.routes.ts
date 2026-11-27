import { Router } from "express";
import { getSummary } from "../controllers/domain.controller.js";

const router = Router();
router.get("/summary", getSummary);
export default router;
