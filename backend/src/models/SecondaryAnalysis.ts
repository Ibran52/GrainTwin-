import { Schema, Types, model } from "mongoose";

export interface SecondaryAnalysisRecord {
  cycleId: Types.ObjectId;
  deviceId: string;
  deterministicRiskResult: Record<string, unknown>;
  experimentalInterpretation?: Record<string, unknown> | null;
  reviewStatus: "pending" | "reviewed" | "dismissed";
  processingStatus: "completed" | "timeout" | "failed" | "skipped";
  timestamp: Date;
}

const secondaryAnalysisSchema = new Schema<SecondaryAnalysisRecord>({
  cycleId: { type: Schema.Types.ObjectId, ref: "StorageCycle", required: true, index: true },
  deviceId: { type: String, required: true, index: true },
  deterministicRiskResult: { type: Schema.Types.Mixed, required: true },
  experimentalInterpretation: { type: Schema.Types.Mixed, default: null },
  reviewStatus: { type: String, enum: ["pending", "reviewed", "dismissed"], default: "pending", required: true },
  processingStatus: { type: String, enum: ["completed", "timeout", "failed", "skipped"], required: true },
  timestamp: { type: Date, required: true, index: true },
}, { timestamps: true, versionKey: false });

secondaryAnalysisSchema.index({ cycleId: 1, timestamp: -1 });
export const SecondaryAnalysis = model<SecondaryAnalysisRecord>("SecondaryAnalysis", secondaryAnalysisSchema);
