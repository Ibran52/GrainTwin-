import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import App from "./App";
import { useThemeStore } from "./stores/themeStore";
import type {
  AlertItem,
  Device,
  ForecastList,
  GrainProfile,
  HealthStatus,
  Paginated,
  SecondaryAnalysis,
  Silo,
  StorageCycle,
  Telemetry,
} from "./services/api";

const mocks = vi.hoisted(() => ({
  getAlerts: vi.fn(),
  getAnalyticsSummary: vi.fn(),
  getDevices: vi.fn(),
  getForecasts: vi.fn(),
  getGrainProfiles: vi.fn(),
  getHealth: vi.fn(),
  getSecondaryAnalysis: vi.fn(),
  getSilos: vi.fn(),
  getStorageCycles: vi.fn(),
  getTelemetry: vi.fn(),
  createActuatorCommand: vi.fn(),
  getActuatorCommand: vi.fn(),
  createDevice: vi.fn(),
  createGrainProfile: vi.fn(),
  createSilo: vi.fn(),
  createStorageCycle: vi.fn(),
  deleteDevice: vi.fn(),
  deleteGrainProfile: vi.fn(),
  deleteSilo: vi.fn(),
  deleteStorageCycle: vi.fn(),
  updateDevice: vi.fn(),
  updateGrainProfile: vi.fn(),
  updateSilo: vi.fn(),
  updateStorageCycle: vi.fn(),
}));

vi.mock("./services/api", async (importOriginal) => {
  const actual = await importOriginal<typeof import("./services/api")>();
  return { ...actual, ...mocks };
});

vi.mock("./hooks/useBackendRealtime", () => ({
  useBackendRealtime: () => ({ status: "disconnected", riskAssessment: null }),
}));

const emptyPage = <T,>(): Paginated<T> => ({
  items: [],
  pagination: { page: 1, limit: 100, total: 0 },
});

const siloA: Silo = { _id: "silo-a", name: "North Silo", active: true };
const siloB: Silo = { _id: "silo-b", name: "South Silo", active: true };
const deviceA: Device = {
  _id: "device-a",
  deviceId: "sensor-a",
  name: "North sensor",
  siloId: "silo-a",
  active: true,
};
const deviceB: Device = {
  _id: "device-b",
  deviceId: "sensor-b",
  name: "South sensor",
  siloId: "silo-b",
  active: true,
};
const cycleA: StorageCycle = {
  _id: "cycle-a",
  siloId: "silo-a",
  grainProfileId: "profile-a",
  startedAt: "2026-01-01T00:00:00.000Z",
  status: "active",
};
const cycleB: StorageCycle = {
  _id: "cycle-b",
  siloId: "silo-b",
  grainProfileId: "profile-b",
  startedAt: "2026-01-02T00:00:00.000Z",
  status: "active",
};
const analysis: SecondaryAnalysis = {
  _id: "analysis-a",
  cycleId: "cycle-a",
  deviceId: "sensor-a",
  deterministicRiskResult: { category: "High", reasons: ["High ambient temperature"] },
  reviewStatus: "pending",
  processingStatus: "completed",
  timestamp: new Date().toISOString(),
};
const telemetryA: Telemetry = {
  _id: "reading-a",
  deviceId: "sensor-a",
  siloId: "silo-a",
  cycleId: "cycle-a",
  messageId: "message-a",
  timestamp: new Date().toISOString(),
  temperatureC: 22.4,
  humidityPercent: 51,
  mq135Raw: 120,
  mq7Raw: 80,
};
const telemetryB: Telemetry = {
  ...telemetryA,
  _id: "reading-b",
  deviceId: "sensor-b",
  siloId: "silo-b",
  cycleId: "cycle-b",
  messageId: "message-b",
  temperatureC: 26.1,
};
const profileA: GrainProfile = {
  _id: "profile-a",
  name: "Wheat",
  temperatureWarningC: 27,
  humidityWarningPercent: 70,
  grainMoistureWarningPercent: 14,
  sourceReferences: [],
  configurationVersion: "1.0",
  validationStatus: "validated",
};
const profileB: GrainProfile = {
  ...profileA,
  _id: "profile-b",
  name: "Corn",
};

