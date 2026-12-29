"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import {
  ArrowRight,
  Building2,
  Check,
  ChevronDown,
  ChevronRight,
  Eye,
  KeyRound,
  Menu,
  Plus,
  Search,
  ShieldCheck,
  Users,
} from "lucide-react";
import { FleetSidebar } from "@/components/layout/AppSidebar";
import { PageHeader } from "@/components/layout/PageHeader";
import { MetricCard } from "@/components/layout/MetricCard";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { UserAccessBadge } from "@/components/users/UserAccessBadge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
  DialogFooter,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetHeader,
  SheetTitle,
  SheetDescription,
} from "@/components/ui/sheet";
import { cn } from "@/lib/utils";

const demoUsers = [
  {
    id: "demo-1",
    name: "Ana Martins",
    username: "ana.martins",
    email: "ana@example.test",
    store: "Unidade Centro",
    role: "admin",
    active: true,
    pending: false,
    access: "Hoje, 08:42",
  },
  {
    id: "demo-2",
    name: "Carlos Ferreira",
    username: "carlos.ferreira",
    email: "carlos@example.test",
    store: "Unidade Norte",
    role: "user",
    active: true,
    pending: false,
    access: "Hoje, 08:15",
  },
  {
    id: "demo-3",
    name: "Mariana Costa",
    username: "mariana.costa",
    email: "mariana@example.test",
    store: "Unidade Sul",
    role: "user",
    active: true,
    pending: false,
    access: "Hoje, 07:58",
  },
  {
    id: "demo-4",
    name: "Rafael Oliveira",
    username: "rafael.oliveira",
    email: "rafael@example.test",
    store: "Unidade Centro",
    role: "admin",
    active: true,
    pending: false,
    access: "Ontem, 17:30",
  },
  {
    id: "demo-5",
    name: "Juliana Almeida",
    username: "juliana.almeida",
    email: "juliana@example.test",
    store: "Unidade Norte",
    role: "user",
    active: true,
    pending: true,
    access: "Sem registro",
  },
  {
    id: "demo-6",
    name: "Pedro Santos",
    username: "pedro.santos",
    email: "pedro@example.test",
    store: "Unidade Sul",
    role: "user",
    active: false,
    pending: false,
    access: "23 out., 16:20",
  },
];
type DemoUser = (typeof demoUsers)[number];

