import { createServer, type Server as HttpServer } from "node:http";
import mongoose from "mongoose";
import { MongoMemoryServer } from "mongodb-memory-server";
import request from "supertest";
import { io as createSocketClient, type Socket as ClientSocket } from "socket.io-client";
import { WebSocket } from "ws";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { app } from "../app.js";
import { corsOrigins, env } from "../config/env.js";
import { acknowledgeActuatorCommand } from "../services/actuator.service.js";
import { scheduleForecastsForCycle } from "../services/forecast.service.js";
import { attachDeviceGateway } from "../realtime/device-gateway.js";
import { createRealtimeServer } from "../realtime/socket.js";
import { Alert } from "../models/Alert.js";
import { Device } from "../models/Device.js";
import { Forecast } from "../models/Forecast.js";
import { GrainProfile } from "../models/GrainProfile.js";
import { SecondaryAnalysis } from "../models/SecondaryAnalysis.js";
import { Silo } from "../models/Silo.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry } from "../models/Telemetry.js";

let mongo: MongoMemoryServer;
let httpServer: HttpServer;
let socketUrl: string;
let httpUrl: string;
let serverIo: ReturnType<typeof createRealtimeServer>;
const deviceSockets = new Set<WebSocket>();
const dashboardSockets = new Set<ClientSocket>();

function nextDeviceMessage(
  socket: WebSocket,
  predicate: (message: Record<string, unknown>) => boolean,
): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(() => {
      socket.off("message", onMessage);
      reject(new Error("Timed out waiting for device gateway message"));
    }, 5000);
    const onMessage = (data: WebSocket.RawData) => {
      const message = JSON.parse(data.toString()) as Record<string, unknown>;
      if (!predicate(message)) return;
      clearTimeout(timeout);
      socket.off("message", onMessage);
      resolve(message);
    };
    socket.on("message", onMessage);
  });
}

async function connectDevice(deviceId: string): Promise<WebSocket> {
  const socket = new WebSocket(`${socketUrl}?deviceId=${encodeURIComponent(deviceId)}`);
  deviceSockets.add(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("open", resolve);
    socket.once("error", reject);
  });
  return socket;
}

async function connectDashboard(): Promise<ClientSocket> {
  const socket = createSocketClient(httpUrl, {
    transports: ["polling"],
    reconnection: false,
    timeout: 5000,
    extraHeaders: { Origin: "http://127.0.0.1:5173" },
  });
  dashboardSockets.add(socket);
  await new Promise<void>((resolve, reject) => {
    socket.once("connect", resolve);
    socket.once("connect_error", reject);
  });
  return socket;
}

async function createForecastFixture(readingCount: number) {
  const silo = await Silo.create({ name: "Forecast silo" });
  const profile = await GrainProfile.create({
    name: "Forecast grain",
    temperatureWarningC: 30,
    humidityWarningPercent: 70,
    sourceReferences: [],
    configurationVersion: "test",
    validationStatus: "validated",
  });
  const cycle = await StorageCycle.create({
    siloId: silo._id,
    grainProfileId: profile._id,
    startedAt: new Date(),
    status: "active",
  });
  const currentHour = new Date();
  currentHour.setUTCMinutes(0, 0, 0);
  if (readingCount) {
    await Telemetry.insertMany(Array.from({ length: readingCount }, (_, index) => ({
      deviceId: "forecast-device",
      siloId: silo._id,
      cycleId: cycle._id,
      messageId: `forecast-${index}`,
      timestamp: new Date(currentHour.getTime() - (readingCount - 1 - index) * 60 * 60 * 1000),
      temperatureC: 22 + index / 10,
      humidityPercent: 50 + index / 10,
      mq135Raw: 1200,
      mq7Raw: 900,
    })));
  }
  return { silo, cycle };
}

