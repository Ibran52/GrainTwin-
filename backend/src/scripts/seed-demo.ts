import { Alert } from "../models/Alert.js";
import { Device } from "../models/Device.js";
import { GrainProfile, type GrainProfileRecord } from "../models/GrainProfile.js";
import { Silo } from "../models/Silo.js";
import { StorageCycle } from "../models/StorageCycle.js";
import { Telemetry, type TelemetryRecord } from "../models/Telemetry.js";
import { connectDatabase, disconnectDatabase } from "../config/database.js";
import { env } from "../config/env.js";

const demoLocations = [
  "North Yard",
  "East Warehouse",
  "River Farm",
  "Central Granary",
  "West Field",
  "South Depot",
  "Hill Storage",
  "Coastal Store",
  "Market Yard",
  "Valley Farm",
  "Green Plains",
  "Lake District",
];

const profileDefinitions: GrainProfileRecord[] = [
  {
    name: "Demo Wheat",
    temperatureWarningC: 30,
    humidityWarningPercent: 75,
    grainMoistureWarningPercent: 13,
    sourceReferences: [],
    configurationVersion: "graintwin-demo-v1",
    validationStatus: "validated",
  },
  {
    name: "Demo Rice",
    temperatureWarningC: 33,
    humidityWarningPercent: 80,
    grainMoistureWarningPercent: 14,
    sourceReferences: [],
    configurationVersion: "graintwin-demo-v1",
    validationStatus: "validated",
  },
  {
    name: "Demo Maize",
    temperatureWarningC: 31,
    humidityWarningPercent: 78,
    grainMoistureWarningPercent: 13,
    sourceReferences: [],
    configurationVersion: "graintwin-demo-v1",
    validationStatus: "validated",
  },
  {
    name: "Demo Barley",
    temperatureWarningC: 29,
    humidityWarningPercent: 72,
    grainMoistureWarningPercent: 12,
    sourceReferences: [],
    configurationVersion: "graintwin-demo-v1",
    validationStatus: "validated",
  },
];

type DemoRisk = "temperature" | "humidity" | "critical";

const demoRisks = new Map<number, DemoRisk>([
  [2, "temperature"],
  [4, "critical"],
  [6, "humidity"],
  [8, "critical"],
  [10, "temperature"],
]);

