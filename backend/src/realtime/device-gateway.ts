import type { IncomingMessage, Server as HttpServer } from "node:http";
import type { Duplex } from "node:stream";
import { WebSocket, WebSocketServer, type RawData } from "ws";
import type { Server as SocketIoServer } from "socket.io";
import { Device } from "../models/Device.js";
import { siloRoom } from "./socket.js";
import { ApiError } from "../utils/api-error.js";
import { persistTelemetry, markDeviceOffline } from "../services/telemetry.service.js";
import { telemetrySchema } from "../validators/telemetry.js";
import type { z } from "zod";
import { actuatorAckSchema as ackSchema } from "../validators/actuator.js";

type DeviceSocket = WebSocket;
type ActuatorAcknowledgement = z.infer<typeof ackSchema>;
type GatewayHandlers = {
  onActuatorAcknowledgement: (deviceId: string, acknowledgement: ActuatorAcknowledgement, io: SocketIoServer) => Promise<void>;
};

const connectedDevices = new Map<string, DeviceSocket>();

async function findConnectedDevice(request: IncomingMessage) {
  const url = new URL(request.url ?? "/", "http://localhost");
  const deviceId = url.searchParams.get("deviceId");
  if (!deviceId || deviceId.length > 120) return null;
  const device = await Device.findOne({ deviceId, active: true }).select("deviceId siloId active").lean();
  return device?.siloId ? device : null;
}

function sendJson(socket: WebSocket, message: Record<string, unknown>): void {
  if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify(message));
}

function toText(data: RawData): string {
  if (Array.isArray(data)) return Buffer.concat(data).toString("utf8");
  return Buffer.isBuffer(data) ? data.toString("utf8") : Buffer.from(data).toString("utf8");
}

export function isDeviceConnected(deviceId: string): boolean {
  return connectedDevices.get(deviceId)?.readyState === WebSocket.OPEN;
}

export function disconnectDevice(deviceId: string, reason: string): void {
  const socket = connectedDevices.get(deviceId);
  if (socket?.readyState === WebSocket.OPEN) socket.close(4003, reason);
}

export function sendActuatorCommand(deviceId: string, command: Record<string, unknown>): boolean {
  const socket = connectedDevices.get(deviceId);
  if (!socket || socket.readyState !== WebSocket.OPEN) return false;
  socket.send(JSON.stringify(command));
  return true;
}

export function attachDeviceGateway(
  server: HttpServer,
  io: SocketIoServer,
  handlers: GatewayHandlers,
): void {
  const gateway = new WebSocketServer({ noServer: true, maxPayload: 16 * 1024 });
  server.on("upgrade", (request, socket, head) => {
    let pathname: string;
    try {
      pathname = new URL(request.url ?? "/", "http://localhost").pathname;
    } catch {
      return;
    }
    if (pathname !== "/ws/device") return;
    void findConnectedDevice(request).then((device) => {
      if (!device || !device.siloId) {
        rejectUpgrade(socket, 404, "Device not found or not assigned to a silo");
        return;
      }
      gateway.handleUpgrade(request, socket, head, (webSocket) => {
        Object.assign(request, { connectedDevice: device });
        gateway.emit("connection", webSocket, request);
      });
    }).catch((error: unknown) => {
      console.error("Device WebSocket lookup failed", error);
      rejectUpgrade(socket, 500, "Device connection failed");
    });
  });

  gateway.on("connection", (socket: WebSocket, request: IncomingMessage) => {
    const device = (request as IncomingMessage & { connectedDevice: { deviceId: string; siloId: unknown } }).connectedDevice;
    let messageWindowStart = Date.now();
    let messageCount = 0;
    const previous = connectedDevices.get(device.deviceId);
    if (previous && previous !== socket) previous.close(4001, "Replaced by a newer device connection");
    connectedDevices.set(device.deviceId, socket);
    void Device.updateOne({ deviceId: device.deviceId }, { $set: { connectionStatus: "online", lastSeenAt: new Date() } })
      .catch((error: unknown) => console.error("Failed to mark device online", error));
    io.to(siloRoom(String(device.siloId))).emit("device:status", {
      deviceId: device.deviceId,
      status: "online",
      timestamp: new Date().toISOString(),
    });

    socket.on("message", (raw: RawData) => {
      if (Date.now() - messageWindowStart >= 60_000) {
        messageWindowStart = Date.now();
        messageCount = 0;
      }
      messageCount += 1;
      if (messageCount > 120) {
        sendJson(socket, { type: "error", code: "RATE_LIMITED", message: "Device message rate limit exceeded" });
        socket.close(4008, "Device message rate limit exceeded");
        return;
      }
      void handleDeviceMessage(socket, toText(raw), device.deviceId, io, handlers)
        .catch((error: unknown) => {
          console.error("Device message processing failed", error);
          sendJson(socket, { type: "error", code: "PROCESSING_FAILED", message: "Device message could not be processed" });
        });
    });
    socket.on("close", () => {
      if (connectedDevices.get(device.deviceId) !== socket) return;
      connectedDevices.delete(device.deviceId);
      void markDeviceOffline(device.deviceId).catch((error: unknown) => console.error("Failed to mark device offline", error));
      io.to(siloRoom(String(device.siloId))).emit("device:status", {
        deviceId: device.deviceId,
        status: "offline",
        timestamp: new Date().toISOString(),
      });
    });
    socket.on("error", (error: Error) => console.error(`Device WebSocket error (${device.deviceId})`, error));
  });
}

