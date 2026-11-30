import { Router } from "express";
import { deleteCycleHandler, getCycles, patchCycle, postCycle } from "../controllers/domain.controller.js";
import { validateBody } from "../middleware/validate.js";
import { cycleCreateSchema, cycleUpdateSchema } from "../validators/domain.js";

const router = Router();
router.get("/", getCycles);
router.post("/", validateBody(cycleCreateSchema), postCycle);
router.patch("/:id", validateBody(cycleUpdateSchema), patchCycle);
router.delete("/:id", deleteCycleHandler);
export default router;
