import { createServer } from "node:http";
import { app } from "./app.js";
import { connectDatabase, disconnectDatabase } from "./config/database.js";
import { env, corsOrigins } from "./config/env.js";
import { attachDeviceGateway } from "./realtime/device-gateway.js";
import { createRealtimeServer } from "./realtime/socket.js";
import { acknowledgeActuatorCommand, expirePendingCommands } from "./services/actuator.service.js";

async function start(): Promise<void> {
  await connectDatabase();
  const server = createServer(app);
  const io = createRealtimeServer(server, corsOrigins);
  attachDeviceGateway(server, io, { onActuatorAcknowledgement: acknowledgeActuatorCommand });
  app.set("io", io);

  const expiryTimer = setInterval(() => {
    void expirePendingCommands(io).catch((error: unknown) => console.error("Actuator command expiry sweep failed", error));
  }, 1000);
  expiryTimer.unref();

  await new Promise<void>((resolve, reject) => {
    server.once("error", reject);
    server.listen(env.PORT, env.HOST, () => {
      server.off("error", reject);
      console.log(`GrainTwin API listening on ${env.HOST}:${env.PORT}`);
      resolve();
    });
  });

  const shutdown = async (signal: string) => {
    console.log(`Received ${signal}; shutting down`);
    clearInterval(expiryTimer);
    await new Promise<void>((resolve) => io.close(() => resolve()));
    await disconnectDatabase();
  };
  process.once("SIGINT", () => { void shutdown("SIGINT").catch((error: unknown) => console.error("Shutdown failed", error)); });
  process.once("SIGTERM", () => { void shutdown("SIGTERM").catch((error: unknown) => console.error("Shutdown failed", error)); });
}

void start().catch((error: unknown) => {
  console.error("Backend startup failed", error);
  process.exitCode = 1;
});