beforeAll(async () => {
  mongo = await MongoMemoryServer.create();
  await mongoose.connect(mongo.getUri());
  httpServer = createServer(app);
  serverIo = createRealtimeServer(httpServer, corsOrigins);
  app.set("io", serverIo);
  attachDeviceGateway(httpServer, serverIo, {
    onActuatorAcknowledgement: acknowledgeActuatorCommand,
  });
  await new Promise<void>((resolve) => httpServer.listen(0, resolve));
  const address = httpServer.address();
  if (!address || typeof address === "string") throw new Error("Test HTTP server did not start");
  httpUrl = `http://127.0.0.1:${address.port}`;
  socketUrl = `ws://127.0.0.1:${address.port}/ws/device`;
});

afterEach(async () => {
  for (const socket of dashboardSockets) socket.disconnect();
  dashboardSockets.clear();
  const closing: Promise<void>[] = [];
  for (const socket of deviceSockets) {
    if (socket.readyState === WebSocket.OPEN || socket.readyState === WebSocket.CONNECTING) {
      closing.push(new Promise((resolve) => socket.once("close", () => resolve())));
      socket.close();
    }
  }
  await Promise.all(closing);
  await new Promise((resolve) => setTimeout(resolve, 100));
  deviceSockets.clear();
  await Promise.all(Object.values(mongoose.models).map((model) => model.deleteMany({})));
});

afterAll(async () => {
  await new Promise<void>((resolve) => serverIo.close(() => resolve()));
  await mongoose.disconnect();
  await mongo.stop();
});

