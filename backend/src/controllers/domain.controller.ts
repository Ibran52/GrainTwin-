import type { RequestHandler } from "express";
import type { Server as SocketIoServer } from "socket.io";
import {
  acknowledgeAlert, createCycle, createGrainProfile, createSilo, deactivateSilo, deleteCycle,
  deleteGrainProfile, getAlert, getAnalyticsSummary, getTelemetry, listAlerts, listCycles,
  listGrainProfiles, listSecondaryAnalysis, listSilos, updateCycle, updateGrainProfile, updateSilo,
} from "../services/domain.service.js";
import { updateAlertAcknowledgementEvent } from "../services/analysis.service.js";
import {
  analysisQuerySchema, analyticsQuerySchema, cycleCreateSchema, cycleUpdateSchema,
  grainProfileSchema, grainProfileUpdateSchema, listQuerySchema, siloCreateSchema, siloUpdateSchema,
} from "../validators/domain.js";
import { telemetryQuerySchema } from "../validators/telemetry.js";
import type { z } from "zod";

type SiloCreate = z.infer<typeof siloCreateSchema>;
type SiloUpdate = z.infer<typeof siloUpdateSchema>;
type CycleCreate = z.infer<typeof cycleCreateSchema>;
type CycleUpdate = z.infer<typeof cycleUpdateSchema>;
type GrainCreate = z.infer<typeof grainProfileSchema>;
type GrainUpdate = z.infer<typeof grainProfileUpdateSchema>;

export const getSilos: RequestHandler = async (request, response) => {
  response.json(await listSilos(listQuerySchema.parse(request.query)));
};

export const postSilo: RequestHandler = async (request, response) => {
  response.status(201).json(await createSilo(request.body as SiloCreate));
};

export const patchSilo: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await updateSilo(typeof id === "string" ? id : "", request.body as SiloUpdate));
};

export const deleteSilo: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await deactivateSilo(typeof id === "string" ? id : ""));
};

export const getCycles: RequestHandler = async (request, response) => {
  response.json(await listCycles(listQuerySchema.parse(request.query)));
};

export const postCycle: RequestHandler = async (request, response) => {
  response.status(201).json(await createCycle(request.body as CycleCreate));
};

export const patchCycle: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await updateCycle(typeof id === "string" ? id : "", request.body as CycleUpdate));
};

export const deleteCycleHandler: RequestHandler = async (request, response) => {
  const id = request.params.id;
  await deleteCycle(typeof id === "string" ? id : "");
  response.status(204).end();
};

export const getGrainProfiles: RequestHandler = async (request, response) => {
  response.json(await listGrainProfiles(listQuerySchema.parse(request.query)));
};

export const postGrainProfile: RequestHandler = async (request, response) => {
  response.status(201).json(await createGrainProfile(request.body as GrainCreate));
};

export const patchGrainProfile: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await updateGrainProfile(typeof id === "string" ? id : "", request.body as GrainUpdate));
};

export const deleteGrainProfileHandler: RequestHandler = async (request, response) => {
  const id = request.params.id;
  await deleteGrainProfile(typeof id === "string" ? id : "");
  response.status(204).end();
};

export const getTelemetryHandler: RequestHandler = async (request, response) => {
  response.json(await getTelemetry(telemetryQuerySchema.parse(request.query)));
};

export const getAlerts: RequestHandler = async (request, response) => {
  response.json(await listAlerts(listQuerySchema.parse(request.query)));
};

export const getAlertById: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await getAlert(typeof id === "string" ? id : ""));
};

export const acknowledgeAlertHandler: RequestHandler = async (request, response) => {
  const id = request.params.id;
  const alert = await acknowledgeAlert(typeof id === "string" ? id : "");
  const io = request.app.get("io") as SocketIoServer | undefined;
  if (io) await updateAlertAcknowledgementEvent(String(alert._id), io);
  response.json(alert);
};

export const getSummary: RequestHandler = async (request, response) => {
  response.json(await getAnalyticsSummary(analyticsQuerySchema.parse(request.query)));
};

export const getSecondaryAnalysis: RequestHandler = async (request, response) => {
  response.json(await listSecondaryAnalysis(analysisQuerySchema.parse(request.query)));
};
