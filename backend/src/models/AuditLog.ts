import { Schema, Types, model } from "mongoose";

export interface AuditLogRecord {
  actorId?: Types.ObjectId | null;
  action: string;
  targetType: string;
  targetId: string;
  metadata: Record<string, unknown>;
}

const auditLogSchema = new Schema<AuditLogRecord>({
  actorId: { type: Schema.Types.ObjectId, default: null, index: true },
  action: { type: String, required: true, maxlength: 120 },
  targetType: { type: String, required: true, maxlength: 80 },
  targetId: { type: String, required: true, maxlength: 200 },
  metadata: { type: Schema.Types.Mixed, default: {} },
}, { timestamps: true, versionKey: false });

auditLogSchema.index({ targetType: 1, targetId: 1, createdAt: -1 });
export const AuditLog = model<AuditLogRecord>("AuditLog", auditLogSchema);
