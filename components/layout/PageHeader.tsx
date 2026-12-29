import type { ReactNode } from "react";
import type { LucideIcon } from "lucide-react";
import { cn } from "@/lib/utils";

interface PageHeaderProps {
  eyebrow?: string;
  title: string;
  description?: string;
  icon?: LucideIcon;
  iconTone?: "blue" | "yellow" | "slate";
  actions?: ReactNode;
  badges?: ReactNode;
  className?: string;
}
export function PageHeader({
  eyebrow,
  title,
  description,
  icon: Icon,
  actions,
  badges,
  className,
}: PageHeaderProps) {
  return (
    <section className={cn("fleet-page-header", className)}>
      <div className="min-w-0 flex-1">
        {eyebrow && <p className="fleet-page-eyebrow">{eyebrow}</p>}
        <div className="fleet-page-heading">
          {Icon && <span className="fleet-page-icon" aria-hidden="true"><Icon size={23} strokeWidth={1.9} /></span>}
          <h1 className="app-title">{title}</h1>
        </div>
        {description && (
          <p className="app-subtitle mt-2 max-w-3xl">{description}</p>
        )}
        {badges && <div className="mt-4 flex flex-wrap gap-2">{badges}</div>}
      </div>
      {actions && <div className="fleet-page-actions">{actions}</div>}
    </section>
  );
}
