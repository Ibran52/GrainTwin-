import { Server } from "socket.io";
import mongoose from "mongoose";
import type { Server as HttpServer } from "node:http";
import { Silo } from "../models/Silo.js";
import { getCycleSiloId } from "../utils/associations.js";

export function createRealtimeServer(server: HttpServer, corsOrigins: string[]) {
  const io = new Server(server, {
    cors: { origin: corsOrigins },
    maxHttpBufferSize: 64 * 1024,
  });

  io.on("connection", (socket) => {
    let joinWindowStart = Date.now();
    let joinCount = 0;
    socket.on("room:join", async (input: unknown, acknowledge?: (result: unknown) => void) => {
      try {
        if (Date.now() - joinWindowStart >= 60_000) {
          joinWindowStart = Date.now();
          joinCount = 0;
        }
        joinCount += 1;
        if (joinCount > 60) throw new Error("Room join rate limit exceeded");
        if (typeof input !== "object" || input === null) throw new Error("Invalid room request");
        const request = input as { siloId?: unknown; cycleId?: unknown };
        if (typeof request.cycleId === "string") {
          const siloId = await getCycleSiloId(request.cycleId);
          if (typeof request.siloId === "string" && request.siloId !== siloId) {
            throw new Error("Cycle does not belong to the requested silo");
          }
          await socket.join(cycleRoom(request.cycleId));
          await socket.join(siloRoom(siloId));
        } else if (typeof request.siloId === "string") {
          if (!mongoose.isValidObjectId(request.siloId) || !(await Silo.exists({ _id: request.siloId }))) {
            throw new Error("Silo not found");
          }
          await socket.join(siloRoom(request.siloId));
        } else {
          throw new Error("A siloId or cycleId is required");
        }
        acknowledge?.({ ok: true });
      } catch (error) {
        acknowledge?.({
          ok: false,
          error: error instanceof Error ? error.message : "Room join failed",
        });
      }
    });
  });
  return io;
}

export const siloRoom = (siloId: string) => `silo:${siloId}`;
export const cycleRoom = (cycleId: string) => `cycle:${cycleId}`;

export function isValidObjectId(value: string): boolean {
  return mongoose.isValidObjectId(value);
}
