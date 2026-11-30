import axios, { AxiosError } from "axios";

const baseURL = import.meta.env.VITE_API_BASE_URL ?? "http://127.0.0.1:3000/api/v1";

export const api = axios.create({
  baseURL,
  headers: { "Content-Type": "application/json" },
});

export class ApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: string,
  ) {
    super(message);
    this.name = "ApiError";
  }
}

export function normalizeApiError(error: unknown): ApiError {
  if (!axios.isAxiosError(error)) {
    return new ApiError(error instanceof Error ? error.message : "An unexpected error occurred");
  }
  const response = error as AxiosError<{ error?: unknown }>;
  const bodyError = response.response?.data?.error;
  let detail = typeof bodyError === "string" ? bodyError : "";
  if (!detail && typeof bodyError === "object" && bodyError !== null) {
    const shape = bodyError as { formErrors?: unknown; fieldErrors?: Record<string, unknown> };
    const messages = [
      ...(Array.isArray(shape.formErrors) ? shape.formErrors : []),
      ...Object.values(shape.fieldErrors ?? {}).flatMap((value) => Array.isArray(value) ? value : []),
    ].filter((value): value is string => typeof value === "string");
    detail = messages.join(" ");
  }
  const message = detail
    || (response.response
      ? `Request failed (${response.response.status}).`
      : "The backend is unavailable. Check your connection and try again.");
  return new ApiError(message, response.response?.status, error.code);
}

export interface Pagination {
  page: number;
  limit: number;
  total: number;
}

export interface Paginated<T> {
  items: T[];
  pagination: Pagination;
}

export interface PaginationParams {
  page?: number;
  limit?: number;
}

export interface Silo {
  _id: string;
  name: string;
  location?: string;
  capacityKg?: number | null;
  active?: boolean;
}

export interface AlertItem {
  _id: string;
  siloId: string;
  cycleId: string;
  category: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  message: string;
  acknowledgedAt?: string | null;
  createdAt?: string;
}

export interface StorageCycle {
  _id: string;
  siloId: string;
  grainProfileId: string;
  startedAt: string;
  endedAt?: string | null;
  status: "active" | "closed";
}

export interface GrainProfile {
  _id: string;
  name: string;
  temperatureWarningC: number;
  humidityWarningPercent: number;
  grainMoistureWarningPercent?: number | null;
  sourceReferences?: string[];
  configurationVersion: string;
  validationStatus: "draft" | "validated";
}

export interface Device {
  _id: string;
  deviceId: string;
  name: string;
  siloId?: string | null;
  active: boolean;
  lastSeenAt?: string | null;
}

export interface Telemetry {
  _id?: string;
  deviceId: string;
  siloId: string;
  cycleId: string;
  messageId: string;
  timestamp: string;
  temperatureC: number;
  humidityPercent: number;
  probeTemperatureC?: number | null;
  mq135Raw: number;
  mq7Raw: number;
  sensorStatus?: { sht41: "ok" | "missing" | "fault"; ds18b20: "ok" | "missing" | "fault" };
  processing?: { status?: string };
}

export interface SecondaryAnalysis {
  _id: string;
  cycleId: string;
  deviceId: string;
  deterministicRiskResult: Record<string, unknown>;
  experimentalInterpretation?: Record<string, unknown> | null;
  reviewStatus: string;
  processingStatus: "completed" | "timeout" | "failed" | "skipped";
  timestamp: string;
}

export interface Forecast {
  _id: string;
  siloId: string;
  cycleId: string;
  metric: "temperatureC" | "humidityPercent";
  model: string;
  frequency: "H";
  horizon: number;
  sourceTimestamp: string;
  status: "pending" | "completed" | "disabled" | "insufficient_history" | "failed";
  values: Array<{ timestamp: string; value: number }>;
  experimental: true;
  riskAssessment?: { thresholdCrossed: boolean; threshold?: number; message: string } | null;
  errorCode?: string | null;
  createdAt: string;
}

export interface ForecastList {
  items: Forecast[];
  enabled: boolean;
  experimental: true;
  pagination: Pagination;
}

export interface HealthStatus {
  status: "ok" | "not_ready";
  service: string;
  dependencies?: { mongodb: string };
  timestamp: string;
}

export interface ActuatorState {
  fan: "on" | "off";
  buzzer: boolean;
  leds: { green: boolean; yellow: boolean; red: boolean };
}

