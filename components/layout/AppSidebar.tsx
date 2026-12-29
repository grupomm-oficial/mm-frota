"use client";

import Image from "next/image";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { ArrowUpRight, Building2 } from "lucide-react";
import { useAuth } from "@/context/AuthContext";
import {
  navigationIsActive,
  navigationItems,
  visibleNavigation,
} from "@/lib/navigation";
import { cn } from "@/lib/utils";

export const sidebarItems = navigationItems;
export function AppSidebar({ mobile = false }: { mobile?: boolean }) {
  const { user } = useAuth();
  const pathname = usePathname();
  return <FleetSidebar role={user?.role} pathname={pathname} mobile={mobile} />;
}

export function FleetSidebar({
  role,
  pathname,
  mobile = false,
  onNavigate,
}: {
  role?: string;
  pathname: string;
  mobile?: boolean;
  onNavigate?: (href: string) => void;
}) {
  return (
    <aside
      className={cn("fleet-sidebar", mobile && "fleet-sidebar-mobile")}
      aria-label="Navegação principal"
    >
      <Link
        href="/rotas"
        onClick={onNavigate ? event => { event.preventDefault(); onNavigate("/rotas"); } : undefined}
        className="fleet-brand"
        aria-label="MM Frota — abrir Rotas"
      >
        <span className="fleet-brand-mark">
          <Image
            src="/mm-frota-logo.png"
            alt=""
            width={42}
            height={42}
            priority
          />
        </span>
        <span>
          <strong>Grupo MM</strong>
          <small>Gestão de frotas</small>
        </span>
      </Link>
      <div className="fleet-sidebar-label">
        <Building2 size={15} />
        <span>Central de operações</span>
      </div>
      <div className="fleet-sidebar-scroll">
        {visibleNavigation(role).map((section) => (
          <section key={section.label} className="fleet-nav-section">
            <h2>{section.label}</h2>
            <nav className="space-y-1" aria-label={section.label}>
              {section.items.map(({ href, label, icon: Icon }) => {
                const active = navigationIsActive(pathname, href);
                return (
                  <Link
                    key={href}
                    href={href}
                    onClick={onNavigate ? event => { event.preventDefault(); onNavigate(href); } : undefined}
                    aria-current={active ? "page" : undefined}
                    className={cn("fleet-nav-link", active && "is-active")}
                  >
                    <Icon size={18} strokeWidth={1.8} />
                    <span>{label}</span>
                  </Link>
                );
              })}
            </nav>
          </section>
        ))}
      </div>
      <div className="fleet-sidebar-footer">
        <p>MM Frota</p>
        <Link href="/gerenciamento" onClick={onNavigate ? event => { event.preventDefault(); onNavigate("/gerenciamento"); } : undefined}>
          Central gerencial
          <ArrowUpRight size={14} />
        </Link>
      </div>
    </aside>
  );
}
