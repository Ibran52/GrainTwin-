import type { RequestHandler } from "express";
import {
  createDevice, deactivateDevice, getDevice, listDevices, updateDevice,
} from "../services/device.service.js";
import type { DeviceInput } from "../validators/device.js";
import { deviceListQuerySchema } from "../validators/device.js";

export const list: RequestHandler = async (request, response) => {
  const query = deviceListQuerySchema.parse(request.query);
  response.json(await listDevices(query));
};

export const get: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await getDevice(typeof id === "string" ? id : ""));
};

export const create: RequestHandler = async (request, response) => {
  response.status(201).json(await createDevice(request.body as DeviceInput));
};

export const update: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await updateDevice(typeof id === "string" ? id : "", request.body));
};

export const remove: RequestHandler = async (request, response) => {
  const id = request.params.id;
  response.json(await deactivateDevice(typeof id === "string" ? id : ""));
};
