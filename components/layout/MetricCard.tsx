import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { Card } from "@/components/ui/card";
import { cn } from "@/lib/utils";

interface MetricCardProps {
  label: string;
  value: string;
  helper?: string;
  icon: LucideIcon;
  accent?: "yellow" | "blue" | "green" | "red" | "slate";
  aside?: ReactNode;
  className?: string;
  size?: "default" | "hero";
}
export function MetricCard({
  label,
  value,
  helper,
  icon: Icon,
  accent = "blue",
  aside,
  className,
  size = "default",
}: MetricCardProps) {
  return (
    <Card
      data-accent={accent}
      className={cn(
        "app-panel fleet-metric min-w-0 gap-0 overflow-hidden",
        size === "hero" && "fleet-metric-hero",
        className,
      )}
    >
      <div className="fleet-metric-title">
        <span>{label}</span>
        <span className="fleet-metric-symbol"><Icon size={18} strokeWidth={1.8} aria-hidden="true" /></span>
      </div>
      <p className="fleet-metric-value">{value}</p>
      {helper && <p className="fleet-metric-helper">{helper}</p>}
      {aside && <div className="fleet-metric-aside">{aside}</div>}
    </Card>
  );
}
