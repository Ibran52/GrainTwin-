import { Schema, Types, model } from "mongoose";

export type ForecastMetric = "temperatureC" | "humidityPercent";
export type ForecastStatus = "pending" | "completed" | "disabled" | "insufficient_history" | "failed";

export interface ForecastRecord {
  siloId: Types.ObjectId;
  cycleId: Types.ObjectId;
  metric: ForecastMetric;
  model: string;
  frequency: "H";
  horizon: number;
  sourceTimestamp: Date;
  status: ForecastStatus;
  values: Array<{ timestamp: Date; value: number }>;
  experimental: true;
  riskAssessment?: {
    thresholdCrossed: boolean;
    threshold?: number;
    message: string;
  } | null;
  errorCode?: string | null;
  createdAt?: Date;
  updatedAt?: Date;
}

const forecastSchema = new Schema<ForecastRecord>({
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", required: true, index: true },
  cycleId: { type: Schema.Types.ObjectId, ref: "StorageCycle", required: true, index: true },
  metric: { type: String, enum: ["temperatureC", "humidityPercent"], required: true },
  model: { type: String, required: true },
  frequency: { type: String, enum: ["H"], required: true },
  horizon: { type: Number, required: true, min: 1 },
  sourceTimestamp: { type: Date, required: true },
  status: {
    type: String,
    enum: ["pending", "completed", "disabled", "insufficient_history", "failed"],
    required: true,
    index: true,
  },
  values: [{
    timestamp: { type: Date, required: true },
    value: { type: Number, required: true },
  }],
  experimental: { type: Boolean, required: true, default: true },
  riskAssessment: {
    type: new Schema({
      thresholdCrossed: { type: Boolean, required: true },
      threshold: Number,
      message: { type: String, required: true, maxlength: 500 },
    }, { _id: false }),
    default: null,
  },
  errorCode: { type: String, default: null, maxlength: 80 },
}, { timestamps: true, versionKey: false });

forecastSchema.index({ cycleId: 1, metric: 1, sourceTimestamp: 1 }, { unique: true });
forecastSchema.index({ siloId: 1, createdAt: -1 });
export const Forecast = model<ForecastRecord>("Forecast", forecastSchema);
