import type { RequestHandler } from "express";
import type { Server as SocketIoServer } from "socket.io";
import { createActuatorCommand, getActuatorCommand } from "../services/actuator.service.js";
import type { actuatorCommandSchema } from "../validators/actuator.js";
import type { z } from "zod";

type ActuatorInput = z.infer<typeof actuatorCommandSchema>;

export const create: RequestHandler = async (request, response) => {
  const io = request.app.get("io") as SocketIoServer | undefined;
  if (!io) throw new Error("Realtime server is not initialized");
  response.status(201).json(await createActuatorCommand(request.body as ActuatorInput, io));
};

export const get: RequestHandler = async (request, response) => {
  const commandId = request.params.commandId;
  response.json(await getActuatorCommand(typeof commandId === "string" ? commandId : ""));
};
