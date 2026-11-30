import { Router } from "express";
import { deleteGrainProfileHandler, getGrainProfiles, patchGrainProfile, postGrainProfile } from "../controllers/domain.controller.js";
import { validateBody } from "../middleware/validate.js";
import { grainProfileSchema, grainProfileUpdateSchema } from "../validators/domain.js";

const router = Router();
router.get("/", getGrainProfiles);
router.post("/", validateBody(grainProfileSchema), postGrainProfile);
router.patch("/:id", validateBody(grainProfileUpdateSchema), patchGrainProfile);
router.delete("/:id", deleteGrainProfileHandler);
export default router;
