import { randomUUID } from "node:crypto";
import type { Server as SocketIoServer } from "socket.io";
import { env } from "../config/env.js";
import { ActuatorCommand } from "../models/ActuatorCommand.js";
import { AuditLog } from "../models/AuditLog.js";
import { Device } from "../models/Device.js";
import { ApiError } from "../utils/api-error.js";
import { siloRoom } from "../realtime/socket.js";
import { isDeviceConnected, sendActuatorCommand } from "../realtime/device-gateway.js";
import type { actuatorAckSchema, actuatorCommandSchema } from "../validators/actuator.js";
import type { DeterministicRisk } from "./risk.service.js";
import type { z } from "zod";

type ActuatorInput = z.infer<typeof actuatorCommandSchema>;
type ActuatorAcknowledgement = z.infer<typeof actuatorAckSchema>;
type RiskCategory = DeterministicRisk["category"];
type RiskIndicatorState = {
  buzzer: boolean;
  leds: { green: boolean; yellow: boolean; red: boolean };
};

const riskIndicatorQueues = new Map<string, Promise<void>>();

function indicatorsForRisk(category: RiskCategory): RiskIndicatorState {
  if (category === "Safe") {
    return { buzzer: false, leds: { green: true, yellow: false, red: false } };
  }
  if (category === "High" || category === "Critical") {
    return { buzzer: true, leds: { green: false, yellow: false, red: true } };
  }
  return { buzzer: false, leds: { green: false, yellow: true, red: false } };
}

function sameIndicators(left: RiskIndicatorState, right: RiskIndicatorState): boolean {
  return left.buzzer === right.buzzer
    && left.leds.green === right.leds.green
    && left.leds.yellow === right.leds.yellow
    && left.leds.red === right.leds.red;
}

async function queueRiskIndicators(
  deviceId: string,
  siloId: string,
  category: RiskCategory,
  io: SocketIoServer,
): Promise<void> {
  const device = await Device.findOne({ deviceId, siloId, active: true }).select("deviceId siloId").lean();
  if (!device || !isDeviceConnected(deviceId)) {
    console.warn("Risk indicator command skipped because the assigned device is offline", { deviceId, siloId });
    return;
  }

  const actuators = indicatorsForRisk(category);
  const latestRiskCommand = await ActuatorCommand.findOne({ deviceId, mode: "risk" })
    .sort({ createdAt: -1 })
    .lean();
  if (latestRiskCommand && latestRiskCommand.riskCategory === category
    && sameIndicators(latestRiskCommand.actuators, actuators)
    && (latestRiskCommand.status === "acknowledged"
      || (latestRiskCommand.status === "queued" && latestRiskCommand.expiresAt > new Date()))) {
    return;
  }

  const commandId = randomUUID();
  const expiresAt = new Date(Date.now() + Math.min(env.ACTUATOR_COMMAND_TTL_MS, env.DEVICE_ACK_TIMEOUT_MS));
  const command = await ActuatorCommand.create({
    commandId,
    deviceId,
    siloId,
    requestedBy: null,
    mode: "risk",
    riskCategory: category,
    actuators,
    status: "queued",
    expiresAt,
  });
  await AuditLog.create({
    actorId: null,
    action: "actuator.risk_indicators_issued",
    targetType: "ActuatorCommand",
    targetId: commandId,
    metadata: { deviceId, siloId, riskCategory: category, actuators, expiresAt: expiresAt.toISOString() },
  });

  const payload = {
    type: "actuator:command",
    commandId,
    mode: "risk",
    riskCategory: category,
    actuators,
    expiresAt: expiresAt.toISOString(),
  };
  if (!sendActuatorCommand(deviceId, payload)) {
    await ActuatorCommand.updateOne({ _id: command._id, status: "queued" }, { $set: { status: "failed" } });
    console.warn("Risk indicator command could not be delivered", { deviceId, siloId, commandId });
    return;
  }
  io.to(siloRoom(siloId)).emit("actuator:command", payload);
}

export async function applyRiskIndicators(
  deviceId: string,
  siloId: string,
  category: RiskCategory,
  io: SocketIoServer,
): Promise<void> {
  const previous = riskIndicatorQueues.get(deviceId) ?? Promise.resolve();
  const current = previous.catch(() => undefined)
    .then(() => queueRiskIndicators(deviceId, siloId, category, io));
  riskIndicatorQueues.set(deviceId, current);
  try {
    await current;
  } finally {
    if (riskIndicatorQueues.get(deviceId) === current) riskIndicatorQueues.delete(deviceId);
  }
}