export function DesignReview() {
  const router = useRouter();
  const navigateDemo = (href: string) => { if (href !== "/admin/usuarios") router.push(`/preview/operacao?aba=${encodeURIComponent(href)}`); };
  const [query, setQuery] = useState("");
  const [view, setView] = useState("all");
  const [role, setRole] = useState("all");
  const [store, setStore] = useState("all");
  const [formOpen, setFormOpen] = useState(false);
  const [detail, setDetail] = useState<DemoUser | null>(null);
  const [navigation, setNavigation] = useState(false);
  const filtered = useMemo(
    () =>
      demoUsers.filter((account) => {
        const text =
          `${account.name} ${account.username} ${account.email} ${account.store}`
            .normalize("NFD")
            .replace(/[\u0300-\u036f]/g, "")
            .toLowerCase();
        const search = query
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase();
        return (
          text.includes(search) &&
          (role === "all" || role === account.role) &&
          (store === "all" || store === account.store) &&
          (view === "all" ||
            (view === "active" && account.active) ||
            (view === "blocked" && !account.active) ||
            (view === "pending" && account.pending))
        );
      }),
    [query, role, store, view],
  );
  const clear = () => {
    setQuery("");
    setRole("all");
    setStore("all");
    setView("all");
  };
  return (
    <div className="app-shell flex min-h-screen">
      <div className="hidden lg:block">
        <FleetSidebar role="admin" pathname="/admin/usuarios" onNavigate={navigateDemo} />
      </div>
      <div className="fleet-workspace">
        <header className="fleet-topbar">
          <div className="fleet-breadcrumb">
            <button
              className="lg:hidden"
              onClick={() => setNavigation(true)}
              aria-label="Abrir navegação da prévia"
            >
              <Menu size={20} />
            </button>
            <span className="hidden sm:inline">Grupo MM</span>
            <ChevronRight size={13} className="hidden sm:inline" />
            <span>Usuários e acessos</span>
          </div>
          <div className="flex items-center gap-3">
            <ThemeToggle
              compact
              className="border-0 bg-transparent shadow-none"
            />
            <span className="hidden h-6 w-px bg-border sm:block" />
            <span className="fleet-account-avatar">AM</span>
            <span className="hidden text-left sm:block">
              <strong className="block text-xs font-semibold">
                Ana Martins
              </strong>
              <small className="mt-0.5 block text-[11px] text-muted-foreground">
                Administrador · demonstração
              </small>
            </span>
            <ChevronDown size={13} className="text-muted-foreground" />
          </div>
        </header>
        <main className="fleet-main">
          <div className="app-page user-management">
            <div className="design-review-notice">
              <span>
                <strong>Prévia visual</strong> · Dados fictícios para avaliar o
                novo padrão.
              </span>
              <Link href="/login">
                Ver tela de acesso <ArrowRight size={12} className="inline" />
              </Link>
            </div>
            <PageHeader
              eyebrow="Administração"
              title="Usuários e acessos"
              description="Gerencie a equipe, as permissões e os vínculos de cada unidade."
              actions={
                <Button onClick={() => setFormOpen(true)}>
                  <Plus size={16} />
                  Novo usuário
                </Button>
              }
            />
            <div className="fleet-stat-strip">
              <MetricCard
                label="Usuários cadastrados"
                value={String(demoUsers.length)}
                helper="3 unidades na operação"
                icon={Users}
                accent="yellow"
              />
              <MetricCard
                label="Acessos ativos"
                value={String(
                  demoUsers.filter((account) => account.active).length,
                )}
                helper="Liberados para usar o sistema"
                icon={Check}
                accent="green"
              />
              <MetricCard
                label="Administradores"
                value={String(
                  demoUsers.filter((account) => account.role === "admin")
                    .length,
                )}
                helper="Gestão completa da operação"
                icon={ShieldCheck}
                accent="blue"
              />
              <MetricCard
                label="Senhas pendentes"
                value={String(
                  demoUsers.filter((account) => account.pending).length,
                )}
                helper="Troca de senha solicitada"
                icon={KeyRound}
                accent="yellow"
              />
            </div>
            <section
              className="app-panel overflow-hidden"
              aria-label="Diretório de demonstração"
            >
              <div className="user-directory-header">
                <div>
                  <h2 className="font-semibold">Diretório de usuários</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    Cadastros e permissões da equipe.
                  </p>
                </div>
                <span className="text-xs text-muted-foreground">
                  {filtered.length} usuários encontrados
                </span>
              </div>
              <div
                className="user-tabs"
                role="group"
                aria-label="Filtrar situação dos usuários"
              >
                {[
                  { id: "all", label: "Todos", count: demoUsers.length },
                  { id: "active", label: "Ativos", count: 5 },
                  { id: "blocked", label: "Bloqueados", count: 1 },
                  { id: "pending", label: "Senha pendente", count: 1 },
                ].map((tab) => (
                  <button
                    type="button"
                    key={tab.id}
                    className={cn("user-tab", view === tab.id && "is-active")}
                    onClick={() => setView(tab.id)}
                    aria-pressed={view === tab.id}
                  >
                    {tab.label}
                    <span>{tab.count}</span>
                  </button>
                ))}
              </div>
              <div className="user-directory-filters">
                <div className="relative">
                  <Search
                    size={16}
                    className="pointer-events-none absolute left-3 top-3.5 text-muted-foreground"
                  />
                  <Input
                    className="pl-10"
                    aria-label="Buscar usuário na prévia"
                    placeholder="Buscar por nome, usuário ou e-mail…"
                    value={query}
                    onChange={(event) => setQuery(event.target.value)}
                  />
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  <select
                    aria-label="Filtrar por perfil"
                    className="app-select user-filter-select"
                    value={role}
                    onChange={(event) => setRole(event.target.value)}
                  >
                    <option value="all">Todos os perfis</option>
                    <option value="admin">Administradores</option>
                    <option value="user">Responsáveis</option>
                  </select>
                  <select
                    aria-label="Filtrar por unidade"
                    className="app-select user-filter-select"
                    value={store}
                    onChange={(event) => setStore(event.target.value)}
                  >
                    <option value="all">Todas as unidades</option>
                    {["Unidade Centro", "Unidade Norte", "Unidade Sul"].map(
                      (unit) => (
                        <option key={unit}>{unit}</option>
                      ),
                    )}
                  </select>
                  <Button
                    variant="outline"
                    onClick={clear}
                    disabled={
                      !query &&
                      view === "all" &&
                      role === "all" &&
                      store === "all"
                    }
                  >
                    Limpar filtros
                  </Button>
                </div>
              </div>
              {filtered.length === 0 ? (
                <div className="user-empty">
                  <Search size={24} className="text-muted-foreground" />
                  <h3 className="font-semibold">Nenhum usuário encontrado</h3>
                  <p>Altere o termo ou limpe os filtros para continuar.</p>
                  <Button onClick={clear} variant="outline">
                    Limpar filtros
                  </Button>
                </div>
              ) : (
                <>
                  <div className="hidden overflow-x-auto md:block">
                    <table className="user-table">
                      <thead>
                        <tr>
                          <th>Usuário</th>
                          <th>Unidade</th>
                          <th>Perfil de acesso</th>
                          <th>Último acesso</th>
                          <th>Situação</th>
                          <th>
                            <span className="sr-only">Ações</span>
                          </th>
                        </tr>
                      </thead>
                      <tbody>
                        {filtered.map((account) => (
                          <tr key={account.id}>
                            <td>
                              <button
                                className="user-identity"
                                onClick={() => setDetail(account)}
                              >
                                <span
                                  className={cn(
                                    "user-avatar",
                                    account.role === "admin" &&
                                      "user-avatar-admin",
                                  )}
                                >
                                  {account.name
                                    .split(" ")
                                    .map((part) => part[0])
                                    .slice(0, 2)
                                    .join("")}
                                </span>
                                <span className="text-left">
                                  <span className="block font-semibold text-foreground">
                                    {account.name}
                                  </span>
                                  <span className="mt-1 block text-xs text-muted-foreground">
                                    {account.email}
                                  </span>
                                </span>
                              </button>
                            </td>
                            <td>
                              <span className="inline-flex items-center gap-2 whitespace-nowrap">
                                <Building2
                                  size={14}
                                  className="text-muted-foreground"
                                />
                                {account.store}
                              </span>
                            </td>
                            <td>
                              <span
                                className={cn(
                                  "user-role",
                                  account.role === "admin" && "user-role-admin",
                                )}
                              >
                                {account.role === "admin" && (
                                  <ShieldCheck size={13} />
                                )}
                                {account.role === "admin"
                                  ? "Administrador"
                                  : "Responsável"}
                              </span>
                            </td>
                            <td className="whitespace-nowrap text-xs text-muted-foreground">
                              {account.access}
                            </td>
                            <td>
                              <UserAccessBadge
                                active={account.active}
                                pending={account.pending}
                              />
                            </td>
                            <td>
                              <Button
                                variant="ghost"
                                size="icon-sm"
                                aria-label={`Ver detalhes de ${account.name}`}
                                onClick={() => setDetail(account)}
                              >
                                <Eye size={16} />
                              </Button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                  <div className="divide-y divide-border md:hidden">
                    {filtered.map((account) => (
                      <button
                        key={account.id}
                        className="block w-full p-4 text-left"
                        onClick={() => setDetail(account)}
                      >
                        <div className="flex items-center justify-between gap-3">
                          <span className="font-semibold">{account.name}</span>
                          <ChevronRight
                            size={15}
                            className="text-muted-foreground"
                          />
                        </div>
                        <p className="mt-1 text-xs text-muted-foreground">
                          {account.store} ·{" "}
                          {account.role === "admin"
                            ? "Administrador"
                            : "Responsável"}
                        </p>
                        <div className="mt-3">
                          <UserAccessBadge
                            active={account.active}
                            pending={account.pending}
                          />
                        </div>
                      </button>
                    ))}
                  </div>
                </>
              )}
              <div className="user-pagination">
                <span className="text-xs text-muted-foreground">
                  {filtered.length === 0
                    ? "Nenhum registro"
                    : `1–${filtered.length} de ${filtered.length} usuários`}
                </span>
                <span className="text-xs text-muted-foreground">
                  Página 1 de 1
                </span>
              </div>
            </section>
            <p className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
              <ShieldCheck
                size={15}
                className="mt-0.5 shrink-0 text-blue-600 dark:text-blue-300"
              />
              Administradores gerenciam toda a operação. Responsáveis operam os
              veículos vinculados ao seu acesso.
            </p>
          </div>
        </main>
      </div>
      <Dialog open={formOpen} onOpenChange={setFormOpen}>
        <DialogContent className="sm:max-w-[600px]">
          <DialogHeader>
            <DialogTitle>Novo usuário</DialogTitle>
            <DialogDescription>
              Demonstração do formulário. Esta prévia não grava dados nem cria
              acessos.
            </DialogDescription>
          </DialogHeader>
          <div className="grid gap-4 sm:grid-cols-2">
            <div>
              <label className="form-label" htmlFor="preview-name">
                Nome completo
              </label>
              <Input id="preview-name" placeholder="Nome e sobrenome" />
            </div>
            <div>
              <label className="form-label" htmlFor="preview-email">
                E-mail
              </label>
              <Input
                id="preview-email"
                type="email"
                placeholder="nome@empresa.com.br"
              />
            </div>
            <div>
              <label className="form-label" htmlFor="preview-username">
                Usuário de acesso
              </label>
              <Input id="preview-username" placeholder="nome.sobrenome" />
            </div>
            <div>
              <label className="form-label" htmlFor="preview-store">
                Unidade
              </label>
              <select id="preview-store" className="app-select">
                <option>Selecione a unidade</option>
                <option>Unidade Centro</option>
                <option>Unidade Norte</option>
              </select>
            </div>
          </div>
          <div className="rounded-lg border border-border p-4">
            <p className="design-review-modal-title">Perfil: responsável</p>
            <p className="mt-2 text-xs leading-6 text-muted-foreground">
              Opera rotas, abastecimentos e manutenções dos veículos vinculados
              ao seu acesso.
            </p>
          </div>
          <DialogFooter>
            <Button onClick={() => setFormOpen(false)}>Voltar à prévia</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Sheet
        open={Boolean(detail)}
        onOpenChange={(open) => {
          if (!open) setDetail(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-[440px]">
          <SheetHeader className="border-b border-border p-6">
            <SheetTitle>Detalhes do usuário</SheetTitle>
            <SheetDescription>
              Dados fictícios para conferir o painel de detalhes.
            </SheetDescription>
          </SheetHeader>
          {detail && (
            <div className="space-y-5 px-6 pb-6">
              <h2 className="text-lg font-semibold">{detail.name}</h2>
              <UserAccessBadge
                active={detail.active}
                pending={detail.pending}
              />
              <dl className="user-detail-list">
                <div>
                  <dt>E-mail</dt>
                  <dd className="break-all">{detail.email}</dd>
                </div>
                <div>
                  <dt>Unidade</dt>
                  <dd>{detail.store}</dd>
                </div>
                <div>
                  <dt>Perfil</dt>
                  <dd>
                    {detail.role === "admin" ? "Administrador" : "Responsável"}
                  </dd>
                </div>
                <div>
                  <dt>Último acesso</dt>
                  <dd>{detail.access}</dd>
                </div>
              </dl>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => setDetail(null)}
              >
                Fechar detalhes
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
      <Sheet open={navigation} onOpenChange={setNavigation}>
        <SheetContent side="left" className="w-[280px] border-0 p-0">
          <SheetHeader className="sr-only">
            <SheetTitle>Navegação da prévia</SheetTitle>
            <SheetDescription>
              Organização das funções do sistema.
            </SheetDescription>
          </SheetHeader>
          <FleetSidebar role="admin" pathname="/admin/usuarios" mobile onNavigate={navigateDemo} />
        </SheetContent>
      </Sheet>
    </div>
  );
}
