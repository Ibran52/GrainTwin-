import { Router } from "express";
import { create, get } from "../controllers/actuator.controller.js";
import { validateBody } from "../middleware/validate.js";
import { actuatorCommandSchema } from "../validators/actuator.js";

const router = Router();
router.post("/", validateBody(actuatorCommandSchema), create);
router.get("/:commandId", get);

export default router;
