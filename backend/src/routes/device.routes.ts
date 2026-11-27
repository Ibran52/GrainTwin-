import { Router } from "express";
import { create, get, list, remove, update } from "../controllers/device.controller.js";
import { validateBody } from "../middleware/validate.js";
import { deviceInputSchema, deviceUpdateSchema } from "../validators/device.js";

const router = Router();
router.get("/", list);
router.post("/", validateBody(deviceInputSchema), create);
router.get("/:id", get);
router.patch("/:id", validateBody(deviceUpdateSchema), update);
router.delete("/:id", remove);

export default router;
