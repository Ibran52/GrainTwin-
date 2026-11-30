import { Schema, Types, model } from "mongoose";

export interface DeviceRecord {
  deviceId: string;
  name: string;
  siloId?: Types.ObjectId | null;
  firmwareVersion?: string;
  connectionStatus: "online" | "offline";
  lastSeenAt?: Date | null;
  active: boolean;
}

const deviceSchema = new Schema<DeviceRecord>({
  deviceId: { type: String, required: true, unique: true, trim: true, index: true },
  name: { type: String, required: true, trim: true, maxlength: 120 },
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", default: null, index: true },
  firmwareVersion: { type: String, trim: true, maxlength: 80 },
  connectionStatus: { type: String, enum: ["online", "offline"], default: "offline", required: true },
  lastSeenAt: { type: Date, default: null },
  active: { type: Boolean, default: true, required: true },
}, { timestamps: true, versionKey: false });

export const Device = model<DeviceRecord>("Device", deviceSchema);