function renderApp(initialPath = "/") {
  const queryClient = new QueryClient({
    defaultOptions: { queries: { retry: false, gcTime: 0 } },
  });
  return render(
    <QueryClientProvider client={queryClient}>
      <MemoryRouter initialEntries={[initialPath]}>
        <App />
      </MemoryRouter>
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  vi.clearAllMocks();
  window.localStorage.clear();
  window.sessionStorage.clear();
  document.documentElement.dataset.theme = "";
  useThemeStore.setState({ theme: "dark" });

  mocks.getAlerts.mockResolvedValue(emptyPage<AlertItem>());
  mocks.getAnalyticsSummary.mockResolvedValue({
    siloId: "silo-a",
    telemetryCount: 0,
    activeCycles: 0,
    openAlerts: 0,
  });
  mocks.getDevices.mockResolvedValue(emptyPage<Device>());
  mocks.getForecasts.mockResolvedValue({
    items: [],
    enabled: false,
    experimental: true,
    pagination: { page: 1, limit: 20, total: 0 },
  } satisfies ForecastList);
  mocks.getGrainProfiles.mockResolvedValue(emptyPage<GrainProfile>());
  mocks.getHealth.mockResolvedValue({
    status: "ok",
    service: "backend",
    timestamp: new Date().toISOString(),
  } satisfies HealthStatus);
  mocks.getSecondaryAnalysis.mockResolvedValue(emptyPage<SecondaryAnalysis>());
  mocks.getSilos.mockResolvedValue(emptyPage<Silo>());
  mocks.getStorageCycles.mockResolvedValue(emptyPage<StorageCycle>());
  mocks.getTelemetry.mockResolvedValue(emptyPage<Telemetry>());
});

