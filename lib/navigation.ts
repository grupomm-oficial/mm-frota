import {
  BarChart3,
  Car,
  Fuel,
  History,
  Map,
  Settings2,
  ShieldCheck,
  Users,
  Wrench,
} from "lucide-react";

export const navigationSections = [
  {
    label: "Operação",
    items: [
      { href: "/rotas", label: "Rotas", icon: Map },
      { href: "/abastecimentos", label: "Abastecimentos", icon: Fuel },
      { href: "/manutencoes", label: "Manutenções", icon: Wrench },
      { href: "/gerenciamento", label: "Gerencial", icon: BarChart3 },
    ],
  },
  {
    label: "Cadastros",
    items: [
      { href: "/veiculos", label: "Veículos", icon: Car },
      { href: "/motoristas", label: "Motoristas", icon: Users },
    ],
  },
  {
    label: "Gestão",
    items: [
      { href: "/rotas/realizadas", label: "Histórico de rotas", icon: History },
      {
        href: "/relatorios",
        label: "Relatórios",
        icon: BarChart3,
        adminOnly: true,
      },
      {
        href: "/admin/usuarios",
        label: "Usuários e acessos",
        icon: ShieldCheck,
        adminOnly: true,
      },
      { href: "/configuracoes", label: "Configurações", icon: Settings2 },
    ],
  },
];
export const navigationItems = navigationSections[0].items;
export const pageNavigationItems = navigationSections.flatMap(
  (section) => section.items,
);
export function visibleNavigation(role?: string) {
  return navigationSections.map((section) => ({
    ...section,
    items: section.items.filter(
      (item) => !("adminOnly" in item) || !item.adminOnly || role === "admin",
    ),
  }));
}
export function visiblePageNavigation(role?: string) {
  return pageNavigationItems.filter(
    (item) => !("adminOnly" in item) || !item.adminOnly || role === "admin",
  );
}
export function navigationIsActive(pathname: string, href: string) {
  if (href === "/gerenciamento") {
    return pathname === href || pathname === "/cadastros";
  }
  if (href === "/rotas" && pathname.startsWith("/rotas/realizadas")) return false;
  return pathname === href || pathname.startsWith(`${href}/`);
}

export function mobileNavigationIsActive(pathname: string, href: string) {
  return navigationIsActive(pathname, href) || (href === "/rotas" && pathname.startsWith("/rotas/realizadas")) || (href === "/gerenciamento" && ["/veiculos", "/motoristas", "/relatorios", "/admin", "/configuracoes"].some(path => pathname === path || pathname.startsWith(`${path}/`)));
}
