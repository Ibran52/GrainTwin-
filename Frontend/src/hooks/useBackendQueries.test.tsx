import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { act, renderHook, waitFor } from "@testing-library/react";
import type { ReactNode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useTelemetryQuery } from "./useBackendQueries";
import { getTelemetry, type Paginated, type Telemetry } from "../services/api";

vi.mock("../services/api", () => ({
  getTelemetry: vi.fn(),
}));

const mockedGetTelemetry = vi.mocked(getTelemetry);

function createWrapper() {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });

  return function Wrapper({ children }: { children: ReactNode }) {
    return <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  };
}

const reading: Telemetry = {
  _id: "reading-1",
  deviceId: "device-1",
  siloId: "silo-1",
  cycleId: "cycle-1",
  messageId: "message-1",
  timestamp: "2026-01-01T12:00:00.000Z",
  temperatureC: 22.4,
  humidityPercent: 51,
  mq135Raw: 120,
  mq7Raw: 80,
};

function telemetryPage(items: Telemetry[]): Paginated<Telemetry> {
  return {
    items,
    pagination: { page: 1, limit: 200, total: items.length },
  };
}

describe("useTelemetryQuery", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("shows loading, then returns silo-scoped telemetry readings", async () => {
    let resolveRequest!: (page: Paginated<Telemetry>) => void;
    mockedGetTelemetry.mockImplementation(() => new Promise((resolve) => {
      resolveRequest = resolve;
    }));

    const { result } = renderHook(
      () => useTelemetryQuery({ siloId: "silo-1", cycleId: "cycle-1" }),
      { wrapper: createWrapper() },
    );

    expect(result.current.isLoading).toBe(true);
    expect(mockedGetTelemetry).toHaveBeenCalledWith({ siloId: "silo-1", cycleId: "cycle-1" });

    await act(async () => {
      resolveRequest(telemetryPage([reading]));
    });

    await waitFor(() => expect(result.current.data?.items).toEqual([reading]));
  });

  it("exposes backend errors without replacing them with empty telemetry", async () => {
    mockedGetTelemetry.mockRejectedValue(new Error("Telemetry is unavailable"));

    const { result } = renderHook(
      () => useTelemetryQuery({ siloId: "silo-1" }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isError).toBe(true));
    expect(result.current.error).toHaveProperty("message", "Telemetry is unavailable");
    expect(result.current.data).toBeUndefined();
  });

  it("represents a successful empty response as empty data", async () => {
    mockedGetTelemetry.mockResolvedValue(telemetryPage([]));

    const { result } = renderHook(
      () => useTelemetryQuery({ siloId: "silo-empty" }),
      { wrapper: createWrapper() },
    );

    await waitFor(() => expect(result.current.isSuccess).toBe(true));
    expect(result.current.data?.items).toEqual([]);
  });

  it("does not issue an unscoped telemetry request", () => {
    renderHook(() => useTelemetryQuery(), { wrapper: createWrapper() });

    expect(mockedGetTelemetry).not.toHaveBeenCalled();
  });
});