export interface ActuatorCommand {
  commandId: string;
  deviceId: string;
  siloId: string;
  requestedBy?: string | null;
  mode: "manual" | "risk";
  riskCategory?: "Safe" | "Moderate" | "High" | "Critical" | "Insufficient Data";
  actuators: {
    fan?: "on" | "off";
    buzzer: boolean;
    leds: { green: boolean; yellow: boolean; red: boolean };
  };
  status: "queued" | "acknowledged" | "expired" | "failed";
  createdAt: string;
  expiresAt: string;
  acknowledgedAt?: string | null;
  acknowledgement?: Record<string, unknown> | null;
}

export interface TelemetryParams {
  siloId: string;
  cycleId?: string;
  deviceId?: string;
  limit?: number;
}

export interface AnalyticsSummary {
  siloId: string;
  cycleId?: string;
  telemetryCount: number;
  averageTemperatureC: number | null;
  averageHumidityPercent: number | null;
  averageProbeTemperatureC: number | null;
  activeCycles: number;
  alertCount: number;
  openAlerts: number;
  analysisCount: number;
  riskCounts: Record<string, number>;
  from?: string;
  to?: string;
}

export interface ReportQuery {
  siloId: string;
  cycleId?: string;
  from?: string;
  to?: string;
  page?: number;
  limit?: number;
}

export interface GrainTwinReport {
  generatedAt: string;
  filters: Omit<ReportQuery, "page" | "limit">;
  summary: AnalyticsSummary;
  telemetry: Paginated<Telemetry>;
  alerts: Paginated<AlertItem>;
  analyses: Paginated<SecondaryAnalysis>;
}

export interface DeviceInput {
  deviceId: string;
  name: string;
  siloId?: string | null;
  active?: boolean;
}

async function getPaginated<T>(path: string, params?: PaginationParams): Promise<Paginated<T>> {
  const { data } = await api.get<Paginated<T>>(path, { params });
  return data;
}

async function getAllPaginated<T>(path: string): Promise<Paginated<T>> {
  const firstPage = await getPaginated<T>(path, { page: 1, limit: 100 });
  const pageCount = Math.ceil(firstPage.pagination.total / firstPage.pagination.limit);
  if (pageCount <= 1) return firstPage;

  const remainingPages = await Promise.all(
    Array.from({ length: pageCount - 1 }, (_, index) =>
      getPaginated<T>(path, { page: index + 2, limit: firstPage.pagination.limit })),
  );
  return {
    items: firstPage.items.concat(...remainingPages.map((page) => page.items)),
    pagination: { page: 1, limit: firstPage.pagination.total, total: firstPage.pagination.total },
  };
}

export const getSilos = () => getAllPaginated<Silo>("/silos");
export const getSilosPage = (params: PaginationParams) => getPaginated<Silo>("/silos", params);
export const getAlerts = () => getAllPaginated<AlertItem>("/alerts");
export const getAlertsPage = (params: PaginationParams) => getPaginated<AlertItem>("/alerts", params);
export const getStorageCycles = () => getAllPaginated<StorageCycle>("/storage-cycles");
export const getStorageCyclesPage = (params: PaginationParams) => getPaginated<StorageCycle>("/storage-cycles", params);
export const getDevices = () => getAllPaginated<Device>("/devices");
export const getDevicesPage = (params: PaginationParams) => getPaginated<Device>("/devices", params);
export const getGrainProfiles = () => getAllPaginated<GrainProfile>("/grain-profiles");
export const getGrainProfilesPage = (params: PaginationParams) => getPaginated<GrainProfile>("/grain-profiles", params);

export async function getTelemetry(params: TelemetryParams): Promise<Paginated<Telemetry>> {
  const { data } = await api.get<Paginated<Telemetry>>("/telemetry", {
    params: { ...params, limit: params.limit ?? 200 },
  });
  return data;
}

export async function getSecondaryAnalysis(
  cycleId?: string,
  limit = 100,
): Promise<Paginated<SecondaryAnalysis>> {
  const { data } = await api.get<Paginated<SecondaryAnalysis>>("/secondary-analysis", {
    params: { ...(cycleId ? { cycleId } : {}), limit },
  });
  return data;
}

export async function getForecasts(cycleId?: string, limit = 20): Promise<ForecastList> {
  const { data } = await api.get<ForecastList>("/forecasts", {
    params: { ...(cycleId ? { cycleId } : {}), limit },
  });
  return data;
}

