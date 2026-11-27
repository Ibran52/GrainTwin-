import { Router } from "express";
import { getSecondaryAnalysis } from "../controllers/domain.controller.js";

const router = Router();
router.get("/", getSecondaryAnalysis);

export default router;
