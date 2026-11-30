import { Schema, model } from "mongoose";

export interface SiloRecord {
  name: string;
  location?: string;
  capacityKg?: number | null;
  active: boolean;
}

const siloSchema = new Schema<SiloRecord>({
  name: { type: String, required: true, trim: true, maxlength: 120 },
  location: { type: String, trim: true, maxlength: 240 },
  capacityKg: { type: Number, min: 0 },
  active: { type: Boolean, default: true, required: true },
}, { timestamps: true, versionKey: false });

export const Silo = model<SiloRecord>("Silo", siloSchema);