async function handleDeviceMessage(
  socket: WebSocket,
  raw: string,
  authenticatedDeviceId: string,
  io: SocketIoServer,
  handlers: GatewayHandlers,
): Promise<void> {
  let message: unknown;
  try {
    message = JSON.parse(raw) as unknown;
  } catch {
    sendJson(socket, { type: "error", code: "INVALID_JSON", message: "Message must be valid JSON" });
    return;
  }
  if (typeof message !== "object" || message === null || !("type" in message)) {
    sendJson(socket, { type: "error", code: "INVALID_MESSAGE", message: "Message type is required" });
    return;
  }
  if (message.type === "actuator:acknowledgement") {
    const parsedAck = ackSchema.safeParse(message);
    if (!parsedAck.success) {
      sendJson(socket, { type: "error", code: "INVALID_ACKNOWLEDGEMENT", message: "Actuator acknowledgement schema is invalid" });
      return;
    }
    await handlers.onActuatorAcknowledgement(authenticatedDeviceId, parsedAck.data, io);
    sendJson(socket, { type: "actuator:acknowledgement:received", commandId: parsedAck.data.commandId });
    return;
  }

  const parsedTelemetry = telemetrySchema.safeParse(message);
  if (!parsedTelemetry.success) {
    const messageId = "messageId" in message && typeof message.messageId === "string"
      ? message.messageId
      : undefined;
    sendJson(socket, {
      type: "telemetry:rejected",
      accepted: false,
      ...(messageId ? { messageId } : {}),
      code: "VALIDATION_ERROR",
      message: "Telemetry schema is invalid",
      issues: parsedTelemetry.error.issues,
    });
    return;
  }
  try {
    const telemetry = await persistTelemetry(authenticatedDeviceId, parsedTelemetry.data, io);
    io.to(siloRoom(String(telemetry.siloId))).emit("sensor:update", telemetry);
    sendJson(socket, {
      type: "telemetry:ack",
      messageId: telemetry.messageId,
      accepted: true,
      telemetryId: String(telemetry._id),
      receivedAt: new Date().toISOString(),
    });
  } catch (error) {
    if (error instanceof ApiError) {
      sendJson(socket, {
        type: "telemetry:rejected",
        messageId: parsedTelemetry.data.messageId,
        accepted: false,
        code: error.code,
        message: error.message,
      });
      return;
    }
    throw error;
  }
}

function rejectUpgrade(socket: Duplex, status: number, message: string): void {
  if (socket.destroyed) return;
  const statusText = status === 404 ? "Not Found" : "Internal Server Error";
  socket.write(`HTTP/1.1 ${status} ${statusText}\r\nConnection: close\r\nContent-Type: text/plain\r\n\r\n${message}`);
  socket.destroy();
}