describe("application navigation", () => {
  it("opens a requested route without showing an authentication page", async () => {
    renderApp("/analytics");

    expect(screen.getByRole("link", { name: "Analytics" })).toHaveClass("active");
    expect(screen.queryByRole("heading", { name: "Sign in" })).not.toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Register" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Logout" })).not.toBeInTheDocument();
  });

  it("navigates every application route and switches theme", async () => {
    renderApp();

    expect(await screen.findByRole("heading", { name: "Storage Overview" })).toBeInTheDocument();

    const routes = [
      { label: "Live Monitoring", heading: "Live Monitoring" },
      { label: "Silos", heading: "Silos" },
      { label: "Storage Cycles", heading: "Storage Cycles" },
      { label: "Grain Profiles", heading: "Grain Profiles" },
      { label: "Alerts", heading: "Alert Center" },
      { label: "Devices", heading: "Devices" },
      { label: "Analytics", heading: "Analytics" },
      { label: "Reports", heading: "Reports" },
      { label: "Settings", heading: "Settings" },
    ];
    for (const route of routes) {
      fireEvent.click(screen.getByRole("link", { name: route.label }));
      expect(await screen.findByRole("heading", { name: route.heading, level: 1 }, { timeout: 10_000 })).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole("button", { name: "Toggle theme" }));
    await waitFor(() => expect(document.documentElement.dataset.theme).toBe("light"));
  });

  it("renders silo-scoped telemetry and the persisted risk assessment", async () => {
    const liveSilos = { items: [siloA, siloB], pagination: { page: 1, limit: 100, total: 2 } };
    const liveDevices = { items: [deviceA, deviceB], pagination: { page: 1, limit: 100, total: 2 } };
    const liveCycles = { items: [cycleA, cycleB], pagination: { page: 1, limit: 100, total: 2 } };
    mocks.getSilos.mockResolvedValue(liveSilos);
    mocks.getDevices.mockResolvedValue(liveDevices);
    mocks.getStorageCycles.mockResolvedValue(liveCycles);
    mocks.getTelemetry.mockImplementation(async ({ siloId }) =>
      siloId === "silo-b"
        ? { items: [telemetryB], pagination: { page: 1, limit: 200, total: 1 } }
        : { items: [telemetryA], pagination: { page: 1, limit: 200, total: 1 } });
    mocks.getSecondaryAnalysis.mockResolvedValue({
      items: [analysis],
      pagination: { page: 1, limit: 100, total: 1 },
    });
    renderApp("/live");

    expect(await screen.findByText("22.4")).toBeInTheDocument();
    expect(screen.getByText("Persisted secondary analysis")).toBeInTheDocument();

    const selectors = screen.getAllByRole("combobox");
    fireEvent.change(selectors[0], { target: { value: "silo-b" } });

    await waitFor(() => expect(mocks.getTelemetry).toHaveBeenCalledWith(
      expect.objectContaining({ siloId: "silo-b", deviceId: "sensor-b", cycleId: "cycle-b" }),
    ));
    expect(await screen.findByText("26.1")).toBeInTheDocument();
    expect(screen.queryByText("22.4")).not.toBeInTheDocument();
  });

  it("labels live filters and does not request unscoped analysis without a cycle", async () => {
    renderApp("/live");

    expect(await screen.findByRole("combobox", { name: "Select silo" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Select device" })).toHaveValue("");
    expect(screen.getByRole("combobox", { name: "Select storage cycle" })).toHaveValue("");
    expect(screen.getByText("Forecasting is currently unavailable.")).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Environmental Forecast" })).toBeInTheDocument();
    expect(mocks.getSecondaryAnalysis).not.toHaveBeenCalled();
  });

  it("filters actual profile records and blocks invalid profile submissions", async () => {
    mocks.getGrainProfiles.mockResolvedValue({
      items: [profileA, profileB],
      pagination: { page: 1, limit: 100, total: 2 },
    });
    renderApp("/grain");

    expect(await screen.findByRole("heading", { name: "Wheat" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Corn" })).toBeInTheDocument();
    fireEvent.change(screen.getByPlaceholderText("Search profiles"), { target: { value: "corn" } });
    expect(screen.getByRole("heading", { name: "Corn" })).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "Wheat" })).not.toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Create profile" }));
    fireEvent.click(screen.getByRole("button", { name: "Save" }));
    await waitFor(() => expect(mocks.createGrainProfile).not.toHaveBeenCalled());
    expect(mocks.createGrainProfile).not.toHaveBeenCalled();
  });

  it("registers devices without requiring or returning an authentication token", async () => {
    mocks.createDevice.mockResolvedValue(deviceA);

    renderApp("/devices");
    fireEvent.click(await screen.findByRole("button", { name: "Register device" }));
    fireEvent.change(screen.getByLabelText("Device ID"), { target: { value: "sensor-new" } });
    fireEvent.change(screen.getByLabelText("Device name"), { target: { value: "New sensor" } });
    fireEvent.click(screen.getByRole("button", { name: /^Register$/ }));

    await waitFor(() => expect(mocks.createDevice).toHaveBeenCalledWith({
      deviceId: "sensor-new",
      name: "New sensor",
      siloId: null,
      active: true,
    }));
    expect(screen.queryByText(/token/i)).not.toBeInTheDocument();
  });

  it("sends a manual fan, buzzer, and LED command for an assigned device", async () => {
    mocks.getDevices.mockResolvedValue({
      items: [deviceA],
      pagination: { page: 1, limit: 100, total: 1 },
    });
    mocks.getSilos.mockResolvedValue({
      items: [siloA],
      pagination: { page: 1, limit: 100, total: 1 },
    });
    mocks.createActuatorCommand.mockResolvedValue({
      commandId: "command-a",
      deviceId: "sensor-a",
      siloId: "silo-a",
      requestedBy: "user-1",
      mode: "manual",
      actuators: { fan: "on", buzzer: true, leds: { green: true, yellow: false, red: false } },
      status: "queued",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 10_000).toISOString(),
    });
    mocks.getActuatorCommand.mockResolvedValue({
      commandId: "command-a",
      deviceId: "sensor-a",
      siloId: "silo-a",
      requestedBy: "user-1",
      mode: "manual",
      actuators: { fan: "on", buzzer: true, leds: { green: true, yellow: false, red: false } },
      status: "acknowledged",
      createdAt: new Date().toISOString(),
      expiresAt: new Date(Date.now() + 10_000).toISOString(),
    });
    renderApp("/devices");

    fireEvent.change(await screen.findByLabelText("Fan"), { target: { value: "on" } });
    fireEvent.click(screen.getByLabelText("Buzzer"));
    fireEvent.click(screen.getByLabelText("Green LED"));
    fireEvent.click(screen.getByRole("button", { name: "Apply actuator state" }));

    await waitFor(() => expect(mocks.createActuatorCommand).toHaveBeenCalledWith({
      deviceId: "sensor-a",
      mode: "manual",
      actuators: { fan: "on", buzzer: true, leds: { green: true, yellow: false, red: false } },
    }));
    expect(await screen.findByRole("status")).toHaveTextContent("Last command: acknowledged");
  });
});
