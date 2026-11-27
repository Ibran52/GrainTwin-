import mongoose from "mongoose";
import { StorageCycle } from "../models/StorageCycle.js";
import { ApiError } from "./api-error.js";

export async function getCycleSiloId(cycleId: string): Promise<string> {
  if (!mongoose.isValidObjectId(cycleId)) {
    throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
  }
  const cycle = await StorageCycle.findById(cycleId).select("siloId").lean();
  if (!cycle) throw new ApiError(404, "CYCLE_NOT_FOUND", "Storage cycle not found");
  return String(cycle.siloId);
}