describe("backend integration", () => {
  it("allows the configured frontend origins and rejects unrelated browser origins", async () => {
    for (const origin of corsOrigins) {
      const response = await request(app)
        .get("/api/v1/health")
        .set("Origin", origin)
        .expect(200);
      expect(response.headers["access-control-allow-origin"]).toBe(origin);
    }

    await request(app)
      .get("/api/v1/health")
      .set("Origin", "https://untrusted.example")
      .expect(403);
  });

  it("serves the frontend CRUD and read contracts across all REST modules", async () => {
    await request(app).get("/api/v1/health").expect(200);
    await request(app).get("/api/v1/health/ready").expect(200);

    const siloResponse = await request(app)
      .post("/api/v1/silos")
      .send({ name: "API contract silo", location: "Test", capacityKg: 500 })
      .expect(201);
    const siloId = String(siloResponse.body._id);
    expect((await request(app).get("/api/v1/silos?page=1&limit=10").expect(200)).body)
      .toMatchObject({ pagination: { page: 1, total: 1 } });
    expect((await request(app).patch(`/api/v1/silos/${siloId}`).send({ location: "Updated" }).expect(200)).body)
      .toMatchObject({ _id: siloId, location: "Updated" });

    const profileResponse = await request(app)
      .post("/api/v1/grain-profiles")
      .send({
        name: "API contract grain",
        temperatureWarningC: 30,
        humidityWarningPercent: 70,
        sourceReferences: [],
        configurationVersion: "test",
        validationStatus: "draft",
      })
      .expect(201);
    const grainProfileId = String(profileResponse.body._id);
    expect((await request(app).get("/api/v1/grain-profiles").expect(200)).body.items)
      .toHaveLength(1);
    expect((await request(app).patch(`/api/v1/grain-profiles/${grainProfileId}`)
      .send({ validationStatus: "validated" }).expect(200)).body.validationStatus)
      .toBe("validated");

    const cycleResponse = await request(app)
      .post("/api/v1/storage-cycles")
      .send({
        siloId,
        grainProfileId,
        startedAt: new Date().toISOString(),
        status: "active",
      })
      .expect(201);
    const cycleId = String(cycleResponse.body._id);
    expect((await request(app).get("/api/v1/storage-cycles").expect(200)).body.items)
      .toHaveLength(1);

    const deviceResponse = await request(app)
      .post("/api/v1/devices")
      .send({ deviceId: "api-contract-device", name: "Contract device", siloId })
      .expect(201);
    const deviceMongoId = String(deviceResponse.body._id);
    expect((await request(app).get(`/api/v1/devices/${deviceMongoId}`).expect(200)).body.deviceId)
      .toBe("api-contract-device");
    expect((await request(app).get(`/api/v1/devices?siloId=${siloId}`).expect(200)).body.items)
      .toHaveLength(1);
    expect((await request(app).patch(`/api/v1/devices/${deviceMongoId}`)
      .send({ name: "Updated contract device" }).expect(200)).body.name)
      .toBe("Updated contract device");

    await Telemetry.create({
      deviceId: "api-contract-device",
      siloId,
      cycleId,
      messageId: "api-contract-reading",
      timestamp: new Date(),
      temperatureC: 24,
      humidityPercent: 55,
      mq135Raw: 1200,
      mq7Raw: 900,
      sensorStatus: { sht41: "ok", ds18b20: "ok" },
    });
    expect((await request(app)
      .get(`/api/v1/telemetry?siloId=${siloId}&cycleId=${cycleId}&deviceId=api-contract-device`)
      .expect(200)).body.items)
      .toHaveLength(1);

    const alert = await Alert.create({
      siloId,
      cycleId,
      category: "Moderate",
      message: "Contract test alert",
    });
    expect((await request(app).get("/api/v1/alerts").expect(200)).body.items)
      .toHaveLength(1);
    expect((await request(app).get(`/api/v1/alerts/${alert.id}`).expect(200)).body.message)
      .toBe("Contract test alert");
    expect((await request(app).post(`/api/v1/alerts/${alert.id}/acknowledge`).expect(200)).body.acknowledgedAt)
      .toBeTruthy();

    expect(await request(app).get(`/api/v1/analytics/summary?siloId=${siloId}`).expect(200))
      .toMatchObject({ body: { siloId, telemetryCount: 1, activeCycles: 1, openAlerts: 0 } });
    await SecondaryAnalysis.create({
      cycleId,
      deviceId: "api-contract-device",
      deterministicRiskResult: { category: "Safe", reasons: [] },
      experimentalInterpretation: null,
      reviewStatus: "pending",
      processingStatus: "skipped",
      timestamp: new Date(),
    });
    expect((await request(app).get(`/api/v1/secondary-analysis?cycleId=${cycleId}`).expect(200)).body.items)
      .toHaveLength(1);
    const reportFrom = new Date(Date.now() - 60_000).toISOString();
    const reportTo = new Date(Date.now() + 60_000).toISOString();
    const analytics = await request(app)
      .get("/api/v1/analytics/summary")
      .query({ siloId, cycleId, from: reportFrom, to: reportTo })
      .expect(200);
    expect(analytics.body).toMatchObject({
      telemetryCount: 1,
      averageTemperatureC: 24,
      averageHumidityPercent: 55,
      alertCount: 1,
      openAlerts: 0,
      analysisCount: 1,
      riskCounts: { Safe: 1 },
    });
    const report = await request(app)
      .get("/api/v1/reports")
      .query({ siloId, cycleId, from: reportFrom, to: reportTo, page: 1, limit: 10 })
      .expect(200);
    expect(report.body.summary).toMatchObject({
      telemetryCount: 1,
      alertCount: 1,
      analysisCount: 1,
    });
    expect(report.body.telemetry.items).toHaveLength(1);
    expect(report.body.alerts.items).toHaveLength(1);
    expect(report.body.analyses.items).toHaveLength(1);
    await request(app)
      .get("/api/v1/reports")
      .query({ siloId, from: reportTo, to: reportFrom })
      .expect(422);
    expect((await request(app).get(`/api/v1/forecasts?cycleId=${cycleId}`).expect(200)).body)
      .toMatchObject({ experimental: true, pagination: { total: 0 } });
    expect((await request(app).get(`/api/v1/forecasts/trends?cycleId=${cycleId}&metric=temperatureC`).expect(200)).body)
      .toMatchObject({ cycleId, riskBasis: "measured telemetry only" });

    expect((await request(app).delete(`/api/v1/devices/${deviceMongoId}`).expect(200)).body.active)
      .toBe(false);
    await request(app).patch(`/api/v1/storage-cycles/${cycleId}`)
      .send({ status: "closed", endedAt: new Date().toISOString() })
      .expect(200);
    await request(app).delete(`/api/v1/storage-cycles/${cycleId}`)
      .expect(409)
      .expect(({ body }) => expect(body.error?.code).toBe("CYCLE_HAS_DATA"));
    await request(app).delete(`/api/v1/grain-profiles/${grainProfileId}`)
      .expect(409)
      .expect(({ body }) => expect(body.error?.code).toBe("PROFILE_IN_USE"));

    const emptyCycle = await request(app)
      .post("/api/v1/storage-cycles")
      .send({
        siloId,
        grainProfileId,
        startedAt: new Date().toISOString(),
        status: "closed",
      })
      .expect(201);
    await request(app).delete(`/api/v1/storage-cycles/${emptyCycle.body._id}`).expect(204);

    const unusedProfile = await request(app)
      .post("/api/v1/grain-profiles")
      .send({
        name: "Unused contract grain",
        temperatureWarningC: 30,
        humidityWarningPercent: 70,
        sourceReferences: [],
        configurationVersion: "test",
        validationStatus: "draft",
      })
      .expect(201);
    await request(app).delete(`/api/v1/grain-profiles/${unusedProfile.body._id}`).expect(204);
    expect((await request(app).delete(`/api/v1/silos/${siloId}`).expect(200)).body.active)
      .toBe(false);
  });

  it("exposes REST endpoints without an application session", async () => {
    const silo = await Silo.create({ name: "Private silo" });
    expect((await request(app).get("/api/v1/silos")).status).toBe(200);
    expect((await request(app).get(`/api/v1/telemetry?siloId=${silo._id}`)).status).toBe(200);
    expect((await request(app).get("/api/v1/auth/session")).status).toBe(404);
  });

  it("registers devices without requiring or returning device credentials", async () => {
    const silo = await Silo.create({ name: "Test silo" });
    const provisioned = await request(app)
      .post("/api/v1/devices")
      .send({ deviceId: "esp32-test", name: "Test sensor", siloId: String(silo._id) });

    expect(provisioned.status).toBe(201);
    expect(provisioned.body.deviceId).toBe("esp32-test");
    expect(provisioned.body).not.toHaveProperty("deviceToken");
    expect(provisioned.body).not.toHaveProperty("credentialHash");
    expect(await Device.exists({ deviceId: "esp32-test" })).toBeTruthy();
  });

  it("allows public Socket.IO connections and validates silo/cycle room associations", async () => {
    const silo = await Silo.create({ name: "Socket silo" });
    const otherSilo = await Silo.create({ name: "Other socket silo" });
    const profile = await GrainProfile.create({
      name: "Socket grain",
      temperatureWarningC: 30,
      humidityWarningPercent: 70,
      sourceReferences: [],
      configurationVersion: "test",
      validationStatus: "validated",
    });
    const cycle = await StorageCycle.create({
      siloId: silo._id,
      grainProfileId: profile._id,
      startedAt: new Date(),
      status: "active",
    });
    const socket = await connectDashboard();
    expect(socket.connected).toBe(true);

    const validJoin = new Promise<unknown>((resolve) => {
      socket.emit("room:join", { siloId: String(silo._id), cycleId: String(cycle._id) }, resolve);
    });
    expect(await validJoin).toMatchObject({ ok: true });

    const invalidJoin = new Promise<unknown>((resolve) => {
      socket.emit("room:join", { siloId: String(otherSilo._id), cycleId: String(cycle._id) }, resolve);
    });
    expect(await invalidJoin).toMatchObject({ ok: false });
  });

  it("persists experimental TimeGPT forecasts using Nixtla's documented v2 contract", async () => {
    const { silo, cycle } = await createForecastFixture(24);

    const previousApiKey = env.NIXTLA_API_KEY;
    env.NIXTLA_API_KEY = "test-only-nixtla-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(
      JSON.stringify({ mean: new Array(24).fill(25) }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    try {
      await scheduleForecastsForCycle(String(cycle._id), String(silo._id));
      expect(fetchMock).toHaveBeenCalledTimes(2);
      const requestBody = JSON.parse(String(fetchMock.mock.calls[0]?.[1]?.body)) as {
        series: { sizes: number[]; start_datetime: string[]; y: number[] };
        freq: string;
        h: number;
        model: string;
      };
      expect(requestBody).toMatchObject({
        series: { sizes: [24], y: expect.any(Array) },
        freq: "H",
        h: 24,
        model: env.NIXTLA_MODEL,
      });
      expect(requestBody.series.y).toHaveLength(24);
      expect(requestBody.series.start_datetime).toHaveLength(1);
      const completed = await Forecast.find({ cycleId: cycle._id, status: "completed" }).lean();
      expect(completed).toHaveLength(2);
      expect(completed[0]?.experimental).toBe(true);
      expect(completed[0]?.values).toHaveLength(24);

      const endpoint = await request(app).get(`/api/v1/forecasts?cycleId=${cycle._id}`);
      expect(endpoint.status).toBe(200);
      expect(endpoint.body).toMatchObject({ enabled: true, experimental: true });
      const trends = await request(app).get(`/api/v1/forecasts/trends?cycleId=${cycle._id}&metric=temperatureC`);
      expect(trends.status).toBe(200);
      expect(trends.body.measured).toHaveLength(24);
      expect(trends.body.forecasts).toHaveLength(1);
      expect(trends.body.riskBasis).toBe("measured telemetry only");
    } finally {
      fetchMock.mockRestore();
      env.NIXTLA_API_KEY = previousApiKey;
    }
  });

  it("reports insufficient hourly history without calling the provider", async () => {
    const { silo, cycle } = await createForecastFixture(2);
    const previousApiKey = env.NIXTLA_API_KEY;
    env.NIXTLA_API_KEY = "test-only-nixtla-key";
    const fetchMock = vi.spyOn(globalThis, "fetch");
    try {
      await scheduleForecastsForCycle(String(cycle._id), String(silo._id));
      expect(fetchMock).not.toHaveBeenCalled();
      const records = await Forecast.find({ cycleId: cycle._id }).lean();
      expect(records).toHaveLength(2);
      expect(records.every((record) => record.status === "insufficient_history")).toBe(true);
    } finally {
      fetchMock.mockRestore();
      env.NIXTLA_API_KEY = previousApiKey;
    }
  });

  it("persists provider errors without leaking response content", async () => {
    const { silo, cycle } = await createForecastFixture(24);
    const previousApiKey = env.NIXTLA_API_KEY;
    env.NIXTLA_API_KEY = "test-only-nixtla-key";
    const fetchMock = vi.spyOn(globalThis, "fetch").mockImplementation(async () => new Response(
      "private provider detail",
      { status: 503 },
    ));
    const errorLog = vi.spyOn(console, "error").mockImplementation(() => undefined);
    try {
      await scheduleForecastsForCycle(String(cycle._id), String(silo._id));
      const records = await Forecast.find({ cycleId: cycle._id }).lean();
      expect(records).toHaveLength(2);
      expect(records.every((record) => record.status === "failed" && record.errorCode === "provider_http_503")).toBe(true);
      expect(JSON.stringify(records)).not.toContain("private provider detail");
    } finally {
      fetchMock.mockRestore();
      errorLog.mockRestore();
      env.NIXTLA_API_KEY = previousApiKey;
    }
  });

  it("accepts unauthenticated device WebSockets, persists telemetry once, and acknowledges actuator commands", async () => {
    const silo = await Silo.create({ name: "Test silo" });
    const profile = await GrainProfile.create({
      name: "Test grain",
      temperatureWarningC: 30,
      humidityWarningPercent: 70,
      sourceReferences: [],
      configurationVersion: "test",
      validationStatus: "validated",
    });
    const cycle = await StorageCycle.create({
      siloId: silo._id,
      grainProfileId: profile._id,
      startedAt: new Date(),
      status: "active",
    });
    await Device.create({
      deviceId: "esp32-test",
      name: "Test sensor",
      siloId: silo._id,
      active: true,
    });
    const socket = await connectDevice("esp32-test");

    const telemetry = {
      type: "telemetry",
      deviceId: "esp32-test",
      siloId: String(silo._id),
      cycleId: String(cycle._id),
      messageId: "msg-1",
      timestamp: new Date().toISOString(),
      temperatureC: 20,
      humidityPercent: 45,
      mq135Raw: 1200,
      mq7Raw: 900,
      sensorStatus: { sht41: "ok", ds18b20: "ok" },
    };
    const invalidTelemetry = nextDeviceMessage(socket, (message) => message.type === "telemetry:rejected");
    socket.send(JSON.stringify({ ...telemetry, messageId: "msg-invalid", mq135Raw: 70000 }));
    expect(await invalidTelemetry).toMatchObject({ code: "VALIDATION_ERROR", accepted: false });
    expect(await Telemetry.countDocuments({ messageId: "msg-invalid" })).toBe(0);

    const safeRiskCommand = nextDeviceMessage(
      socket,
      (message) => message.type === "actuator:command" && message.mode === "risk",
    );
    const telemetryAck = nextDeviceMessage(socket, (message) => message.type === "telemetry:ack");
    socket.send(JSON.stringify(telemetry));
    expect(await telemetryAck).toMatchObject({ messageId: "msg-1", accepted: true });
    expect(await Telemetry.countDocuments({ messageId: "msg-1" })).toBe(1);

    const safeIndicators = await safeRiskCommand;
    expect(safeIndicators).toMatchObject({
      mode: "risk",
      riskCategory: "Safe",
      actuators: { buzzer: false, leds: { green: true, yellow: false, red: false } },
    });
    expect(safeIndicators.actuators).not.toHaveProperty("fan");
    const safeIndicatorAck = nextDeviceMessage(
      socket,
      (message) => message.type === "actuator:acknowledgement:received",
    );
    socket.send(JSON.stringify({
      type: "actuator:acknowledgement",
      commandId: safeIndicators.commandId,
      accepted: true,
    }));
    await safeIndicatorAck;

    const duplicateResponse = nextDeviceMessage(socket, (message) => message.type === "telemetry:rejected");
    socket.send(JSON.stringify(telemetry));
    expect(await duplicateResponse).toMatchObject({ code: "DUPLICATE_TELEMETRY", accepted: false });
    expect(await Telemetry.countDocuments({ messageId: "msg-1" })).toBe(1);

    const autoCommand = await request(app)
      .post("/api/v1/actuator-commands")
      .send({ deviceId: "esp32-test", mode: "auto" });
    expect(autoCommand.status).toBe(409);

    const commandEvent = nextDeviceMessage(socket, (message) => message.type === "actuator:command");
    const commandResponse = await request(app)
      .post("/api/v1/actuator-commands")
      .send({
        deviceId: "esp32-test",
        mode: "manual",
        actuators: { fan: "on", buzzer: true, leds: { green: true, yellow: false, red: false } },
      });
    expect(commandResponse.status).toBe(201);
    expect(await commandEvent).toMatchObject({
      commandId: commandResponse.body.commandId,
      mode: "manual",
    });

    const receivedAck = nextDeviceMessage(socket, (message) => message.type === "actuator:acknowledgement:received");
    socket.send(JSON.stringify({
      type: "actuator:acknowledgement",
      commandId: commandResponse.body.commandId,
      accepted: true,
      appliedAt: new Date().toISOString(),
    }));
    await receivedAck;
    const command = await request(app)
      .get(`/api/v1/actuator-commands/${commandResponse.body.commandId}`);
    expect(command.status).toBe(200);
    expect(command.body.status).toBe("acknowledged");

    const highRiskCommand = nextDeviceMessage(
      socket,
      (message) => message.type === "actuator:command"
        && message.mode === "risk"
        && message.riskCategory === "High",
    );
    const highRiskTelemetryAck = nextDeviceMessage(socket, (message) => message.type === "telemetry:ack");
    socket.send(JSON.stringify({
      ...telemetry,
      messageId: "msg-high-risk",
      timestamp: new Date().toISOString(),
      temperatureC: 31,
    }));
    expect(await highRiskTelemetryAck).toMatchObject({ messageId: "msg-high-risk", accepted: true });
    const highIndicators = await highRiskCommand;
    expect(highIndicators).toMatchObject({
      mode: "risk",
      riskCategory: "High",
      actuators: { buzzer: true, leds: { green: false, yellow: false, red: true } },
    });
    expect(highIndicators.actuators).not.toHaveProperty("fan");
    expect((await request(app).get("/api/v1/alerts")).body.items)
      .toEqual(expect.arrayContaining([expect.objectContaining({ category: "High" })]));
  });
});
