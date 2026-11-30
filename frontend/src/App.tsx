import { lazy, Suspense, useEffect, useMemo, useState } from "react";
import { NavLink, Route, Routes, useNavigate } from "react-router-dom";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { z } from "zod";
import { toast } from "sonner";
import {
  AlertTriangle, Bell, Box, Download, Gauge,
  LayoutDashboard, Leaf, Menu, Moon, Settings, ShieldCheck,
  Thermometer, Warehouse, X, Activity, Radio, Package,
  FileText, Cpu, ChevronLeft, ChevronRight,
} from "lucide-react";
import {
  createDevice, createGrainProfile, createSilo, createStorageCycle,
  createActuatorCommand, getActuatorCommand,
  getForecasts,
  deleteDevice, deleteGrainProfile, deleteSilo, deleteStorageCycle,
  getDevices, getGrainProfiles,
  getSilos, getStorageCycles,
  normalizeApiError,
  updateDevice, updateGrainProfile, updateSilo, updateStorageCycle,
  type Device, type Silo, type StorageCycle,
  type ActuatorState, type AlertItem, type Telemetry,
} from "./services/api";
import { useThemeStore } from "./stores/themeStore";
import {
  useAcknowledgeAlertMutation, useAlertsQuery, useDevicesQuery, useGrainProfilesQuery,
  useHealthQuery, useSecondaryAnalysisQuery, useSilosQuery, useStorageCyclesQuery,
  useTelemetryBySiloQuery, useTelemetryQuery,
} from "./hooks/useBackendQueries";
import { useBackendRealtime } from "./hooks/useBackendRealtime";
import { MetricCard } from "./components/MetricCard";
import { EmptyState } from "./components/EmptyState";
import { formatDate, formatDateTimeLocal, useCurrentTime } from "./utils/presentation";

const DashboardTrendChart = lazy(() => import("./components/TelemetryCharts")
  .then((module) => ({ default: module.DashboardTrendChart })));
const RiskDistributionChart = lazy(() => import("./components/TelemetryCharts")
  .then((module) => ({ default: module.RiskDistributionChart })));
const LiveTrendChart = lazy(() => import("./components/TelemetryCharts")
  .then((module) => ({ default: module.LiveTrendChart })));
const AnalyticsPage = lazy(() => import("./pages/AnalyticsPage"));
const ReportsPage = lazy(() => import("./pages/ReportsPage"));

function Brand({ compact = false }: { compact?: boolean }) {
  return (
    <div className="brand">
      <img src="/logo.png" alt="GrainTwin leaf logo" />
      {!compact && <div><strong>GrainTwin</strong><span>Smart Storage</span></div>}
    </div>
  );
}

function Sidebar({ open, close, collapsed, onCollapse }: { open: boolean; close: () => void; collapsed: boolean; onCollapse: () => void }) {
  const alerts = useAlertsQuery();
  const health = useHealthQuery();
  const openCount = alerts.data?.items.filter((item) => !item.acknowledgedAt).length ?? 0;
  const links = [
    { to: "/", label: "Dashboard", icon: LayoutDashboard },
    { to: "/live", label: "Live Monitoring", icon: Radio },
    { to: "/silos", label: "Silos", icon: Warehouse },
    { to: "/storage-cycles", label: "Storage Cycles", icon: Package },
    { to: "/grain", label: "Grain Profiles", icon: Leaf },
    { to: "/alerts", label: "Alerts", icon: Bell },
    { to: "/devices", label: "Devices", icon: Cpu },
    { to: "/analytics", label: "Analytics", icon: Gauge },
    { to: "/reports", label: "Reports", icon: FileText },
    { to: "/settings", label: "Settings", icon: Settings },
  ];
  return (
    <>
      {open && <button className="sidebar-backdrop" aria-label="Close menu" onClick={close} />}
      <aside className={`sidebar ${open ? "open" : ""} ${collapsed ? "collapsed" : ""}`}>
        <div className="sidebar-head"><Brand compact={collapsed} /><button className="icon-button mobile-close" onClick={close} aria-label="Close menu"><X size={19} /></button></div>
        <nav className="side-nav">
          {!collapsed && <span className="nav-label">Workspace</span>}
          {links.map(({ to, label, icon: Icon }) => (
            <NavLink key={to} to={to} end={to === "/"} onClick={close} className={({ isActive }) => `nav-item ${isActive ? "active" : ""}`}>
              <Icon size={18} /><span>{label}</span>{to === "/alerts" && openCount > 0 && <b className="nav-badge">{openCount}</b>}
            </NavLink>
          ))}
        </nav>
        <button className="sidebar-collapse" onClick={onCollapse} aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}>
          {collapsed ? <ChevronRight size={16} /> : <ChevronLeft size={16} />} {!collapsed && "Collapse"}
        </button>
        <div className="connection-state"><i className={health.data?.status === "ok" ? "online" : "offline"} /><span>{health.isLoading ? "Checking connection" : health.data?.status === "ok" ? "System connected" : "Connection issue"}</span></div>
        {!collapsed && <div className="app-version">GrainTwin v1.0.0</div>}
      </aside>
    </>
  );
}

function Header({ onMenu }: { onMenu: () => void }) {
  const navigate = useNavigate();
  const theme = useThemeStore((state) => state.theme);
  const toggleTheme = useThemeStore((state) => state.toggleTheme);
  const alerts = useAlertsQuery();
  const health = useHealthQuery();
  const [notificationsOpen, setNotificationsOpen] = useState(false);
  const openAlerts = alerts.data?.items.filter((item) => !item.acknowledgedAt) ?? [];
  useEffect(() => { document.documentElement.dataset.theme = theme; }, [theme]);
  const descriptionByPath: Record<string, { title: string; description: string }> = {
    "/": { title: "Dashboard", description: "Storage monitoring overview" },
    "/live": { title: "Live Monitoring", description: "Real-time sensor and device data" },
    "/silos": { title: "Silos", description: "Configured storage locations" },
    "/storage-cycles": { title: "Storage Cycles", description: "Active and historical grain cycles" },
    "/grain": { title: "Grain Profiles", description: "Crop-specific warning configuration" },
    "/alerts": { title: "Alerts", description: "Storage and system risk notifications" },
    "/devices": { title: "Devices", description: "Registered telemetry devices" },
    "/analytics": { title: "Analytics", description: "Latest records only; date ranges are applied locally" },
    "/reports": { title: "Reports", description: "Latest backend records; full historical date queries are unavailable" },
    "/settings": { title: "Settings", description: "Workspace preferences" },
  };
  const page = descriptionByPath[window.location.pathname] ?? descriptionByPath["/"];
  return (
    <header className="topbar">
      <button className="icon-button menu-button" onClick={onMenu} aria-label="Open menu"><Menu size={20} /></button>
      <div className="page-context"><h2>{page.title}</h2><p>{page.description}</p></div>
      <div className="live-status"><i className={health.data?.status === "ok" ? "online" : "offline"} /><span>{health.isLoading ? "Checking" : health.data?.status === "ok" ? "Connected" : "Issue"}{health.data?.timestamp ? ` · ${formatDate(health.data.timestamp)}` : ""}</span></div>
      <div className="top-actions">
        <button className="icon-button" onClick={toggleTheme} aria-label="Toggle theme"><Moon size={18} /></button>
        <div className="header-dropdown">
          <button className="icon-button notification" onClick={() => setNotificationsOpen((value) => !value)} aria-label="Notifications"><Bell size={18} />{openAlerts.length > 0 && <i />}</button>
          {notificationsOpen && <div className="dropdown-panel notification-panel"><div className="dropdown-title"><strong>Notifications</strong><span>{openAlerts.length}</span></div>{openAlerts.length ? openAlerts.slice(0, 5).map((alert) => <button key={alert._id} onClick={() => { setNotificationsOpen(false); navigate("/alerts"); }}><AlertTriangle size={15} /><span><b>{alert.category}</b><small>{alert.message}</small></span></button>) : <p className="dropdown-empty">No open notifications</p>}</div>}
        </div>
      </div>
    </header>
  );
}

