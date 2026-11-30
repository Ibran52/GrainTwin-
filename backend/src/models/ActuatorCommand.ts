import { Schema, Types, model } from "mongoose";

export interface ActuatorCommandRecord {
  commandId: string;
  deviceId: string;
  siloId: Types.ObjectId;
  requestedBy?: Types.ObjectId | null;
  mode: "manual" | "risk";
  actuators: {
    fan?: "on" | "off";
    buzzer: boolean;
    leds: { green: boolean; yellow: boolean; red: boolean };
  };
  riskCategory?: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  status: "queued" | "acknowledged" | "expired" | "failed";
  createdAt: Date;
  expiresAt: Date;
  acknowledgedAt?: Date | null;
  acknowledgement?: Record<string, unknown> | null;
}

const actuatorCommandSchema = new Schema<ActuatorCommandRecord>({
  commandId: { type: String, required: true, unique: true, index: true },
  deviceId: { type: String, required: true, index: true },
  siloId: { type: Schema.Types.ObjectId, ref: "Silo", required: true, index: true },
  requestedBy: { type: Schema.Types.ObjectId, default: null },
  mode: { type: String, enum: ["manual", "risk"], required: true },
  actuators: {
    fan: { type: String, enum: ["on", "off"] },
    buzzer: { type: Boolean, required: true },
    leds: {
      green: { type: Boolean, required: true },
      yellow: { type: Boolean, required: true },
      red: { type: Boolean, required: true },
    },
  },
  riskCategory: {
    type: String,
    enum: ["Safe", "Moderate", "High", "Critical", "Insufficient Data"],
  },
  status: { type: String, enum: ["queued", "acknowledged", "expired", "failed"], default: "queued", required: true },
  expiresAt: { type: Date, required: true, index: true },
  acknowledgedAt: { type: Date, default: null },
  acknowledgement: { type: Schema.Types.Mixed, default: null },
}, { timestamps: true, versionKey: false });

actuatorCommandSchema.pre("validate", function validateCommandMode() {
  if (this.mode === "manual" && !this.actuators?.fan) {
    this.invalidate("actuators.fan", "Manual commands must specify a fan state");
  }
  if (this.mode === "risk" && !this.riskCategory) {
    this.invalidate("riskCategory", "Risk indicator commands require a risk category");
  }
});

actuatorCommandSchema.index({ siloId: 1, createdAt: -1 });
export const ActuatorCommand = model<ActuatorCommandRecord>("ActuatorCommand", actuatorCommandSchema);
