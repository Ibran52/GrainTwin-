import mongoose from "mongoose";
import { AuditLog } from "../models/AuditLog.js";
import { Device } from "../models/Device.js";
import { Silo } from "../models/Silo.js";
import { ApiError } from "../utils/api-error.js";
import { paginationResult, type PaginationQuery } from "../utils/pagination.js";
import type { DeviceInput } from "../validators/device.js";
import { disconnectDevice } from "../realtime/device-gateway.js";

type DevicePatch = Partial<Omit<DeviceInput, "deviceId">> & { active?: boolean | undefined };

async function validateSiloAssignment(siloId: string | null | undefined): Promise<void> {
  if (!siloId) return;
  if (!mongoose.isValidObjectId(siloId)) throw new ApiError(422, "INVALID_SILO", "Assigned silo ID is invalid");
  const silo = await Silo.findById(siloId).select("_id active").lean();
  if (!silo || !silo.active) throw new ApiError(422, "INVALID_SILO", "Assigned silo does not exist or is inactive");
}

export async function listDevices(query: PaginationQuery & { siloId?: string | undefined }) {
  const filter: Record<string, unknown> = {};
  if (query.siloId) filter.siloId = query.siloId;
  const [devices, total] = await Promise.all([
    Device.find(filter).sort({ createdAt: -1 }).skip((query.page - 1) * query.limit).limit(query.limit).lean(),
    Device.countDocuments(filter),
  ]);
  return paginationResult(devices, query.page, query.limit, total);
}

export async function getDevice(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  const device = await Device.findById(id);
  if (!device) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  return device.toObject();
}

export async function createDevice(input: DeviceInput) {
  await validateSiloAssignment(input.siloId);
  const device = await Device.create({
    ...input,
  });
  await AuditLog.create({
    actorId: null,
    action: "device.created",
    targetType: "Device",
    targetId: String(device._id),
    metadata: { deviceId: device.deviceId, siloId: device.siloId ? String(device.siloId) : null },
  });
  return device.toObject();
}

export async function updateDevice(id: string, input: DevicePatch) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  const device = await Device.findById(id);
  if (!device) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  if (input.siloId !== undefined) await validateSiloAssignment(input.siloId);
  const previousSiloId = device.siloId ? String(device.siloId) : null;
  Object.assign(device, input);
  const assignmentChanged = input.siloId !== undefined
    && (input.siloId ?? null) !== previousSiloId;
  if (input.active === false) device.connectionStatus = "offline";
  await device.save();
  if (assignmentChanged || input.active === false) {
    disconnectDevice(device.deviceId, "Device assignment or active status changed");
  }
  return device.toObject();
}

export async function deactivateDevice(id: string) {
  if (!mongoose.isValidObjectId(id)) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  const device = await Device.findById(id);
  if (!device) throw new ApiError(404, "DEVICE_NOT_FOUND", "Device not found");
  device.active = false;
  device.connectionStatus = "offline";
  await device.save();
  disconnectDevice(device.deviceId, "Device deactivated");
  return device.toObject();
}