function Overview() {
  const silosQuery = useSilosQuery();
  const alertsQuery = useAlertsQuery();
  const cyclesQuery = useStorageCyclesQuery();
  const profilesQuery = useGrainProfilesQuery();
  const devicesQuery = useDevicesQuery();
  const healthQuery = useHealthQuery();
  const silos = silosQuery.data?.items ?? [];
  const telemetryQuery = useTelemetryBySiloQuery(silos.map((silo) => silo._id));
  useBackendRealtime({ siloIds: silos.map((silo) => silo._id) });
  const telemetry = useMemo(() => telemetryQuery.data?.items ?? [], [telemetryQuery.data?.items]);
  const alerts = alertsQuery.data?.items.filter((item) => !item.acknowledgedAt) ?? [];
  const cycles = cyclesQuery.data?.items ?? [];
  const profiles = profilesQuery.data?.items ?? [];
  const now = useCurrentTime();

  const latestBySilo = useMemo(() => {
    const map = new Map<string, Telemetry>();
    telemetry.forEach((item) => { if (!map.has(item.siloId)) map.set(item.siloId, item); });
    return map;
  }, [telemetry]);
  const latestByDevice = useMemo(() => {
    const map = new Map<string, Telemetry>();
    telemetry.forEach((item) => { if (!map.has(item.deviceId)) map.set(item.deviceId, item); });
    return map;
  }, [telemetry]);
  const connectedDeviceCount = (devicesQuery.data?.items ?? []).filter((device) => {
    const reading = latestByDevice.get(device.deviceId);
    const timestamp = reading ? new Date(reading.timestamp).getTime() : Number.NaN;
    return device.active && Number.isFinite(timestamp) && now - timestamp <= 10 * 60 * 1000;
  }).length;


  const trendData = [...telemetry].reverse().slice(-24).map((item) => ({
    time: new Date(item.timestamp).toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" }),
    temp: item.temperatureC,
    humidity: item.humidityPercent,
  }));

  const riskCounts = new Map<string, number>();
  alerts.forEach((item) => riskCounts.set(item.category, (riskCounts.get(item.category) ?? 0) + 1));
  const riskMix = ["Safe", "Moderate", "High", "Critical", "Insufficient Data"].flatMap((name) => {
    const value = riskCounts.get(name) ?? 0;
    return value ? [{ name, value }] : [];
  });

  const exportReport = async () => {
    const { unparse } = await import("papaparse");
    const rows = silos.map((silo) => {
      const reading = latestBySilo.get(silo._id);
      return {
        silo: silo.name,
        location: silo.location ?? "",
        temperatureC: reading?.temperatureC ?? "",
        humidityPercent: reading?.humidityPercent ?? "",
        timestamp: reading?.timestamp ?? "",
      };
    });
    const blob = new Blob([unparse(rows)], { type: "text/csv;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `graintwin-${new Date().toISOString().slice(0, 10)}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("CSV report exported");
  };

  const exportPdf = async () => {
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF();
    pdf.setFontSize(16);
    pdf.text("GrainTwin Storage Report", 14, 18);
    pdf.setFontSize(10);
    pdf.text(`Generated ${new Date().toLocaleString()}`, 14, 26);
    let y = 38;
    silos.forEach((silo) => {
      const reading = latestBySilo.get(silo._id);
      pdf.text(
        `${silo.name} | Temperature: ${reading ? `${reading.temperatureC} C` : "—"} | Humidity: ${reading ? `${reading.humidityPercent}%` : "—"} | Location: ${silo.location || "Not set"}`,
        14,
        y,
      );
      y += 8;
      if (y > 280) {
        pdf.addPage();
        y = 18;
      }
    });
    pdf.save(`graintwin-${new Date().toISOString().slice(0, 10)}.pdf`);
    toast.success("PDF report exported");
  };

  const isLoading = silosQuery.isLoading || telemetryQuery.isLoading || alertsQuery.isLoading
    || cyclesQuery.isLoading || profilesQuery.isLoading || devicesQuery.isLoading;
  const hasCoreError = silosQuery.isError || telemetryQuery.isError || alertsQuery.isError
    || cyclesQuery.isError || profilesQuery.isError || devicesQuery.isError;

  return (
    <main className="content">
      <div className="page-heading">
        <div><p>{new Date().toLocaleDateString(undefined, { weekday: "long", day: "numeric", month: "long" })}</p><h1>Storage Overview</h1></div>
        <div className="report-actions">
          <button className="secondary-button" onClick={exportPdf} disabled={isLoading || !silos.length}>PDF</button>
          <button className="primary-button" onClick={exportReport} disabled={isLoading || !silos.length}><Download size={16} /> CSV</button>
        </div>
      </div>

      {isLoading ? <EmptyState text="Loading live storage data..." /> : hasCoreError ? (
        <article className="panel simple-page" role="alert">
          <AlertTriangle /><h2>Dashboard data is unavailable</h2>
          <p>{normalizeApiError(silosQuery.error ?? telemetryQuery.error ?? alertsQuery.error ?? cyclesQuery.error ?? profilesQuery.error ?? devicesQuery.error).message}</p>
          <button className="secondary-button" onClick={() => {
            void Promise.all([
              silosQuery.refetch(), telemetryQuery.refetch(), alertsQuery.refetch(),
              cyclesQuery.refetch(), profilesQuery.refetch(), devicesQuery.refetch(),
            ]);
          }}>Retry</button>
        </article>
      ) : (
        <>
          <section className="metrics-grid">
            <MetricCard to="/silos" title="Active Silos" value={String(silos.filter((item) => item.active).length)} detail={`${silos.length} configured`} icon={Warehouse} tone="green" />
            <MetricCard to="/storage-cycles" title="Ongoing Storage Cycles" value={cyclesQuery.isError ? "Unavailable" : String(cycles.filter((item) => item.status === "active").length)} detail={cyclesQuery.isError ? "Cycle data could not be loaded" : `${cycles.length} total cycles`} icon={Box} tone="blue" />
            <MetricCard to="/grain" title="Grain Types" value={profilesQuery.isError ? "Unavailable" : String(profiles.length)} detail={profilesQuery.isError ? "Profile data could not be loaded" : `${profiles.filter((item) => item.validationStatus === "validated").length} validated`} icon={Leaf} tone="green" />
            <MetricCard to="/devices" title="Connected Devices" value={devicesQuery.isError ? "Unavailable" : String(connectedDeviceCount)} detail={devicesQuery.isError ? "Device data could not be loaded" : "Active devices with telemetry in the last 10 minutes"} icon={Cpu} tone="blue" />
            <MetricCard to="/settings" title="System Health" value={healthQuery.isLoading ? "Checking" : healthQuery.data?.status === "ok" ? "Healthy" : "Issue"} detail={healthQuery.data?.dependencies ? `MongoDB ${healthQuery.data.dependencies.mongodb}` : "Health endpoint unavailable"} icon={ShieldCheck} tone="green" />
          </section>

          <section className="dashboard-grid">
            <article className="panel trend-panel">
              <div className="panel-head"><div><h2>Environmental Trends</h2><p>Latest telemetry</p></div></div>
              {trendData.length ? (
                <div className="chart-wrap"><Suspense fallback={<div role="status">Loading chart...</div>}><DashboardTrendChart data={trendData} /></Suspense></div>
              ) : <EmptyState text="No telemetry received yet." />}
            </article>

            <article className="panel risk-panel">
              <div className="panel-head"><div><h2>Alert Distribution</h2><p>Open alerts</p></div></div>
              {riskMix.length ? (
                <Suspense fallback={<div role="status">Loading chart...</div>}><RiskDistributionChart data={riskMix} openAlertCount={alerts.length} /></Suspense>
              ) : <EmptyState text="No open alerts." />}
            </article>

            <article className="panel silo-panel">
              <div className="panel-head"><div><h2>Silo Status</h2><p>Live environmental readings</p></div></div>
              {silos.length ? (
                <div className="silo-table">
                  <div className="table-row table-header"><span>Silo</span><span>Temperature</span><span>Humidity</span><span>Cycle</span><span>Last seen</span></div>
                  {silos.map((silo) => {
                    const reading = latestBySilo.get(silo._id);
                    const activeCycle = cycles.find((cycle) => cycle.siloId === silo._id && cycle.status === "active");
                    const profile = profiles.find((item) => item._id === activeCycle?.grainProfileId);
                    return (
                      <div className="table-row" key={silo._id}>
                        <div className="silo-name"><div className="silo-icon"><Warehouse size={17} /></div><div><strong>{silo.name}</strong><span>{silo.location || "No location"}</span></div></div>
                        <strong>{reading ? `${reading.temperatureC}°C` : "—"}</strong>
                        <strong>{reading ? `${reading.humidityPercent}%` : "—"}</strong>
                        <strong>{profile?.name ?? (activeCycle ? "Unknown profile" : "No active cycle")}</strong>
                        <strong>{formatDate(reading?.timestamp)}</strong>
                      </div>
                    );
                  })}
                </div>
              ) : <EmptyState text="No silos configured." />}
            </article>

            <article className="panel alerts-panel">
              <div className="panel-head"><div><h2>Recent Alerts</h2><p>Requires attention</p></div></div>
              {alerts.length ? (
                <div className="alert-list">{alerts.slice(0, 8).map((alert) => (
                  <AlertRow key={alert._id} alert={alert} />
                ))}</div>
              ) : <EmptyState text="No open alerts." />}
            </article>
          </section>
        </>
      )}
    </main>
  );
}

function AlertRow({ alert }: { alert: AlertItem }) {
  const queryClient = useQueryClient();
  const mutation = useAcknowledgeAlertMutation();
  return (
    <div className="alert-item">
      <div className="alert-icon high"><AlertTriangle size={16} /></div>
      <div><strong>{alert.category}</strong><span>{alert.message}</span></div>
      <button className="text-button" onClick={() => mutation.mutate(alert._id, {
        onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["alerts"] }); toast.success("Alert acknowledged"); },
        onError: (error) => toast.error(normalizeApiError(error).message),
      })} disabled={mutation.isPending}>Acknowledge</button>
    </div>
  );
}

