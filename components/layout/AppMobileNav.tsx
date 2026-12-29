"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { mobileNavigationIsActive, navigationItems } from "@/lib/navigation";
import { cn } from "@/lib/utils";
export function AppMobileNav() {
  const pathname = usePathname();
  return (
    <nav
      className="fleet-mobile-nav lg:hidden"
      aria-label="Atalhos da operação"
    >
      <div>
        {navigationItems.map(({ href, label, icon: Icon }) => {
          const active = mobileNavigationIsActive(pathname, href);
          return (
            <Link
              key={href}
              href={href}
              aria-current={active ? "page" : undefined}
              className={cn(active && "is-active")}
            >
              <Icon size={19} strokeWidth={1.8} />
              <span>{label}</span>
            </Link>
          );
        })}
      </div>
    </nav>
  );
}
