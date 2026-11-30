import { z } from "zod";

const finiteReading = z.number().finite();
const rawAdc = z.number().int().min(0).max(65535);
const objectIdSchema = z.string().regex(/^[a-f\d]{24}$/i);

export const telemetrySchema = z.object({
  type: z.literal("telemetry").default("telemetry"),
  deviceId: z.string().trim().min(1).max(120),
  siloId: objectIdSchema,
  cycleId: objectIdSchema,
  messageId: z.string().trim().min(1).max(128),
  timestamp: z.string().datetime({ offset: true }),
  temperatureC: finiteReading.min(-80).max(150),
  humidityPercent: finiteReading.min(0).max(100),
  probeTemperatureC: finiteReading.min(-80).max(150).nullable().optional(),
  mq135Raw: rawAdc,
  mq7Raw: rawAdc,
  sensorStatus: z.object({
    sht41: z.enum(["ok", "missing", "fault"]),
    ds18b20: z.enum(["ok", "missing", "fault"]),
  }),
  firmwareVersion: z.string().max(80).optional(),
  deviceStatus: z.string().max(80).optional(),
  fanState: z.enum(["on", "off"]).optional(),
  fanMode: z.enum(["auto", "manual"]).optional(),
  leds: z.object({ green: z.boolean(), yellow: z.boolean(), red: z.boolean() }).optional(),
  buzzerState: z.boolean().optional(),
  externalTemperatureC: finiteReading.min(-80).max(150).nullable().optional(),
  externalHumidityPercent: finiteReading.min(0).max(100).nullable().optional(),
}).strict();

export const telemetryQuerySchema = z.object({
  siloId: objectIdSchema,
  cycleId: objectIdSchema.optional(),
  deviceId: z.string().trim().min(1).max(120).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(200),
});

export type TelemetryInput = z.infer<typeof telemetrySchema>;