function SilosPage() {
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const devices = useQuery({ queryKey: ["devices"], queryFn: getDevices });
  const cycles = useQuery({ queryKey: ["cycles"], queryFn: getStorageCycles });
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: getGrainProfiles });
  const [selectedSilo, setSelectedSilo] = useState("");
  const [editing, setEditing] = useState<"create" | string | null>(null);
  const [search, setSearch] = useState("");
  const [activeOnly, setActiveOnly] = useState("all");
  const [page, setPage] = useState(1);
  const queryClient = useQueryClient();
  const siloItems = silos.data?.items ?? [];
  const telemetry = useTelemetryBySiloQuery(siloItems.map((silo) => silo._id));
  const latest = useMemo(() => {
    const map = new Map<string, Telemetry>();
    telemetry.data?.items.forEach((item) => { if (!map.has(item.siloId)) map.set(item.siloId, item); });
    return map;
  }, [telemetry.data]);
  const effectiveIndex = Math.max(0, siloItems.findIndex((silo) => silo._id === selectedSilo));
  const selected = siloItems[effectiveIndex];
  const cycle = cycles.data?.items.find((item) => item.siloId === (selected?._id ?? "") && item.status === "active");
  const profile = profiles.data?.items.find((item) => item._id === cycle?.grainProfileId);
  const moveSilo = (offset: number) => {
    if (!siloItems.length) return;
    const next = (effectiveIndex + offset + siloItems.length) % siloItems.length;
    setSelectedSilo(siloItems[next]._id);
  };
  const filtered = siloItems.filter((silo) => {
    const matchesSearch = `${silo.name} ${silo.location ?? ""} ${silo._id}`.toLowerCase().includes(search.toLowerCase());
    const matchesStatus = activeOnly === "all" || (activeOnly === "active" ? silo.active !== false : silo.active === false);
    return matchesSearch && matchesStatus;
  });
  const pageSize = 6;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const mutateSilo = async (id: string, input: Partial<{ name: string; location: string; capacityKg: number | null; active: boolean }>) => {
    try {
      await updateSilo(id, input);
      await queryClient.invalidateQueries({ queryKey: ["silos"] });
      toast.success("Silo updated");
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return (
    <main className="content"><div className="page-heading"><div><p>Storage infrastructure</p><h1>Silos</h1></div><button className="primary-button" onClick={() => setEditing("create")}>Create silo</button></div>
      <div className="filter-row management-filters"><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search silos" /><select value={activeOnly} onChange={(event) => { setActiveOnly(event.target.value); setPage(1); }}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
      {siloItems.length > 0 && <div className="filter-row silo-selector"><button className="icon-button" onClick={() => moveSilo(-1)} aria-label="Previous silo"><ChevronLeft size={16}/></button><select value={selected?._id ?? ""} onChange={(event) => setSelectedSilo(event.target.value)}>{siloItems.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}</select><button className="icon-button" onClick={() => moveSilo(1)} aria-label="Next silo"><ChevronRight size={16}/></button></div>}
      {(devices.isError || cycles.isError || profiles.isError || telemetry.isError) && <div className="error-notice" role="alert">Some silo details could not be loaded: {normalizeApiError(devices.error ?? cycles.error ?? profiles.error ?? telemetry.error).message}<button className="text-button" onClick={() => void Promise.all([devices.refetch(), cycles.refetch(), profiles.refetch(), telemetry.refetch()])}>Retry</button></div>}
      {selected ? <article className="panel silo-detail"><div className="panel-head"><div><h2>{selected.name}</h2><p>{selected._id}</p></div><span className={`status-pill ${selected.active ? "online" : "offline"}`}>{selected.active ? "Active" : "Inactive"}</span></div><div className="resource-facts"><span>Grain type<strong>{profile?.name ?? "Not assigned"}</strong></span><span>Active cycle<strong>{cycle ? formatDate(cycle.startedAt) : "No active cycle"}</strong></span><span>Capacity<strong>{selected.capacityKg == null ? "Not configured" : `${selected.capacityKg} kg`}</strong></span><span>Location<strong>{selected.location || "Not set"}</strong></span><span>Occupancy<strong>Not measured</strong></span><span>Status<strong>{selected.active ? "Active" : "Inactive"}</strong></span></div></article> : null}
      {silos.isLoading ? <div className="panel empty-state">Loading silos...</div> : silos.isError ? <div className="panel empty-state" role="alert">Unable to load silos. <button className="text-button" onClick={() => void silos.refetch()}>Retry</button></div> : paged.length ? <section className="resource-grid">{paged.map((silo) => {
        const reading = latest.get(silo._id);
        const siloDevices = devices.data?.items.filter((device) => device.siloId === silo._id) ?? [];
        return <article className="panel resource-card" key={silo._id}><div className="resource-icon"><Warehouse /></div><h2>{silo.name}</h2><p>{silo.location || "No location"} · {silo._id}</p><div className="resource-facts"><span>Temperature<strong>{reading ? `${reading.temperatureC}°C` : "—"}</strong></span><span>Humidity<strong>{reading ? `${reading.humidityPercent}%` : "—"}</strong></span><span>Devices<strong>{siloDevices.length}</strong></span></div><div className="card-actions"><button className="text-button" onClick={() => setEditing(silo._id)}>Edit</button><button className="text-button" onClick={() => void mutateSilo(silo._id, { active: silo.active === false })}>{silo.active === false ? "Activate" : "Deactivate"}</button><button className="text-button danger" onClick={() => { if (window.confirm(`Delete ${silo.name}?`)) void deleteSilo(silo._id).then(() => queryClient.invalidateQueries({ queryKey: ["silos"] })).catch((error: unknown) => toast.error(normalizeApiError(error).message)); }}>Delete</button></div></article>;
      })}</section> : <article className="panel simple-page"><Warehouse /><h2>No silos match</h2></article>}
      {filtered.length > pageSize && <div className="pagination"><button className="icon-button" disabled={page === 1} onClick={() => setPage((value) => value - 1)}><ChevronLeft size={16}/></button><span>{page} / {Math.ceil(filtered.length / pageSize)}</span><button className="icon-button" disabled={page * pageSize >= filtered.length} onClick={() => setPage((value) => value + 1)}><ChevronRight size={16}/></button></div>}
      {editing && <SiloForm mode={editing} silo={editing === "create" ? undefined : siloItems.find((item) => item._id === editing)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: ["silos"] }); }} />}
    </main>
  );
}

const siloSchema = z.object({
  name: z.string().trim().min(1, "Silo name is required"),
  location: z.string().trim(),
  capacityKg: z.coerce.number().min(0, "Capacity cannot be negative").optional(),
  active: z.boolean(),
});
type SiloValues = z.infer<typeof siloSchema>;

function SiloForm({ mode, silo, onClose, onSaved }: { mode: "create" | string; silo?: Silo; onClose: () => void; onSaved: () => void }) {
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<SiloValues>({
    defaultValues: {
      name: silo?.name ?? "",
      location: silo?.location ?? "",
      capacityKg: silo?.capacityKg ?? undefined,
      active: silo?.active !== false,
    },
  });
  const submit = async (values: SiloValues) => {
    const parsed = siloSchema.safeParse(values);
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? "Invalid silo"); return; }
    try {
      if (mode === "create") await createSilo(parsed.data);
      else await updateSilo(mode, parsed.data);
      toast.success(mode === "create" ? "Silo created" : "Silo updated");
      onSaved();
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>{mode === "create" ? "Create silo" : "Edit silo"}</h2><p>Storage infrastructure</p></div><button className="icon-button" onClick={onClose}><X size={16}/></button></div><form className="management-form" onSubmit={handleSubmit((values) => void submit(values))}><label>Silo name<input {...register("name")} /></label>{errors.name && <p className="form-error">{errors.name.message}</p>}<label>Location<input {...register("location")} /></label><label>Capacity (kg)<input type="number" step="1" {...register("capacityKg")} /></label>{errors.capacityKg && <p className="form-error">{errors.capacityKg.message}</p>}<label className="checkbox-label"><input type="checkbox" {...register("active")} />Active</label><div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={isSubmitting}>Save</button></div></form></article></div>;
}