async function seedDemoData(): Promise<void> {
  if (env.NODE_ENV === "production") {
    throw new Error("Demo data seeding is disabled in production");
  }

  await connectDatabase();

  try {
    const now = new Date();
    const latestTimestamp = new Date(now);
    latestTimestamp.setSeconds(0, 0);

    const profiles = await Promise.all(profileDefinitions.map((profile) =>
      GrainProfile.findOneAndUpdate(
        { name: profile.name, configurationVersion: profile.configurationVersion },
        { $set: profile },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      ),
    ));

    const telemetryRecords: TelemetryRecord[] = [];
    let alertCount = 0;

    for (let index = 0; index < demoLocations.length; index += 1) {
      const location = demoLocations[index];
      const profile = profiles[index % profiles.length];
      if (!location || !profile) throw new Error("Demo silo configuration is incomplete");

      const siloNumber = String(index + 1).padStart(2, "0");
      const siloName = `Demo Silo ${siloNumber}`;
      const siloLocation = `Demo - ${location}`;
      const silo = await Silo.findOneAndUpdate(
        { name: siloName, location: siloLocation },
        { $set: { name: siloName, location: siloLocation, capacityKg: 45000 + index * 2500, active: true } },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      if (!silo) throw new Error(`Could not create ${siloName}`);

      const deviceId = `GT-DEMO-${siloNumber}`;
      await Device.findOneAndUpdate(
        { deviceId },
        {
          $set: {
            deviceId,
            name: `Demo Sensor ${siloNumber}`,
            siloId: silo._id,
            firmwareVersion: "demo-1.0.0",
            connectionStatus: "online",
            lastSeenAt: now,
            active: true,
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );

      const cycle = await StorageCycle.findOneAndUpdate(
        { siloId: silo._id, status: "active" },
        {
          $set: {
            siloId: silo._id,
            grainProfileId: profile._id,
            startedAt: new Date(now.getTime() - (20 + index) * 24 * 60 * 60 * 1000),
            endedAt: null,
            status: "active",
          },
        },
        { upsert: true, new: true, setDefaultsOnInsert: true },
      );
      if (!cycle) throw new Error(`Could not create an active cycle for ${siloName}`);

      const risk = demoRisks.get(index);
      for (let sampleIndex = 0; sampleIndex < 24; sampleIndex += 1) {
        const timestamp = new Date(latestTimestamp.getTime() - (23 - sampleIndex) * 60 * 60 * 1000);
        const variation = Math.sin(sampleIndex / 3 + index) * 1.5;
        const temperatureC = risk === "temperature" || risk === "critical"
          ? profile.temperatureWarningC + 2 + variation * 0.4
          : 19 + (index % 7) * 1.1 + variation;
        const humidityPercent = risk === "humidity" || risk === "critical"
          ? profile.humidityWarningPercent + 3 + variation * 0.3
          : 48 + (index % 5) * 3 + (Math.sin(sampleIndex / 4) + 1) * 4;

        telemetryRecords.push({
          deviceId,
          siloId: silo._id,
          cycleId: cycle._id,
          messageId: `graintwin-demo-${siloNumber}-${timestamp.getTime()}`,
          timestamp,
          temperatureC: Number(temperatureC.toFixed(1)),
          humidityPercent: Number(humidityPercent.toFixed(1)),
          probeTemperatureC: Number((temperatureC - 0.4).toFixed(1)),
          mq135Raw: 120 + ((index * 37 + sampleIndex * 11) % 700),
          mq7Raw: 90 + ((index * 29 + sampleIndex * 7) % 500),
          sensorStatus: { sht41: "ok", ds18b20: "ok" },
          firmwareVersion: "demo-1.0.0",
          deviceStatus: "online",
          fanState: temperatureC >= profile.temperatureWarningC ? "on" : "off",
          fanMode: "auto",
          leds: {
            green: !risk,
            yellow: risk === "temperature" || risk === "humidity",
            red: risk === "critical",
          },
          buzzerState: risk === "critical",
          externalTemperatureC: Number((temperatureC - 4.2).toFixed(1)),
          externalHumidityPercent: Number((humidityPercent - 8).toFixed(1)),
        });
      }

      if (risk) {
        const category = risk === "critical" ? "Critical" : "High";
        const message = risk === "critical"
          ? "Demo data: temperature and humidity are above the configured warning thresholds."
          : `Demo data: ${risk} is above the configured warning threshold.`;
        await Alert.findOneAndUpdate(
          { siloId: silo._id, message },
          { $set: { cycleId: cycle._id, category, message, acknowledgedAt: null, createdAt: now } },
          { upsert: true, new: true, setDefaultsOnInsert: true },
        );
        alertCount += 1;
      }
    }

    const demoDeviceIds = demoLocations.map((_, index) =>
      `GT-DEMO-${String(index + 1).padStart(2, "0")}`,
    );
    await Telemetry.deleteMany({
      deviceId: { $in: demoDeviceIds },
      messageId: /^graintwin-demo-/,
    });
    await Telemetry.insertMany(telemetryRecords);

    console.log(
      `Seeded ${demoLocations.length} demo silos, ${profiles.length} grain profiles, ${demoLocations.length} devices, ${demoLocations.length} active cycles, ${telemetryRecords.length} telemetry readings, and ${alertCount} open alerts.`,
    );
  } finally {
    await disconnectDatabase();
  }
}

void seedDemoData().catch((error: unknown) => {
  console.error("Demo data seeding failed", error);
  process.exitCode = 1;
});
