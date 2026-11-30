import { useMutation, useQueries, useQuery } from "@tanstack/react-query";
import {
  acknowledgeAlert,
  getAlerts,
  getAnalyticsSummary,
  getDevices,
  getGrainProfiles,
  getHealth,
  getSecondaryAnalysis,
  getSilos,
  getStorageCycles,
  getTelemetry,
  type TelemetryParams,
} from "../services/api";

export const backendKeys = {
  silos: ["silos"] as const,
  alerts: ["alerts"] as const,
  cycles: ["cycles"] as const,
  devices: ["devices"] as const,
  profiles: ["profiles"] as const,
  telemetry: (params?: TelemetryParams) => ["telemetry", params ?? {}] as const,
  analysis: (cycleId?: string) => ["secondary-analysis", cycleId ?? "all"] as const,
  summary: (siloId: string, range?: { from?: string; to?: string }) => ["summary", siloId, range ?? {}] as const,
  health: ["health"] as const,
};

export function useSilosQuery() {
  return useQuery({ queryKey: backendKeys.silos, queryFn: () => getSilos() });
}

export function useAlertsQuery() {
  return useQuery({
    queryKey: backendKeys.alerts,
    queryFn: () => getAlerts(),
    refetchInterval: 30_000,
  });
}

export function useStorageCyclesQuery() {
  return useQuery({ queryKey: backendKeys.cycles, queryFn: () => getStorageCycles() });
}

export function useDevicesQuery() {
  return useQuery({ queryKey: backendKeys.devices, queryFn: () => getDevices() });
}

export function useGrainProfilesQuery() {
  return useQuery({ queryKey: backendKeys.profiles, queryFn: () => getGrainProfiles() });
}

export function useTelemetryQuery(params?: TelemetryParams) {
  return useQuery({
    queryKey: backendKeys.telemetry(params),
    queryFn: () => {
      if (!params) throw new Error("A silo is required to retrieve telemetry.");
      return getTelemetry(params);
    },
    enabled: Boolean(params?.siloId),
  });
}

export function useTelemetryBySiloQuery(siloIds: string[]) {
  const uniqueSiloIds = [...new Set(siloIds)];
  const queries = useQueries({
    queries: uniqueSiloIds.map((siloId) => ({
      queryKey: backendKeys.telemetry({ siloId }),
      queryFn: () => getTelemetry({ siloId }),
    })),
  });
  const items = queries
    .flatMap((query) => query.data?.items ?? [])
    .sort((left, right) => new Date(right.timestamp).getTime() - new Date(left.timestamp).getTime());
  return {
    data: {
      items,
      pagination: { page: 1, limit: items.length, total: items.length },
    },
    isLoading: queries.some((query) => query.isLoading),
    isError: queries.some((query) => query.isError),
    error: queries.find((query) => query.isError)?.error ?? null,
    refetch: () => Promise.all(queries.map((query) => query.refetch())),
  };
}

export function useSecondaryAnalysisQuery(cycleId?: string) {
  return useQuery({
    queryKey: backendKeys.analysis(cycleId),
    queryFn: () => getSecondaryAnalysis(cycleId),
    enabled: Boolean(cycleId),
  });
}

export function useAnalyticsSummaryQuery(siloId: string, range: { from?: string; to?: string } = {}) {
  return useQuery({
    queryKey: backendKeys.summary(siloId, range),
    queryFn: () => getAnalyticsSummary(siloId, range),
    enabled: Boolean(siloId),
  });
}

export function useHealthQuery() {
  return useQuery({ queryKey: backendKeys.health, queryFn: getHealth, refetchInterval: 30_000 });
}

export function useAcknowledgeAlertMutation() {
  return useMutation({ mutationFn: acknowledgeAlert });
}
