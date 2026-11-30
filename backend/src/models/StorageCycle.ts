import { Schema, Types, model } from "mongoose";

export interface StorageCycleRecord {
  siloId: Types.ObjectId;
  grainProfileId: Types.ObjectId;
  startedAt: Date;
  endedAt?: Date | null;
  status: "active" | "closed";
}

const storageCycleSchema = new Schema<StorageCycleRecord>({
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", required: true },
  grainProfileId: { type: Schema.Types.ObjectId, ref: "GrainProfile", required: true },
  startedAt: { type: Date, required: true },
  endedAt: { type: Date, default: null },
  status: { type: String, enum: ["active", "closed"], default: "active", required: true },
}, { timestamps: true, versionKey: false });

storageCycleSchema.index({ siloId: 1, status: 1 });
storageCycleSchema.index({ siloId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });
export const StorageCycle = model<StorageCycleRecord>("StorageCycle", storageCycleSchema);
