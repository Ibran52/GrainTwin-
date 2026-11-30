import {
  Area, AreaChart, CartesianGrid, Cell, Pie, PieChart, ResponsiveContainer, Tooltip, XAxis, YAxis,
} from "recharts";
import type { Telemetry } from "../services/api";

interface DashboardTrendPoint {
  time: string;
  temp: number;
  humidity: number;
}

interface RiskCount {
  name: string;
  value: number;
}

export function DashboardTrendChart({ data }: { data: DashboardTrendPoint[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <CartesianGrid stroke="rgba(150,200,170,.10)" vertical={false} />
        <XAxis dataKey="time" tick={{ fill: "var(--text-muted)", fontSize: 12 }} tickLine={false} axisLine={false} />
        <YAxis tick={{ fill: "var(--text-muted)", fontSize: 12 }} tickLine={false} axisLine={false} />
        <Tooltip contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10 }} />
        <Area type="monotone" dataKey="temp" name="Temperature °C" stroke="#39d353" strokeWidth={2.5} fill="rgba(57,211,83,.12)" />
        <Area type="monotone" dataKey="humidity" name="Humidity %" stroke="#75b7e6" strokeWidth={2} fill="transparent" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function RiskDistributionChart({ data, openAlertCount }: { data: RiskCount[]; openAlertCount: number }) {
  return (
    <>
      <div className="donut-wrap">
        <ResponsiveContainer width="100%" height="100%">
          <PieChart>
            <Pie data={data} dataKey="value" innerRadius={58} outerRadius={78} paddingAngle={4} stroke="none">
              {data.map((entry, index) => (
                <Cell key={entry.name} fill={["#39d353", "#75b7e6", "#e7b84b", "#ef6a67", "#9b8cf2"][index]} />
              ))}
            </Pie>
          </PieChart>
        </ResponsiveContainer>
        <div className="donut-center"><strong>{openAlertCount}</strong><span>Open alerts</span></div>
      </div>
      <div className="risk-legend">
        {data.map((item) => <div key={item.name}><span>{item.name}</span><strong>{item.value}</strong></div>)}
      </div>
    </>
  );
}

export function LiveTrendChart({ data }: { data: Telemetry[] }) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <CartesianGrid stroke="rgba(150,200,170,.10)" vertical={false} />
        <XAxis dataKey="timestamp" tickFormatter={(value) => new Date(value).toLocaleString([], { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" })} tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
        <YAxis tick={{ fill: "var(--text-muted)", fontSize: 11 }} />
        <Tooltip labelFormatter={(value) => new Date(String(value)).toLocaleString()} contentStyle={{ background: "var(--card)", border: "1px solid var(--border)", borderRadius: 10 }} />
        <Area type="monotone" dataKey="temperatureC" name="Ambient temperature °C" stroke="#39d353" fill="rgba(57,211,83,.12)" />
        <Area type="monotone" dataKey="humidityPercent" name="Ambient RH %" stroke="#75b7e6" fill="transparent" />
        <Area type="monotone" dataKey="probeTemperatureC" name="Probe temperature °C" stroke="#e7b84b" fill="transparent" />
      </AreaChart>
    </ResponsiveContainer>
  );
}

export function AnalyticsTrendChart({
  data,
  formatDate,
}: {
  data: Telemetry[];
  formatDate: (value: string) => string;
}) {
  return (
    <ResponsiveContainer width="100%" height="100%">
      <AreaChart data={data}>
        <CartesianGrid stroke="rgba(150,200,170,.10)" vertical={false} />
        <XAxis dataKey="timestamp" tickFormatter={(value) => formatDate(String(value))} tick={{ fill: "var(--text-muted)", fontSize: 10 }} />
        <YAxis tick={{ fill: "var(--text-muted)", fontSize: 10 }} />
        <Tooltip labelFormatter={(value) => formatDate(String(value))} />
        <Area type="monotone" dataKey="temperatureC" name="Ambient temperature °C" stroke="#39d353" fill="rgba(57,211,83,.12)" />
        <Area type="monotone" dataKey="humidityPercent" name="Ambient RH %" stroke="#75b7e6" fill="transparent" />
        <Area type="monotone" dataKey="probeTemperatureC" name="Probe temperature °C" stroke="#e7b84b" fill="transparent" />
      </AreaChart>
    </ResponsiveContainer>
  );
}