function LiveMonitoringPage() {
  const silos = useSilosQuery();
  const devices = useDevicesQuery();
  const cycles = useStorageCyclesQuery();
  const [selectedSilo, setSelectedSilo] = useState("");
  const [selectedDevice, setSelectedDevice] = useState("");
  const [selectedCycle, setSelectedCycle] = useState("");
  const [range, setRange] = useState("24h");
  const now = useCurrentTime();
  const [customStart, setCustomStart] = useState("");
  const [customEnd, setCustomEnd] = useState("");
  const siloItems = silos.data?.items ?? [];
  const effectiveSilo = siloItems.some((silo) => silo._id === selectedSilo)
    ? selectedSilo
    : siloItems[0]?._id || "";
  const siloDevices = devices.data?.items.filter((device) => device.siloId === effectiveSilo) ?? [];
  const effectiveDevice = siloDevices.some((device) => device.deviceId === selectedDevice)
    ? selectedDevice
    : siloDevices[0]?.deviceId || "";
  const siloCycles = cycles.data?.items.filter((cycle) => cycle.siloId === effectiveSilo) ?? [];
  const effectiveCycle = siloCycles.some((cycle) => cycle._id === selectedCycle)
    ? selectedCycle
    : siloCycles.find((cycle) => cycle.status === "active")?._id || siloCycles[0]?._id || "";
  const telemetry = useTelemetryQuery(effectiveSilo ? {
    siloId: effectiveSilo,
    ...(effectiveDevice ? { deviceId: effectiveDevice } : {}),
    ...(effectiveCycle ? { cycleId: effectiveCycle } : {}),
    limit: 200,
  } : undefined);
  const realtime = useBackendRealtime({
    siloIds: silos.data?.items.map((silo) => silo._id) ?? [],
    cycleId: effectiveCycle || undefined,
    cycleSiloId: effectiveCycle ? effectiveSilo : undefined,
  });
  const socketStatus = realtime.status;
  const readings = telemetry.data?.items.filter((item) =>
    (!effectiveSilo || item.siloId === effectiveSilo)
    && (!effectiveDevice || item.deviceId === effectiveDevice)
    && (!effectiveCycle || item.cycleId === effectiveCycle),
  ) ?? [];
  const trendReadings = readings.filter((item) => {
    const timestamp = new Date(item.timestamp).getTime();
    if (!Number.isFinite(timestamp)) return false;
    if (range === "custom") {
      const start = customStart ? new Date(customStart).getTime() : Number.NEGATIVE_INFINITY;
      const end = customEnd ? new Date(`${customEnd}T23:59:59`).getTime() : Number.POSITIVE_INFINITY;
      return timestamp >= start && timestamp <= end;
    }
    const hours = range === "7d" ? 168 : range === "30d" ? 720 : 24;
    return timestamp >= now - hours * 60 * 60 * 1000;
  });
  const latest = readings[0];
  const latestTimestamp = latest ? new Date(latest.timestamp).getTime() : Number.NaN;
  const stale = !Number.isFinite(latestTimestamp) || now - latestTimestamp > 10 * 60 * 1000;
  const live = Boolean(latest && !stale && socketStatus === "connected");
  const secondary = useSecondaryAnalysisQuery(effectiveCycle);
  const forecasts = useQuery({
    queryKey: ["forecasts", effectiveCycle],
    queryFn: () => getForecasts(effectiveCycle),
    enabled: Boolean(effectiveCycle),
    refetchInterval: 60_000,
  });
  const latestAnalysis = secondary.data?.items[0];
  const deterministic = latestAnalysis?.deterministicRiskResult as { category?: string; reasons?: string[] } | undefined;
  const riskCategory = realtime.riskAssessment?.category ?? deterministic?.category;
  const riskReasons = realtime.riskAssessment?.reasons ?? deterministic?.reasons;

  return (
    <main className="content">
      <div className="page-heading"><div><p>Connected sensor stream</p><h1>Live Monitoring</h1></div><span className={`status-pill ${socketStatus === "connected" ? "online" : "offline"}`}>Socket {socketStatus}</span></div>
      {(silos.isError || devices.isError || cycles.isError) && (
        <div className="error-notice" role="alert">
          Filters could not be loaded: {normalizeApiError(silos.error ?? devices.error ?? cycles.error).message}
          <button className="text-button" onClick={() => void Promise.all([silos.refetch(), devices.refetch(), cycles.refetch()])}>Retry</button>
        </div>
      )}
      <div className="live-filters">
        <label className="live-filter"><span>Silo</span>
          <select aria-label="Select silo" value={effectiveSilo} onChange={(event) => { setSelectedSilo(event.target.value); setSelectedDevice(""); setSelectedCycle(""); }}>
            {siloItems.length
              ? siloItems.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)
              : <option value="">{silos.isLoading ? "Loading silos..." : silos.isError ? "Silos unavailable" : "No silos configured"}</option>}
          </select>
        </label>
        <label className="live-filter"><span>Device</span>
          <select aria-label="Select device" value={effectiveDevice} onChange={(event) => setSelectedDevice(event.target.value)}>
            {siloDevices.length
              ? siloDevices.map((device) => <option key={device.deviceId} value={device.deviceId}>{device.name}</option>)
              : <option value="">{devices.isLoading ? "Loading devices..." : devices.isError ? "Devices unavailable" : "No devices assigned"}</option>}
          </select>
        </label>
        <label className="live-filter"><span>Storage cycle</span>
          <select aria-label="Select storage cycle" value={effectiveCycle} onChange={(event) => setSelectedCycle(event.target.value)}>
            {siloCycles.length
              ? siloCycles.map((cycle) => <option key={cycle._id} value={cycle._id}>{cycle.status} · {formatDate(cycle.startedAt)}</option>)
              : <option value="">{cycles.isLoading ? "Loading cycles..." : cycles.isError ? "Cycles unavailable" : "No cycles configured"}</option>}
          </select>
        </label>
      </div>
      {telemetry.isLoading ? <div className="panel empty-state"><span className="skeleton-line" />Loading telemetry...</div> : telemetry.isError ? <article className="panel simple-page" role="alert"><AlertTriangle /><h2>Telemetry unavailable</h2><p>{normalizeApiError(telemetry.error).message}</p><button className="secondary-button" onClick={() => void telemetry.refetch()}>Retry</button></article> : (
        <section className="dashboard-grid live-grid">
          <article className="panel telemetry-panel">
            <div className="panel-head"><div><h2>Current Reading</h2><p>{latest ? formatDate(latest.timestamp) : "No telemetry received"}</p></div><span className={`status-pill ${live ? "online" : "offline"}`}>{live ? "Live" : stale ? "Stale / no recent data" : `Socket ${socketStatus}`}</span></div>
            {latest ? <div className="telemetry-grid">
              <MetricCard title="Ambient Temperature" value={String(latest.temperatureC)} unit="°C" detail="Ambient sensor" icon={Thermometer} tone="amber" />
              <MetricCard title="Ambient Relative Humidity" value={String(latest.humidityPercent)} unit="%" detail="Ambient sensor" icon={Gauge} tone="blue" />
              <MetricCard title="Probe Temperature" value={latest.probeTemperatureC == null ? "—" : String(latest.probeTemperatureC)} unit={latest.probeTemperatureC == null ? "" : "°C"} detail="Probe location" icon={Thermometer} tone="green" />
              <MetricCard title="MQ-135 Raw" value={String(latest.mq135Raw)} unit="raw" detail="No CO2 calibration" icon={Activity} tone="blue" />
              <MetricCard title="MQ-7 Raw" value={String(latest.mq7Raw)} unit="raw" detail="No CO calibration" icon={Activity} tone="blue" />
            </div> : <EmptyState text="No telemetry for the selected filters." />}
          </article>
          <article className="panel risk-panel">
            <div className="panel-head"><div><h2>Operational Risk Assessment</h2><p>Deterministic threshold assessment</p></div></div>
            {secondary.isLoading ? <EmptyState text="Loading cycle risk analysis..." /> : secondary.isError ? <div className="risk-details" role="alert"><p>{normalizeApiError(secondary.error).message}</p><button className="secondary-button" onClick={() => void secondary.refetch()}>Retry</button></div> : latestAnalysis || realtime.riskAssessment ? <div className="risk-details">
              <span className="risk-category">{riskCategory || "Insufficient Data"}</span>
              <dl><dt>Environmental Risk</dt><dd>{riskCategory || "Unavailable"}</dd><dt>Assessment source</dt><dd>{realtime.riskAssessment ? "Realtime backend event" : "Persisted secondary analysis"}</dd><dt>Evaluated at</dt><dd>{formatDate(realtime.riskAssessment ? new Date(realtime.riskAssessment.receivedAt).toISOString() : latestAnalysis?.timestamp)}</dd></dl>
              {riskReasons?.length ? <ul>{riskReasons.map((reason) => <li key={reason}>{reason}</li>)}</ul> : <p>No risk reasons were returned.</p>}
              <small>Advisory only; no contamination or spoilage is confirmed. A realtime result is not persisted by a risk-history endpoint.</small>
            </div> : <EmptyState text="No secondary analysis or risk event is available for this cycle. Absence of an assessment does not indicate safe conditions." />}
          </article>
          <article className="panel trend-panel live-trend">
            <div className="panel-head"><div><h2>Environmental Trend</h2><p>Recorded telemetry</p></div><select value={range} onChange={(event) => setRange(event.target.value)}><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option><option value="custom">Custom</option></select></div>
            {range === "custom" && <div className="date-range"><label>Start<input type="date" value={customStart} onChange={(event) => setCustomStart(event.target.value)} /></label><label>End<input type="date" value={customEnd} onChange={(event) => setCustomEnd(event.target.value)} /></label></div>}
            {trendReadings.length ? <div className="chart-wrap"><Suspense fallback={<div role="status">Loading chart...</div>}><LiveTrendChart data={[...trendReadings].reverse()} /></Suspense></div> : <EmptyState text="No chart data for this range." />}
          </article>
          <article className="panel secondary-panel">
            <div className="panel-head"><div><h2>Experimental Trend Analysis</h2><p>Exploratory; not validated for safety decisions</p></div>{latestAnalysis && <button className="text-button" onClick={() => toast.info(JSON.stringify(latestAnalysis.experimentalInterpretation ?? {}, null, 2))}>View Details</button>}</div>
            {latestAnalysis ? <div className="analysis-details"><span className={`status-pill ${latestAnalysis.processingStatus === "completed" ? "online" : "offline"}`}>{latestAnalysis.processingStatus}</span><p>{latestAnalysis.reviewStatus}</p><small>{formatDate(latestAnalysis.timestamp)}</small>{latestAnalysis.experimentalInterpretation ? <pre>{JSON.stringify(latestAnalysis.experimentalInterpretation, null, 2)}</pre> : <p>No experimental interpretation was returned.</p>}</div> : <EmptyState text="No secondary analysis available." />}
          </article>
          <article className="panel secondary-panel">
            <div className="panel-head"><div><h2>Environmental Forecast</h2><p>Experimental forecast; not used for operational risk alerts</p></div></div>
            {forecasts.isLoading ? <EmptyState text="Loading forecasts..." /> : forecasts.isError ? <div className="risk-details" role="alert"><p>{normalizeApiError(forecasts.error).message}</p><button className="secondary-button" onClick={() => void forecasts.refetch()}>Retry</button></div> : !forecasts.data?.enabled ? <EmptyState text="Forecasting is currently unavailable." /> : forecasts.data.items.length ? <div className="analysis-details">{forecasts.data.items.map((forecast) => <section key={forecast._id}><strong>{forecast.metric === "temperatureC" ? "Temperature" : "Humidity"} · {forecast.status}</strong><p>{forecast.riskAssessment?.message ?? forecast.errorCode ?? "Forecast processing is pending."}</p>{forecast.status === "completed" && <ul>{forecast.values.slice(0, 6).map((point) => <li key={point.timestamp}>{formatDate(point.timestamp)} · {point.value.toFixed(2)}{forecast.metric === "temperatureC" ? " °C" : " %"}</li>)}</ul>}<small>{forecast.model} · source reading {formatDate(forecast.sourceTimestamp)}</small></section>)}</div> : <EmptyState text="No forecast record yet. Forecasts are scheduled after telemetry arrives and sufficient consecutive hourly history is available." />}
          </article>
        </section>
      )}
    </main>
  );
}

