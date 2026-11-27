import { Router } from "express";
import { deleteSilo, getSilos, patchSilo, postSilo } from "../controllers/domain.controller.js";
import { validateBody } from "../middleware/validate.js";
import { siloCreateSchema, siloUpdateSchema } from "../validators/domain.js";

const router = Router();
router.get("/", getSilos);
router.post("/", validateBody(siloCreateSchema), postSilo);
router.patch("/:id", validateBody(siloUpdateSchema), patchSilo);
router.delete("/:id", deleteSilo);
export default router;
