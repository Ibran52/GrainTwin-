import { useMemo, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { AlertTriangle, Gauge, Thermometer } from "lucide-react";
import { getReport, getSilos, normalizeApiError } from "../services/api";
import { useAnalyticsSummaryQuery } from "../hooks/useBackendQueries";
import { AnalyticsTrendChart } from "../components/TelemetryCharts";
import { MetricCard } from "../components/MetricCard";
import { formatDate } from "../utils/presentation";

export default function AnalyticsPage() {
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const [selected, setSelected] = useState("");
  const [range, setRange] = useState("24h");
  const effectiveSelected = selected || silos.data?.items[0]?._id || "";
  const dateRange = useMemo(() => {
    const to = new Date();
    const hours = range === "7d" ? 168 : range === "30d" ? 720 : 24;
    return {
      from: new Date(to.getTime() - hours * 3_600_000).toISOString(),
      to: to.toISOString(),
    };
  }, [range]);
  const summary = useAnalyticsSummaryQuery(effectiveSelected, dateRange);
  const report = useQuery({
    queryKey: ["reports", "analytics", effectiveSelected, range],
    queryFn: () => getReport({ siloId: effectiveSelected, ...dateRange, limit: 500 }),
    enabled: Boolean(effectiveSelected),
  });
  const readings = report.data?.telemetry.items ?? [];

  const exportAnalytics = async () => {
    const rows = readings.map((item) => ({
      timestamp: item.timestamp,
      deviceId: item.deviceId,
      temperatureC: item.temperatureC,
      humidityPercent: item.humidityPercent,
      probeTemperatureC: item.probeTemperatureC ?? "",
      mq135Raw: item.mq135Raw,
      mq7Raw: item.mq7Raw,
    }));
    if (!rows.length) {
      toast.info("No analytics data to export");
      return;
    }
    const { unparse } = await import("papaparse");
    const url = URL.createObjectURL(new Blob([unparse(rows)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = "graintwin-analytics.csv";
    anchor.click();
    URL.revokeObjectURL(url);
  };

  const isError = silos.isError || summary.isError || report.isError;
  const retry = () => void Promise.all([silos.refetch(), summary.refetch(), report.refetch()]);
  const average = (value: number | null | undefined) => value == null ? "—" : value.toFixed(2);
  return (
    <main className="content">
      <div className="page-heading">
        <div><p>Backend analytics</p><h1>Analytics</h1></div>
        <div className="filter-row">
          {silos.data?.items.length ? <select className="resource-select" value={effectiveSelected} onChange={(event) => setSelected(event.target.value)}>{silos.data.items.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}</select> : null}
          <select value={range} onChange={(event) => setRange(event.target.value)}><option value="24h">24 hours</option><option value="7d">7 days</option><option value="30d">30 days</option></select>
          <button className="secondary-button" onClick={exportAnalytics} disabled={report.isLoading || report.isError || !readings.length}>Export loaded records (CSV)</button>
        </div>
      </div>
      <p className="integration-notice" role="note">The backend computes metrics over the full selected time range. The chart and CSV use up to the 500 newest matching readings returned by the reports endpoint.</p>
      {isError && <div className="error-notice" role="alert">Analytics data is incomplete: {normalizeApiError(silos.error ?? summary.error ?? report.error).message}<button className="text-button" onClick={retry}>Retry</button></div>}
      {summary.isLoading || report.isLoading ? <div className="panel empty-state">Loading analytics...</div> : summary.data ? (
        <section className="metrics-grid">
          <MetricCard title="Telemetry Records" value={String(summary.data.telemetryCount)} detail="All matching readings in the selected range" icon={Gauge} tone="blue" />
          <MetricCard title="Ambient Temperature" value={average(summary.data.averageTemperatureC)} unit="°C" detail="Backend average for the selected range" icon={Thermometer} tone="amber" />
          <MetricCard title="Ambient Humidity" value={average(summary.data.averageHumidityPercent)} unit="%" detail="Backend average for the selected range" icon={Gauge} tone="blue" />
          <MetricCard title="Probe Temperature" value={average(summary.data.averageProbeTemperatureC)} unit="°C" detail="Backend average for the selected range" icon={Thermometer} tone="green" />
          <MetricCard title="Open Alerts" value={String(summary.data.openAlerts)} detail={`${summary.data.analysisCount} matching risk analyses`} icon={AlertTriangle} tone="amber" />
        </section>
      ) : <article className="panel simple-page"><Gauge /><h2>{silos.data?.items.length ? "No analytics available" : "No accessible silos"}</h2><p>{summary.isError ? normalizeApiError(summary.error).message : "Select a silo with backend telemetry to inspect analytics."}</p>{summary.isError && <button className="secondary-button" onClick={retry}>Retry</button>}</article>}
      {readings.length ? (
        <article className="panel trend-panel">
          <div className="panel-head"><div><h2>Historical Telemetry</h2><p>{readings.length} of {report.data?.telemetry.pagination.total ?? 0} matching readings shown</p></div></div>
          <div className="chart-wrap"><AnalyticsTrendChart data={[...readings].reverse()} formatDate={formatDate} /></div>
        </article>
      ) : !report.isLoading && !report.isError && <article className="panel simple-page"><Gauge /><h2>No historical data in this range</h2></article>}
    </main>
  );
}
