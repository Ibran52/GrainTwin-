import { Schema, Types, model } from "mongoose";

export interface AlertRecord {
  siloId: Types.ObjectId;
  cycleId: Types.ObjectId;
  category: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  message: string;
  acknowledgedAt?: Date | null;
}

const alertSchema = new Schema<AlertRecord>({
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", required: true, index: true },
  cycleId: { type: Schema.Types.ObjectId, ref: "StorageCycle", required: true, index: true },
  category: { type: String, enum: ["Safe", "Moderate", "High", "Critical", "Insufficient Data"], required: true },
  message: { type: String, required: true, maxlength: 1000 },
  acknowledgedAt: { type: Date, default: null },
}, { timestamps: true, versionKey: false });

alertSchema.index({ siloId: 1, createdAt: -1 });
export const Alert = model<AlertRecord>("Alert", alertSchema);
