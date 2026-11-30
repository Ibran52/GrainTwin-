import { Router } from "express";
import { list, trends } from "../controllers/forecast.controller.js";

const router = Router();
router.get("/", list);
router.get("/trends", trends);
export default router;