const storageCycleSchema = z.object({
  siloId: z.string().min(1, "Silo is required"),
  grainProfileId: z.string().min(1, "Grain profile is required"),
  startedAt: z.string().min(1, "Start date is required"),
});
type StorageCycleValues = z.infer<typeof storageCycleSchema>;

function StorageCycleForm({ cycle, onClose, onSaved }: { cycle?: StorageCycle; onClose: () => void; onSaved: () => void }) {
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: getGrainProfiles });
  const cycles = useQuery({ queryKey: ["cycles"], queryFn: getStorageCycles });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<StorageCycleValues>({
    resolver: zodResolver(storageCycleSchema),
    defaultValues: {
      siloId: cycle?.siloId ?? "",
      grainProfileId: cycle?.grainProfileId ?? "",
      startedAt: formatDateTimeLocal(cycle?.startedAt),
    },
  });
  const submit = async (values: StorageCycleValues) => {
    if (!cycle && (cycles.data?.items ?? []).some((item) => item.siloId === values.siloId && item.status === "active")) {
      toast.error("This silo already has an active cycle");
      return;
    }
    try {
      const startedAt = new Date(values.startedAt).toISOString();
      if (cycle) {
        await updateStorageCycle(cycle._id, { grainProfileId: values.grainProfileId, startedAt });
        toast.success("Storage cycle updated");
      } else {
        await createStorageCycle({ ...values, startedAt, status: "active" });
        toast.success("Storage cycle created");
      }
      onSaved();
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>{cycle ? "Edit storage cycle" : "Create storage cycle"}</h2><p>{cycle ? "Update cycle profile and start time" : "Assign silo and grain profile"}</p></div><button className="icon-button" onClick={onClose}><X size={16}/></button></div><form className="management-form" onSubmit={handleSubmit((values) => void submit(values))}>{cycle ? <label>Silo<input value={silos.data?.items.find((item) => item._id === cycle.siloId)?.name ?? cycle.siloId} readOnly /></label> : <label>Silo<select {...register("siloId")}><option value="">Select silo</option>{silos.data?.items.filter((silo) => silo.active).map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}</select></label>}{errors.siloId && <p className="form-error">{errors.siloId.message}</p>}<label>Grain profile<select {...register("grainProfileId")}><option value="">Select grain profile</option>{profiles.data?.items.map((profile) => <option key={profile._id} value={profile._id}>{profile.name}</option>)}</select></label>{errors.grainProfileId && <p className="form-error">{errors.grainProfileId.message}</p>}<label>Start date<input type="datetime-local" {...register("startedAt")} /></label>{errors.startedAt && <p className="form-error">{errors.startedAt.message}</p>}<div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={isSubmitting}>{cycle ? "Save changes" : "Create"}</button></div></form></article></div>;
}

function CycleDetails({ cycleId, onClose }: { cycleId: string; onClose: () => void }) {
  const cycles = useQuery({ queryKey: ["cycles"], queryFn: getStorageCycles });
  const cycle = cycles.data?.items.find((item) => item._id === cycleId);
  const telemetry = useTelemetryQuery(cycle ? { siloId: cycle.siloId, cycleId, limit: 200 } : undefined);
  const readings = telemetry.data?.items.filter((item) => item.cycleId === cycleId) ?? [];
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>Cycle details</h2><p>{cycleId}</p></div><button className="icon-button" onClick={onClose}><X size={16}/></button></div><dl className="detail-list"><dt>Status</dt><dd>{cycle?.status ?? "—"}</dd><dt>Started</dt><dd>{formatDate(cycle?.startedAt)}</dd><dt>Ended</dt><dd>{formatDate(cycle?.endedAt)}</dd><dt>Historical telemetry</dt><dd>{readings.length} records</dd></dl></article></div>;
}

function StorageCyclesPage() {
  const cycles = useQuery({ queryKey: ["cycles"], queryFn: getStorageCycles });
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: getGrainProfiles });
  const now = useCurrentTime();
  const [creating, setCreating] = useState(false);
  const [editingCycleId, setEditingCycleId] = useState<string | null>(null);
  const [details, setDetails] = useState<string | null>(null);
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const queryClient = useQueryClient();
  const filtered = (cycles.data?.items ?? []).filter((cycle) => {
    const silo = silos.data?.items.find((item) => item._id === cycle.siloId);
    const profile = profiles.data?.items.find((item) => item._id === cycle.grainProfileId);
    return `${cycle._id} ${silo?.name ?? ""} ${profile?.name ?? ""}`.toLowerCase().includes(search.toLowerCase())
      && (status === "all" || cycle.status === status);
  });
  const editingCycle = cycles.data?.items.find((item) => item._id === editingCycleId);
  const closeCycle = async (cycleId: string) => {
    if (!window.confirm("Close this storage cycle?")) return;
    try {
      await updateStorageCycle(cycleId, { status: "closed", endedAt: new Date().toISOString() });
      await queryClient.invalidateQueries({ queryKey: ["cycles"] });
      toast.success("Storage cycle closed");
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  const removeCycle = async (cycleId: string) => {
    if (!window.confirm("Delete this storage cycle? The backend will reject deletion if telemetry is attached.")) return;
    try {
      await deleteStorageCycle(cycleId);
      await queryClient.invalidateQueries({ queryKey: ["cycles"] });
      toast.success("Storage cycle deleted");
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <main className="content"><div className="page-heading"><div><p>Cycle records</p><h1>Storage Cycles</h1></div><button className="primary-button" onClick={() => setCreating(true)}>Create cycle</button></div><div className="filter-row management-filters"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search cycles" /><select value={status} onChange={(event) => setStatus(event.target.value)}><option value="all">All statuses</option><option value="active">Active</option><option value="closed">Closed</option></select></div>{cycles.isLoading ? <div className="panel empty-state">Loading storage cycles...</div> : cycles.isError ? <div className="panel empty-state" role="alert">Unable to load storage cycles. <button className="text-button" onClick={() => void cycles.refetch()}>Retry</button></div> : filtered.length ? <section className="resource-grid">{filtered.map((cycle) => { const silo = silos.data?.items.find((item) => item._id === cycle.siloId); const profile = profiles.data?.items.find((item) => item._id === cycle.grainProfileId); const durationDays = Math.max(0, Math.ceil(((cycle.endedAt ? new Date(cycle.endedAt).getTime() : now) - new Date(cycle.startedAt).getTime()) / 86400000)); return <article className="panel resource-card" key={cycle._id}><h2>{silo?.name ?? "Unknown silo"}</h2><p>{cycle._id}</p><div className="resource-facts"><span>Status<strong>{cycle.status}</strong></span><span>Started<strong>{formatDate(cycle.startedAt)}</strong></span><span>Duration<strong>{durationDays} days</strong></span><span>Grain<strong>{profile?.name ?? "Unknown"}</strong></span></div><div className="card-actions"><button className="text-button" onClick={() => setDetails(cycle._id)}>Details</button><button className="text-button" onClick={() => setEditingCycleId(cycle._id)}>Edit</button>{cycle.status === "active" && <button className="text-button" onClick={() => void closeCycle(cycle._id)}>Close cycle</button>}<button className="text-button danger" onClick={() => void removeCycle(cycle._id)}>Delete</button></div></article>; })}</section> : <article className="panel simple-page"><Package /><h2>No storage cycles match</h2></article>}{creating && <StorageCycleForm onClose={() => setCreating(false)} onSaved={() => { setCreating(false); void queryClient.invalidateQueries({ queryKey: ["cycles"] }); }} />}{editingCycle && <StorageCycleForm cycle={editingCycle} onClose={() => setEditingCycleId(null)} onSaved={() => { setEditingCycleId(null); void queryClient.invalidateQueries({ queryKey: ["cycles"] }); }} />}{details && <CycleDetails cycleId={details} onClose={() => setDetails(null)} />}</main>;
}

function DeviceDetails({ deviceId, onClose }: { deviceId: string; onClose: () => void }) {
  const devices = useQuery({ queryKey: ["devices"], queryFn: getDevices });
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const device = devices.data?.items.find((item) => item._id === deviceId);
  const telemetry = useTelemetryQuery(device?.siloId
    ? { siloId: device.siloId, deviceId: device.deviceId, limit: 200 }
    : undefined);
  const readings = telemetry.data?.items.filter((item) => item.deviceId === device?.deviceId) ?? [];
  const latest = readings[0];
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>Device details</h2><p>{device?.deviceId}</p></div><button className="icon-button" onClick={onClose}><X size={16}/></button></div>{device ? <dl className="detail-list"><dt>Name</dt><dd>{device.name}</dd><dt>Assigned silo</dt><dd>{silos.data?.items.find((silo) => silo._id === device.siloId)?.name ?? "Unassigned"}</dd><dt>Cycle</dt><dd>{latest?.cycleId ?? "No telemetry cycle"}</dd><dt>Sensor health</dt><dd>{latest?.processing?.status ?? "No telemetry"}</dd><dt>Last seen</dt><dd>{formatDate(latest?.timestamp ?? device.lastSeenAt)}</dd></dl> : null}</article></div>;
}

const deviceSchema = z.object({
  deviceId: z.string().trim().min(1, "Device ID is required"),
  name: z.string().trim().min(1, "Device name is required"),
  siloId: z.string(),
  active: z.boolean(),
});
type DeviceValues = z.infer<typeof deviceSchema>;

function DeviceForm({ device, onClose, onSaved }: {
  device?: Device;
  onClose: () => void;
  onSaved: () => void;
}) {
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<DeviceValues>({
    resolver: zodResolver(deviceSchema),
    defaultValues: {
      deviceId: device?.deviceId ?? "",
      name: device?.name ?? "",
      siloId: device?.siloId ?? "",
      active: device?.active !== false,
    },
  });
  const submit = async (values: DeviceValues) => {
    const parsed = deviceSchema.safeParse(values);
    if (!parsed.success) {
      toast.error(parsed.error.issues[0]?.message ?? "Invalid device details");
      return;
    }
    try {
      if (device) {
        await updateDevice(device._id, {
          name: parsed.data.name,
          siloId: parsed.data.siloId || null,
          active: parsed.data.active,
        });
        toast.success("Device updated");
        onSaved();
      } else {
        await createDevice({
          deviceId: parsed.data.deviceId,
          name: parsed.data.name,
          siloId: parsed.data.siloId || null,
          active: parsed.data.active,
        });
        toast.success("Device registered");
        onSaved();
      }
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>{device ? "Edit device" : "Register device"}</h2><p>Device registry</p></div><button className="icon-button" onClick={onClose} aria-label="Close device form"><X size={16}/></button></div><form className="management-form" onSubmit={handleSubmit((values) => void submit(values))}><label>Device ID<input {...register("deviceId")} disabled={Boolean(device)} /></label>{errors.deviceId && <p className="form-error">{errors.deviceId.message}</p>}<label>Device name<input {...register("name")} /></label>{errors.name && <p className="form-error">{errors.name.message}</p>}<label>Assigned silo<select {...register("siloId")}><option value="">Unassigned</option>{silos.data?.items.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}</select></label><label className="checkbox-label"><input type="checkbox" {...register("active")} />Active</label><div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={isSubmitting}>{device ? "Save changes" : "Register"}</button></div></form></article></div>;
}

function DevicesPage() {
  const devices = useQuery({ queryKey: ["devices"], queryFn: getDevices });
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const telemetry = useTelemetryBySiloQuery(silos.data?.items.map((silo) => silo._id) ?? []);
  useBackendRealtime({ siloIds: silos.data?.items.map((silo) => silo._id) ?? [] });
  const [search, setSearch] = useState("");
  const [status, setStatus] = useState("all");
  const [details, setDetails] = useState<string | null>(null);
  const [editing, setEditing] = useState<"create" | string | null>(null);
  const [page, setPage] = useState(1);
  const now = useCurrentTime();
  const queryClient = useQueryClient();
  const filtered = (devices.data?.items ?? []).filter((device) => {
    const silo = silos.data?.items.find((item) => item._id === device.siloId);
    return `${device.name} ${device.deviceId} ${silo?.name ?? ""}`.toLowerCase().includes(search.toLowerCase())
      && (status === "all" || (status === "active" ? device.active : !device.active));
  });
  const pageSize = 12;
  const paged = filtered.slice((page - 1) * pageSize, page * pageSize);
  const removeDevice = async (device: Device) => {
    if (!window.confirm(`Deactivate ${device.name} (${device.deviceId})?`)) return;
    try {
      await deleteDevice(device._id);
      await queryClient.invalidateQueries({ queryKey: ["devices"] });
      toast.success("Device deactivated");
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return (
    <main className="content">
      <div className="page-heading"><div><p>Registered hardware</p><h1>Devices</h1></div><button className="primary-button" onClick={() => setEditing("create")}>Register device</button></div>
      <div className="filter-row management-filters"><input value={search} onChange={(event) => { setSearch(event.target.value); setPage(1); }} placeholder="Search devices" /><select value={status} onChange={(event) => { setStatus(event.target.value); setPage(1); }}><option value="all">All statuses</option><option value="active">Active</option><option value="inactive">Inactive</option></select></div>
      {devices.isLoading ? <div className="panel empty-state">Loading devices...</div> : devices.isError ? <div className="panel empty-state" role="alert">Unable to load devices. <button className="text-button" onClick={() => void devices.refetch()}>Retry</button></div> : paged.length ? (
        <section className="resource-grid">{paged.map((device) => {
          const latest = telemetry.data?.items.find((item) => item.deviceId === device.deviceId);
          const latestTimestamp = latest ? new Date(latest.timestamp).getTime() : Number.NaN;
          const stale = !Number.isFinite(latestTimestamp) || now - latestTimestamp > 10 * 60 * 1000;
          return <article className="panel resource-card" key={device._id}><div className="resource-icon"><Cpu /></div><h2>{device.name}</h2><p>{device.deviceId}</p><div className="resource-facts"><span>Silo<strong>{silos.data?.items.find((silo) => silo._id === device.siloId)?.name ?? "Unassigned"}</strong></span><span>Telemetry<strong>{latest && !stale ? "Recent" : "Stale / unavailable"}</strong></span><span>Last seen<strong>{formatDate(latest?.timestamp ?? device.lastSeenAt)}</strong></span></div><ActuatorControls deviceId={device.deviceId} canControl={device.active && Boolean(device.siloId)} /><div className="card-actions"><button className="text-button" onClick={() => setDetails(device._id)}>Details</button><button className="text-button" onClick={() => setEditing(device._id)}>Edit</button>{device.active && <button className="text-button danger" onClick={() => void removeDevice(device)}>Deactivate</button>}</div></article>;
        })}</section>
      ) : <article className="panel simple-page"><Cpu /><h2>No devices match</h2></article>}
      {filtered.length > pageSize && <div className="pagination"><button className="icon-button" disabled={page === 1} aria-label="Previous device page" onClick={() => setPage((value) => value - 1)}><ChevronLeft size={16}/></button><span>{page} / {Math.ceil(filtered.length / pageSize)}</span><button className="icon-button" disabled={page * pageSize >= filtered.length} aria-label="Next device page" onClick={() => setPage((value) => value + 1)}><ChevronRight size={16}/></button></div>}
      {details && <DeviceDetails deviceId={details} onClose={() => setDetails(null)} />}
      {editing && <DeviceForm device={editing === "create" ? undefined : devices.data?.items.find((item) => item._id === editing)} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: ["devices"] }); }} />}
    </main>
  );
}

function ActuatorControls({ deviceId, canControl }: { deviceId: string; canControl: boolean }) {
  const [actuators, setActuators] = useState<ActuatorState>({
    fan: "off",
    buzzer: false,
    leds: { green: false, yellow: false, red: false },
  });
  const [commandId, setCommandId] = useState<string | null>(null);
  const commandQuery = useQuery({
    queryKey: ["actuator-command", commandId],
    queryFn: () => getActuatorCommand(commandId ?? ""),
    enabled: Boolean(commandId),
    refetchInterval: (query) => query.state.data?.status === "queued" ? 1000 : false,
  });
  const mutation = useMutation({
    mutationFn: () => createActuatorCommand({ deviceId, mode: "manual", actuators }),
    onSuccess: (command) => {
      setCommandId(command.commandId);
      toast.success("Actuator command sent");
    },
    onError: (error: unknown) => toast.error(normalizeApiError(error).message),
  });
  if (!canControl) return null;
  const setLed = (color: keyof ActuatorState["leds"], enabled: boolean) =>
    setActuators((current) => ({ ...current, leds: { ...current.leds, [color]: enabled } }));
  return (
    <section className="actuator-controls" aria-label={`Actuator controls for ${deviceId}`}>
      <strong>Manual actuators</strong>
      <small>Risk automation sets LEDs and buzzer from measured-data thresholds; the fan remains manual. Manual indicator settings last until the risk state changes.</small>
      <label>Fan<select value={actuators.fan} onChange={(event) => setActuators((current) => ({
        ...current,
        fan: event.target.value === "on" ? "on" : "off",
      }))}><option value="off">Off</option><option value="on">On</option></select></label>
      <label className="actuator-toggle">Buzzer<input type="checkbox" checked={actuators.buzzer} onChange={(event) => setActuators((current) => ({ ...current, buzzer: event.target.checked }))} /></label>
      <div className="actuator-leds">
        <label><input type="checkbox" checked={actuators.leds.green} onChange={(event) => setLed("green", event.target.checked)} />Green LED</label>
        <label><input type="checkbox" checked={actuators.leds.yellow} onChange={(event) => setLed("yellow", event.target.checked)} />Yellow LED</label>
        <label><input type="checkbox" checked={actuators.leds.red} onChange={(event) => setLed("red", event.target.checked)} />Red LED</label>
      </div>
      <button className="secondary-button" disabled={mutation.isPending} onClick={() => mutation.mutate()}>
        {mutation.isPending ? "Sending..." : "Apply actuator state"}
      </button>
      {commandQuery.data && <p role="status">Last command: {commandQuery.data.status}</p>}
      {commandQuery.isError && <p role="alert">Unable to read command status. <button className="text-button" onClick={() => void commandQuery.refetch()}>Retry</button></p>}
    </section>
  );
}

function AcknowledgeButton({ alert }: { alert: AlertItem }) {
  const queryClient = useQueryClient();
  const mutation = useAcknowledgeAlertMutation();
  return <button className="text-button" onClick={() => mutation.mutate(alert._id, {
    onSuccess: () => { void queryClient.invalidateQueries({ queryKey: ["alerts"] }); toast.success("Alert acknowledged"); },
    onError: (error) => toast.error(normalizeApiError(error).message),
  })} disabled={mutation.isPending}>Acknowledge</button>;
}

function AlertsPage() {
  const alerts = useAlertsQuery();
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const [severity, setSeverity] = useState("All");
  const [siloFilter, setSiloFilter] = useState("All");
  const [details, setDetails] = useState<AlertItem | null>(null);
  const [dateFrom, setDateFrom] = useState("");
  const [dateTo, setDateTo] = useState("");
  const [alertPage, setAlertPage] = useState(1);
  const filtered = alerts.data?.items.filter((alert) =>
    (severity === "All" || alert.category === severity)
    && (siloFilter === "All" || alert.siloId === siloFilter)
    && (!dateFrom || !alert.createdAt || new Date(alert.createdAt).getTime() >= new Date(`${dateFrom}T00:00:00`).getTime())
    && (!dateTo || !alert.createdAt || new Date(alert.createdAt).getTime() <= new Date(`${dateTo}T23:59:59`).getTime()),
  ) ?? [];
  const pageSize = 10;
  const paged = filtered.slice((alertPage - 1) * pageSize, alertPage * pageSize);
  return <main className="content"><div className="page-heading"><div><p>Risk activity</p><h1>Alert Center</h1></div><div className="filter-row"><select value={severity} onChange={(event) => { setSeverity(event.target.value); setAlertPage(1); }}><option>All</option>{["Safe","Moderate","High","Critical","Insufficient Data"].map((item) => <option key={item}>{item}</option>)}</select><select value={siloFilter} onChange={(event) => { setSiloFilter(event.target.value); setAlertPage(1); }}><option value="All">All silos</option>{silos.data?.items.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}</select><label>From<input type="date" value={dateFrom} onChange={(event) => { setDateFrom(event.target.value); setAlertPage(1); }}/></label><label>To<input type="date" value={dateTo} onChange={(event) => { setDateTo(event.target.value); setAlertPage(1); }}/></label></div></div>{alerts.isLoading ? <article className="panel empty-state">Loading alerts...</article> : alerts.isError ? <article className="panel empty-state" role="alert">Unable to load alerts. <button className="text-button" onClick={() => void alerts.refetch()}>Retry</button></article> : <article className="panel"><div className="panel-head"><div><h2>Alerts</h2><p>{filtered.length} matching records</p></div></div>{paged.length ? <div className="alert-list">{paged.map((alert) => <div className="alert-item" key={alert._id}><div className="alert-icon high"><AlertTriangle size={16}/></div><div><strong>{alert.category}</strong><span>{alert.message}</span><time>{formatDate(alert.createdAt)}</time></div><div className="alert-actions"><button className="text-button" onClick={() => setDetails(alert)}>Details</button>{!alert.acknowledgedAt && <AcknowledgeButton alert={alert}/>}</div></div>)}</div> : <EmptyState text="No alerts match the selected filters." />}{filtered.length > pageSize && <div className="pagination"><button className="icon-button" disabled={alertPage === 1} onClick={() => setAlertPage((value) => value - 1)}><ChevronLeft size={16}/></button><span>{alertPage} / {Math.ceil(filtered.length / pageSize)}</span><button className="icon-button" disabled={alertPage * pageSize >= filtered.length} onClick={() => setAlertPage((value) => value + 1)}><ChevronRight size={16}/></button></div>}</article>}{details && <div className="modal-backdrop" onClick={() => setDetails(null)}><article className="panel modal-panel" onClick={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>Alert Details</h2><p>{details.category}</p></div><button className="icon-button" onClick={() => setDetails(null)}><X size={16}/></button></div><dl className="detail-list"><dt>Silo</dt><dd>{silos.data?.items.find((silo) => silo._id === details.siloId)?.name ?? details.siloId}</dd><dt>Cycle</dt><dd>{details.cycleId}</dd><dt>Description</dt><dd>{details.message}</dd><dt>Status</dt><dd>{details.acknowledgedAt ? `Acknowledged ${formatDate(details.acknowledgedAt)}` : "Open"}</dd><dt>Timestamp</dt><dd>{formatDate(details.createdAt)}</dd></dl></article></div>}</main>;
}

const grainSchema = z.object({
  name: z.string().trim().min(1, "Grain name is required"),
  temperatureWarningC: z.coerce.number().finite("Enter a temperature"),
  humidityWarningPercent: z.coerce.number().min(0).max(100),
  grainMoistureWarningPercent: z.string().refine((value) =>
    value === "" || (Number.isFinite(Number(value)) && Number(value) >= 0 && Number(value) <= 100),
  "Enter a moisture threshold between 0 and 100"),
  sourceReferences: z.string(),
  configurationVersion: z.string().trim().min(1, "Configuration version is required"),
  validationStatus: z.enum(["draft", "validated"]),
});
type GrainValues = z.infer<typeof grainSchema>;

function GrainProfileForm({ profileId, onClose, onSaved }: { profileId?: string; onClose: () => void; onSaved: () => void }) {
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: getGrainProfiles });
  const profile = profiles.data?.items.find((item) => item._id === profileId);
  const { register, handleSubmit, formState: { errors, isSubmitting } } = useForm<GrainValues>({
    defaultValues: profile ? {
      name: profile.name,
      temperatureWarningC: profile.temperatureWarningC,
      humidityWarningPercent: profile.humidityWarningPercent,
      grainMoistureWarningPercent: profile.grainMoistureWarningPercent == null ? "" : String(profile.grainMoistureWarningPercent),
      sourceReferences: profile.sourceReferences?.join("\n") ?? "",
      configurationVersion: profile.configurationVersion,
      validationStatus: profile.validationStatus,
    } : { name: "", temperatureWarningC: undefined, humidityWarningPercent: undefined, sourceReferences: "", configurationVersion: "1.0", validationStatus: "draft" },
  });
  const submit = async (values: GrainValues) => {
    const parsed = grainSchema.safeParse(values);
    if (!parsed.success) { toast.error(parsed.error.issues[0]?.message ?? "Invalid grain profile"); return; }
    try {
      const moisture = parsed.data.grainMoistureWarningPercent === "" ? null : Number(parsed.data.grainMoistureWarningPercent);
      const sourceReferences = parsed.data.sourceReferences.split(/\r?\n/).map((reference) => reference.trim()).filter(Boolean);
      const input = { name: parsed.data.name, temperatureWarningC: Number(parsed.data.temperatureWarningC), humidityWarningPercent: Number(parsed.data.humidityWarningPercent), grainMoistureWarningPercent: moisture, sourceReferences, configurationVersion: parsed.data.configurationVersion, validationStatus: parsed.data.validationStatus };
      if (profileId) await updateGrainProfile(profileId, input);
      else await createGrainProfile(input);
      toast.success(profileId ? "Grain profile updated" : "Grain profile created");
      onSaved();
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <div className="modal-backdrop" onMouseDown={onClose}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>{profileId ? "Edit grain profile" : "Create grain profile"}</h2><p>Configured backend thresholds</p></div><button className="icon-button" onClick={onClose}><X size={16}/></button></div><form className="management-form" onSubmit={handleSubmit((values) => void submit(values))}><label>Grain name<input {...register("name")} /></label>{errors.name && <p className="form-error">{errors.name.message}</p>}<label>Temperature warning (°C)<input type="number" step="0.1" {...register("temperatureWarningC", { valueAsNumber: true })} /></label>{errors.temperatureWarningC && <p className="form-error">{errors.temperatureWarningC.message}</p>}<label>Humidity warning (%)<input type="number" step="0.1" {...register("humidityWarningPercent", { valueAsNumber: true })} /></label>{errors.humidityWarningPercent && <p className="form-error">{errors.humidityWarningPercent.message}</p>}<label>Grain moisture warning (%)<input type="number" step="0.1" {...register("grainMoistureWarningPercent")} /></label>{errors.grainMoistureWarningPercent && <p className="form-error">{errors.grainMoistureWarningPercent.message}</p>}<label>Source references (one per line)<textarea rows={3} {...register("sourceReferences")} /></label><label>Configuration version<input {...register("configurationVersion")} /></label>{errors.configurationVersion && <p className="form-error">{errors.configurationVersion.message}</p>}<label>Validation status<select {...register("validationStatus")}><option value="draft">Draft</option><option value="validated">Validated</option></select></label><div className="form-actions"><button type="button" className="secondary-button" onClick={onClose}>Cancel</button><button type="submit" className="primary-button" disabled={isSubmitting}>Save</button></div></form></article></div>;
}

function GrainPage() {
  const profiles = useQuery({ queryKey: ["profiles"], queryFn: getGrainProfiles });
  const [editing, setEditing] = useState<string | "create" | null>(null);
  const [search, setSearch] = useState("");
  const [validation, setValidation] = useState("all");
  const [details, setDetails] = useState<string | null>(null);
  const queryClient = useQueryClient();
  const filtered = (profiles.data?.items ?? []).filter((profile) =>
    `${profile.name} ${profile.configurationVersion}`.toLowerCase().includes(search.toLowerCase())
    && (validation === "all" || profile.validationStatus === validation),
  );
  const removeProfile = async (profileId: string, profileName: string) => {
    if (!window.confirm(`Delete grain profile "${profileName}"?`)) return;
    try {
      await deleteGrainProfile(profileId);
      await queryClient.invalidateQueries({ queryKey: ["profiles"] });
      toast.success("Grain profile deleted");
    } catch (error: unknown) {
      toast.error(normalizeApiError(error).message);
    }
  };
  return <main className="content"><div className="page-heading"><div><p>Configuration</p><h1>Grain Profiles</h1></div><button className="primary-button" onClick={() => setEditing("create")}>Create profile</button></div><div className="filter-row management-filters"><input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Search profiles" /><select value={validation} onChange={(event) => setValidation(event.target.value)}><option value="all">All statuses</option><option value="draft">Draft</option><option value="validated">Validated</option></select></div>{profiles.isLoading ? <div className="panel empty-state">Loading grain profiles...</div> : profiles.isError ? <div className="panel empty-state" role="alert">Unable to load profiles. <button className="text-button" onClick={() => void profiles.refetch()}>Retry</button></div> : filtered.length ? <section className="resource-grid">{filtered.map((profile) => <article className="panel resource-card" key={profile._id}><div className="resource-icon"><Leaf /></div><h2>{profile.name}</h2><p>Version {profile.configurationVersion} · {profile.validationStatus}</p><div className="resource-facts"><span>Temperature<strong>{profile.temperatureWarningC}°C</strong></span><span>Humidity<strong>{profile.humidityWarningPercent}%</strong></span><span>Moisture<strong>{profile.grainMoistureWarningPercent == null ? "—" : `${profile.grainMoistureWarningPercent}%`}</strong></span></div><div className="card-actions"><button className="text-button" onClick={() => setDetails(profile._id)}>View</button><button className="text-button" onClick={() => setEditing(profile._id)}>Edit</button><button className="text-button danger" onClick={() => void removeProfile(profile._id, profile.name)}>Delete</button></div></article>)}</section> : <article className="panel simple-page"><Leaf /><h2>No grain profiles match</h2></article>}<>{editing && <GrainProfileForm profileId={editing === "create" ? undefined : editing} onClose={() => setEditing(null)} onSaved={() => { setEditing(null); void queryClient.invalidateQueries({ queryKey: ["profiles"] }); }} />}{details && <div className="modal-backdrop" onMouseDown={() => setDetails(null)}><article className="panel modal-panel" onMouseDown={(event) => event.stopPropagation()}><div className="panel-head"><div><h2>Profile details</h2><p>Backend configuration</p></div><button className="icon-button" onClick={() => setDetails(null)}><X size={16}/></button></div>{(() => { const profile = profiles.data?.items.find((item) => item._id === details); return profile ? <dl className="detail-list"><dt>Name</dt><dd>{profile.name}</dd><dt>Temperature warning</dt><dd>{profile.temperatureWarningC}°C</dd><dt>Humidity warning</dt><dd>{profile.humidityWarningPercent}%</dd><dt>Grain moisture warning</dt><dd>{profile.grainMoistureWarningPercent == null ? "Not configured" : `${profile.grainMoistureWarningPercent}%`}</dd><dt>Version</dt><dd>{profile.configurationVersion}</dd><dt>Status</dt><dd>{profile.validationStatus}</dd></dl> : null; })()}</article></div>}</></main>;
}

function SettingsPage() {
  const theme = useThemeStore((state) => state.theme);
  const setTheme = useThemeStore((state) => state.setTheme);
  return <main className="content"><div className="page-heading"><div><p>Workspace</p><h1>Settings</h1></div></div><section className="settings-grid"><article className="panel resource-card"><h2>Theme preference</h2><div className="setting-actions"><button className={theme === "dark" ? "primary-button" : "secondary-button"} onClick={() => setTheme("dark")}>Dark</button><button className={theme === "light" ? "primary-button" : "secondary-button"} onClick={() => setTheme("light")}>Light</button></div></article><article className="panel resource-card"><h2>Notifications</h2><p>Alerts refresh from the backend every 30 seconds. Push notification delivery is not available in the backend contract.</p></article></section></main>;
}

export default function App() {
  const [menuOpen, setMenuOpen] = useState(false);
  const [sidebarCollapsed, setSidebarCollapsed] = useState(false);
  return <div className={`app-shell ${sidebarCollapsed ? "sidebar-collapsed" : ""}`}><Sidebar open={menuOpen} close={() => setMenuOpen(false)} collapsed={sidebarCollapsed} onCollapse={() => setSidebarCollapsed((value) => !value)} /><section className="main-shell"><Header onMenu={() => setMenuOpen(true)} /><Suspense fallback={<main className="content"><div className="panel empty-state" role="status">Loading page...</div></main>}><Routes><Route path="/" element={<Overview />} /><Route path="/live" element={<LiveMonitoringPage />} /><Route path="/silos" element={<SilosPage />} /><Route path="/storage-cycles" element={<StorageCyclesPage />} /><Route path="/devices" element={<DevicesPage />} /><Route path="/analytics" element={<AnalyticsPage />} /><Route path="/reports" element={<ReportsPage />} /><Route path="/alerts" element={<AlertsPage />} /><Route path="/grain" element={<GrainPage />} /><Route path="/settings" element={<SettingsPage />} /><Route path="*" element={<Overview />} /></Routes></Suspense></section></div>;
}