export async function getAnalyticsSummary(
  siloId: string,
  range: Pick<ReportQuery, "cycleId" | "from" | "to"> = {},
): Promise<AnalyticsSummary> {
  const { data } = await api.get<AnalyticsSummary>("/analytics/summary", { params: { siloId, ...range } });
  return data;
}

export async function getReport(query: ReportQuery): Promise<GrainTwinReport> {
  const { data } = await api.get<GrainTwinReport>("/reports", { params: query });
  return data;
}

export async function acknowledgeAlert(id: string): Promise<AlertItem> {
  const { data } = await api.post<AlertItem>(`/alerts/${encodeURIComponent(id)}/acknowledge`);
  return data;
}

export async function getAlert(id: string): Promise<AlertItem> {
  const { data } = await api.get<AlertItem>(`/alerts/${encodeURIComponent(id)}`);
  return data;
}

export async function getHealth(): Promise<HealthStatus> {
  const { data } = await api.get<HealthStatus>("/health/ready");
  return data;
}

export async function createSilo(input: { name: string; location?: string; capacityKg?: number | null; active?: boolean }): Promise<Silo> {
  const { data } = await api.post<Silo>("/silos", input);
  return data;
}

export async function updateSilo(id: string, input: Partial<{ name: string; location: string; capacityKg: number | null; active: boolean }>): Promise<Silo> {
  const { data } = await api.patch<Silo>(`/silos/${encodeURIComponent(id)}`, input);
  return data;
}

export async function deleteSilo(id: string): Promise<void> {
  await api.delete(`/silos/${encodeURIComponent(id)}`);
}

export async function createDevice(input: DeviceInput): Promise<Device> {
  const { data } = await api.post<Device>("/devices", input);
  return data;
}

export async function createActuatorCommand(input: {
  deviceId: string;
  mode: "manual";
  actuators: ActuatorState;
}): Promise<ActuatorCommand> {
  const { data } = await api.post<ActuatorCommand>("/actuator-commands", input);
  return data;
}

export async function getActuatorCommand(commandId: string): Promise<ActuatorCommand> {
  const { data } = await api.get<ActuatorCommand>(`/actuator-commands/${encodeURIComponent(commandId)}`);
  return data;
}

export async function updateDevice(id: string, input: Partial<Omit<DeviceInput, "deviceId">>): Promise<Device> {
  const { data } = await api.patch<Device>(`/devices/${encodeURIComponent(id)}`, input);
  return data;
}

export async function deleteDevice(id: string): Promise<void> {
  await api.delete(`/devices/${encodeURIComponent(id)}`);
}

export async function createStorageCycle(input: { siloId: string; grainProfileId: string; startedAt: string; status?: "active" | "closed"; endedAt?: string | null }): Promise<StorageCycle> {
  const { data } = await api.post<StorageCycle>("/storage-cycles", input);
  return data;
}

export async function updateStorageCycle(id: string, input: Partial<{ grainProfileId: string; startedAt: string; endedAt: string | null; status: "active" | "closed" }>): Promise<StorageCycle> {
  const { data } = await api.patch<StorageCycle>(`/storage-cycles/${encodeURIComponent(id)}`, input);
  return data;
}

export async function deleteStorageCycle(id: string): Promise<void> {
  await api.delete(`/storage-cycles/${encodeURIComponent(id)}`);
}

export async function createGrainProfile(input: { name: string; temperatureWarningC: number; humidityWarningPercent: number; grainMoistureWarningPercent?: number | null; sourceReferences: string[]; configurationVersion: string; validationStatus?: "draft" | "validated" }): Promise<GrainProfile> {
  const { data } = await api.post<GrainProfile>("/grain-profiles", input);
  return data;
}

export async function updateGrainProfile(id: string, input: Partial<{ name: string; temperatureWarningC: number; humidityWarningPercent: number; grainMoistureWarningPercent: number | null; sourceReferences: string[]; configurationVersion: string; validationStatus: "draft" | "validated" }>): Promise<GrainProfile> {
  const { data } = await api.patch<GrainProfile>(`/grain-profiles/${encodeURIComponent(id)}`, input);
  return data;
}

export async function deleteGrainProfile(id: string): Promise<void> {
  await api.delete(`/grain-profiles/${encodeURIComponent(id)}`);
}
