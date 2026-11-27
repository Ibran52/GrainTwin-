import { Schema, model } from "mongoose";

export interface GrainProfileRecord {
  name: string;
  temperatureWarningC: number;
  humidityWarningPercent: number;
  grainMoistureWarningPercent?: number | null;
  sourceReferences: string[];
  configurationVersion: string;
  validationStatus: "draft" | "validated";
}

const grainProfileSchema = new Schema<GrainProfileRecord>({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  temperatureWarningC: { type: Number, required: true, min: -50, max: 100 },
  humidityWarningPercent: { type: Number, required: true, min: 0, max: 100 },
  grainMoistureWarningPercent: { type: Number, min: 0, max: 100, default: null },
  sourceReferences: { type: [String], default: [] },
  configurationVersion: { type: String, required: true, trim: true },
  validationStatus: { type: String, enum: ["draft", "validated"], default: "draft", required: true },
}, { timestamps: true, versionKey: false });

export const GrainProfile = model<GrainProfileRecord>("GrainProfile", grainProfileSchema);