export async function createActuatorCommand(
  input: ActuatorInput,
  io: SocketIoServer,
) {
  if (input.mode === "auto") {
    throw new ApiError(
      409,
      "AUTO_CONTROL_DISABLED",
      "Automatic fan control is disabled until external climate inputs and validated operating rules are configured",
    );
  }
  if (!input.actuators?.fan || input.actuators.buzzer === undefined || !input.actuators.leds) {
    throw new ApiError(422, "ACTUATOR_STATE_REQUIRED", "Manual commands must specify fan, buzzer, and all three LED states");
  }
  const device = await Device.findOne({ deviceId: input.deviceId, active: true }).select("deviceId siloId").lean();
  if (!device || !device.siloId) throw new ApiError(404, "DEVICE_NOT_FOUND", "An active assigned device is required");
  const siloId = String(device.siloId);
  if (!isDeviceConnected(device.deviceId)) {
    throw new ApiError(503, "DEVICE_OFFLINE", "Device is offline; no actuator command was queued");
  }

  const commandId = randomUUID();
  const ttlMs = Math.min(input.ttlMs ?? env.ACTUATOR_COMMAND_TTL_MS, env.ACTUATOR_COMMAND_TTL_MS);
  const timeoutMs = Math.min(ttlMs, env.DEVICE_ACK_TIMEOUT_MS);
  const expiresAt = new Date(Date.now() + timeoutMs);
  const command = await ActuatorCommand.create({
    commandId,
    deviceId: device.deviceId,
    siloId,
    requestedBy: null,
    mode: "manual",
    actuators: input.actuators,
    status: "queued",
    expiresAt,
  });
  await AuditLog.create({
    actorId: null,
    action: "actuator.command_issued",
    targetType: "ActuatorCommand",
    targetId: commandId,
    metadata: { deviceId: device.deviceId, siloId, actuators: input.actuators, expiresAt: expiresAt.toISOString() },
  });

  const payload = {
    type: "actuator:command",
    commandId,
    mode: "manual",
    actuators: input.actuators,
    expiresAt: expiresAt.toISOString(),
  };
  if (!sendActuatorCommand(device.deviceId, payload)) {
    command.status = "failed";
    await command.save();
    throw new ApiError(503, "DEVICE_DISCONNECTED", "Device disconnected before the command could be delivered");
  }
  io.to(siloRoom(siloId)).emit("actuator:command", payload);
  return command.toObject();
}

export async function acknowledgeActuatorCommand(
  deviceId: string,
  acknowledgement: ActuatorAcknowledgement,
  io: SocketIoServer,
): Promise<void> {
  const acknowledgedAt = acknowledgement.appliedAt ? new Date(acknowledgement.appliedAt) : new Date();
  const command = await ActuatorCommand.findOneAndUpdate({
    commandId: acknowledgement.commandId,
    deviceId,
    status: "queued",
    expiresAt: { $gt: new Date() },
  }, {
    $set: {
      status: acknowledgement.accepted ? "acknowledged" : "failed",
      acknowledgedAt,
      acknowledgement: { ...acknowledgement },
    },
  }, { new: true, runValidators: true });
  if (!command) throw new ApiError(409, "COMMAND_EXPIRED_OR_UNKNOWN", "Command is unknown, expired, or already acknowledged");
  const event = {
    type: "actuator:acknowledgement",
    commandId: command.commandId,
    deviceId,
    status: command.status,
    acknowledgedAt: acknowledgedAt.toISOString(),
    ...(acknowledgement.state ? { state: acknowledgement.state } : {}),
    ...(acknowledgement.error ? { error: acknowledgement.error } : {}),
  };
  io.to(siloRoom(String(command.siloId))).emit("actuator:acknowledgement", event);
}

export async function getActuatorCommand(commandId: string) {
  const command = await ActuatorCommand.findOne({ commandId }).lean();
  if (!command) throw new ApiError(404, "COMMAND_NOT_FOUND", "Actuator command not found");
  return command;
}

export async function expirePendingCommands(io: SocketIoServer): Promise<number> {
  const cutoff = new Date();
  const candidates = await ActuatorCommand.find({ status: "queued", expiresAt: { $lte: cutoff } })
    .select("_id")
    .limit(200)
    .lean();
  let expiredCount = 0;
  for (const candidate of candidates) {
    const command = await ActuatorCommand.findOneAndUpdate({
      _id: candidate._id,
      status: "queued",
      expiresAt: { $lte: cutoff },
    }, { $set: { status: "expired" } }, { new: true }).lean();
    if (!command) continue;
    expiredCount += 1;
    const event = {
      type: "actuator:acknowledgement",
      commandId: command.commandId,
      deviceId: command.deviceId,
      status: "expired",
      timestamp: new Date().toISOString(),
    };
    io.to(siloRoom(String(command.siloId))).emit("actuator:acknowledgement", event);
  }
  return expiredCount;
}
