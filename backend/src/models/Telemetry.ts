import { Schema, Types, model } from "mongoose";

export interface TelemetryRecord {
  deviceId: string;
  siloId: Types.ObjectId;
  cycleId: Types.ObjectId;
  messageId: string;
  timestamp: Date;
  temperatureC: number;
  humidityPercent: number;
  probeTemperatureC?: number | null;
  mq135Raw: number;
  mq7Raw: number;
  sensorStatus: { sht41: "ok" | "missing" | "fault"; ds18b20: "ok" | "missing" | "fault" };
  firmwareVersion?: string;
  deviceStatus?: string;
  fanState?: "on" | "off";
  fanMode?: "auto" | "manual";
  leds?: { green: boolean; yellow: boolean; red: boolean };
  buzzerState?: boolean;
  externalTemperatureC?: number | null;
  externalHumidityPercent?: number | null;
}

const telemetrySchema = new Schema<TelemetryRecord>({
  deviceId: { type: String, required: true, index: true },
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", required: true, index: true },
  cycleId: { type: Schema.Types.ObjectId, ref: "StorageCycle", required: true, index: true },
  messageId: { type: String, required: true, maxlength: 128 },
  timestamp: { type: Date, required: true },
  temperatureC: { type: Number, required: true },
  humidityPercent: { type: Number, required: true, min: 0, max: 100 },
  probeTemperatureC: { type: Number, default: null },
  mq135Raw: { type: Number, required: true, min: 0, max: 65535 },
  mq7Raw: { type: Number, required: true, min: 0, max: 65535 },
  sensorStatus: {
    sht41: { type: String, enum: ["ok", "missing", "fault"], default: "ok" },
    ds18b20: { type: String, enum: ["ok", "missing", "fault"], default: "ok" },
  },
  firmwareVersion: { type: String, maxlength: 80 },
  deviceStatus: { type: String, maxlength: 80 },
  fanState: { type: String, enum: ["on", "off"] },
  fanMode: { type: String, enum: ["auto", "manual"] },
  leds: {
    green: Boolean,
    yellow: Boolean,
    red: Boolean,
  },
  buzzerState: Boolean,
  externalTemperatureC: { type: Number, default: null },
  externalHumidityPercent: { type: Number, min: 0, max: 100, default: null },
}, { timestamps: true, versionKey: false });

telemetrySchema.index({ deviceId: 1, messageId: 1 }, { unique: true });
telemetrySchema.index({ siloId: 1, timestamp: -1 });
telemetrySchema.index({ cycleId: 1, timestamp: -1 });
export const Telemetry = model<TelemetryRecord>("Telemetry", telemetrySchema);
