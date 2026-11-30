import { z } from "zod";

export const actuatorCommandSchema = z.object({
  deviceId: z.string().trim().min(1).max(120),
  mode: z.enum(["manual", "auto"]),
  actuators: z.object({
    fan: z.enum(["on", "off"]).optional(),
    buzzer: z.boolean().optional(),
    leds: z.object({
      green: z.boolean(),
      yellow: z.boolean(),
      red: z.boolean(),
    }).optional(),
  }).optional(),
  ttlMs: z.number().int().min(1000).max(300000).optional(),
}).strict().refine(
  (value) => value.mode === "auto"
    || Boolean(value.actuators?.fan && value.actuators.buzzer !== undefined && value.actuators.leds),
  { message: "Manual commands must specify fan, buzzer, and all three LED states", path: ["actuators"] },
);

export const actuatorAckSchema = z.object({
  type: z.literal("actuator:acknowledgement"),
  commandId: z.string().uuid(),
  accepted: z.boolean(),
  appliedAt: z.string().datetime({ offset: true }).optional(),
  state: z.object({
    fan: z.enum(["on", "off"]),
    buzzer: z.boolean(),
    leds: z.object({ green: z.boolean(), yellow: z.boolean(), red: z.boolean() }),
  }).optional(),
  error: z.string().max(300).optional(),
}).strict();
