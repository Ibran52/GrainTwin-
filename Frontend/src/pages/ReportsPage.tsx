import { useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { toast } from "sonner";
import { Activity, AlertTriangle, ShieldCheck } from "lucide-react";
import { getReport, getSilos, getStorageCycles, normalizeApiError } from "../services/api";
import { MetricCard } from "../components/MetricCard";
import { formatDate } from "../utils/presentation";

const pageSize = 100;

function toDateTime(value: string, endOfDay: boolean): string | undefined {
  if (!value) return undefined;
  return new Date(`${value}T${endOfDay ? "23:59:59.999" : "00:00:00"}`).toISOString();
}

export default function ReportsPage() {
  const silos = useQuery({ queryKey: ["silos"], queryFn: getSilos });
  const cycles = useQuery({ queryKey: ["cycles"], queryFn: getStorageCycles });
  const [siloId, setSiloId] = useState("");
  const [cycleId, setCycleId] = useState("");
  const [start, setStart] = useState("");
  const [end, setEnd] = useState("");
  const [page, setPage] = useState(1);
  const effectiveSilo = siloId || silos.data?.items[0]?._id || "";
  const siloCycles = (cycles.data?.items ?? []).filter((cycle) => cycle.siloId === effectiveSilo);
  const effectiveCycle = siloCycles.some((cycle) => cycle._id === cycleId) ? cycleId : "";
  const invalidRange = Boolean(start && end && start > end);
  const report = useQuery({
    queryKey: ["reports", effectiveSilo, effectiveCycle, start, end, page],
    queryFn: () => getReport({
      siloId: effectiveSilo,
      ...(effectiveCycle ? { cycleId: effectiveCycle } : {}),
      ...(start ? { from: toDateTime(start, false) } : {}),
      ...(end ? { to: toDateTime(end, true) } : {}),
      page,
      limit: pageSize,
    }),
    enabled: Boolean(effectiveSilo) && !invalidRange,
  });
  const telemetry = report.data?.telemetry.items ?? [];
  const summary = report.data?.summary;
  const pageCount = Math.max(
    1,
    ...[report.data?.telemetry, report.data?.alerts, report.data?.analyses]
      .map((result) => Math.ceil((result?.pagination.total ?? 0) / pageSize)),
  );

  const exportCsv = async () => {
    const rows = telemetry.map((item) => ({
      timestamp: item.timestamp,
      deviceId: item.deviceId,
      cycleId: item.cycleId,
      temperatureC: item.temperatureC,
      humidityPercent: item.humidityPercent,
      probeTemperatureC: item.probeTemperatureC ?? "",
      mq135Raw: item.mq135Raw,
      mq7Raw: item.mq7Raw,
    }));
    if (!rows.length) {
      toast.info("No telemetry is available on this report page");
      return;
    }
    const { unparse } = await import("papaparse");
    const url = URL.createObjectURL(new Blob([unparse(rows)], { type: "text/csv;charset=utf-8" }));
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `graintwin-report-page-${page}.csv`;
    anchor.click();
    URL.revokeObjectURL(url);
    toast.success("Report page CSV exported");
  };

  const exportPdf = async () => {
    if (!summary) return;
    const { jsPDF } = await import("jspdf");
    const pdf = new jsPDF();
    pdf.setFontSize(16);
    pdf.text("GrainTwin Storage Report", 14, 18);
    pdf.setFontSize(10);
    pdf.text(`Generated ${formatDate(report.data?.generatedAt)}`, 14, 26);
    pdf.text(`Telemetry: ${summary.telemetryCount} | Alerts: ${summary.alertCount} | Risk analyses: ${summary.analysisCount}`, 14, 34);
    pdf.text(`Silo: ${effectiveSilo}`, 14, 42);
    pdf.text(`Cycle: ${effectiveCycle || "All cycles"} | Report page: ${page} of ${pageCount}`, 14, 50);
    let y = 62;
    telemetry.forEach((item) => {
      pdf.text(`${formatDate(item.timestamp)} | ${item.temperatureC} C | ${item.humidityPercent}% RH | Probe ${item.probeTemperatureC ?? "—"} C`, 14, y);
      y += 7;
      if (y > 280) {
        pdf.addPage();
        y = 18;
      }
    });
    pdf.save(`graintwin-report-page-${page}.pdf`);
    toast.success("Report page PDF exported");
  };

  const retry = () => void Promise.all([silos.refetch(), cycles.refetch(), report.refetch()]);
  return (
    <main className="content">
      <div className="page-heading"><div><p>Backend report data</p><h1>Reports</h1></div></div>
      <article className="panel report-builder">
        <div className="filter-row">
          <select value={effectiveSilo} onChange={(event) => { setSiloId(event.target.value); setCycleId(""); setPage(1); }}>
            {silos.data?.items.map((silo) => <option key={silo._id} value={silo._id}>{silo.name}</option>)}
          </select>
          <select value={effectiveCycle} onChange={(event) => { setCycleId(event.target.value); setPage(1); }}>
            <option value="">All cycles</option>
            {siloCycles.map((cycle) => <option key={cycle._id} value={cycle._id}>{cycle.status} · {formatDate(cycle.startedAt)}</option>)}
          </select>
          <label>Start<input type="date" value={start} onChange={(event) => { setStart(event.target.value); setPage(1); }} /></label>
          <label>End<input type="date" value={end} onChange={(event) => { setEnd(event.target.value); setPage(1); }} /></label>
        </div>
        <p className="integration-notice" role="note">The backend applies silo, cycle, and date filters and computes full-range totals. Results are paginated; CSV/PDF exports include the currently loaded page.</p>
        {invalidRange && <div className="error-notice" role="alert">Start date must not be after end date.</div>}
        {(silos.isError || cycles.isError || report.isError) && (
          <div className="error-notice" role="alert">
            Report data could not be loaded: {normalizeApiError(silos.error ?? cycles.error ?? report.error).message}
            <button className="text-button" onClick={retry}>Retry</button>
          </div>
        )}
        {report.isLoading ? <div className="panel empty-state">Loading report data...</div> : summary && (
          <>
            <section className="metrics-grid report-summary">
              <MetricCard title="Telemetry" value={String(summary.telemetryCount)} detail="Matching readings" icon={Activity} tone="blue" />
              <MetricCard title="Alerts" value={String(summary.alertCount)} detail={`${summary.openAlerts} open`} icon={AlertTriangle} tone="amber" />
              <MetricCard title="Risk Analyses" value={String(summary.analysisCount)} detail="Deterministic assessments" icon={ShieldCheck} tone="green" />
            </section>
            <div className="form-actions">
              <button className="secondary-button" onClick={exportCsv} disabled={!telemetry.length}>Export page CSV</button>
              <button className="primary-button" onClick={exportPdf}>Export page PDF</button>
            </div>
            {pageCount > 1 && <div className="pagination">
              <button className="icon-button" disabled={page <= 1} onClick={() => setPage((value) => value - 1)}>Previous</button>
              <span>{page} / {pageCount}</span>
              <button className="icon-button" disabled={page >= pageCount} onClick={() => setPage((value) => value + 1)}>Next</button>
            </div>}
          </>
        )}
      </article>
    </main>
  );
}
