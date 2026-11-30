import { useNavigate } from "react-router-dom";
import type { LucideIcon } from "lucide-react";

interface MetricCardProps {
  title: string;
  value: string;
  unit?: string;
  detail: string;
  icon: LucideIcon;
  tone: "green" | "amber" | "blue";
  to?: string;
}

export function MetricCard({ title, value, unit, detail, icon: Icon, tone, to }: MetricCardProps) {
  const navigate = useNavigate();
  return (
    <article
      className="metric-card"
      role={to ? "link" : undefined}
      tabIndex={to ? 0 : undefined}
      onClick={to ? () => navigate(to) : undefined}
      onKeyDown={to ? (event) => {
        if (event.key === "Enter" || event.key === " ") {
          event.preventDefault();
          navigate(to);
        }
      } : undefined}
    >
      <div className={`metric-icon ${tone}`}><Icon size={20} /></div>
      <div className="metric-copy">
        <span>{title}</span>
        <strong>{value}<small>{unit}</small></strong>
        <p>{detail}</p>
      </div>
    </article>
  );
}
