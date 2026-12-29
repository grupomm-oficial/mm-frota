"use client";

import Link from "next/link";
import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { collection, onSnapshot } from "@/lib/firestore-guard";
import { sendPasswordResetEmail } from "@/lib/auth-guard";
import {
  ArrowDownUp,
  ArrowRight,
  Building2,
  Car,
  Check,
  ChevronLeft,
  ChevronRight,
  Copy,
  Eye,
  EyeOff,
  KeyRound,
  LoaderCircle,
  LockKeyhole,
  Mail,
  MoreHorizontal,
  Pencil,
  Plus,
  Search,
  ShieldCheck,
  SlidersHorizontal,
  UnlockKeyhole,
  Users,
  X,
} from "lucide-react";
import { auth, db, secondaryAuth } from "@/lib/firebase";
import { useAuth } from "@/context/AuthContext";
import { getVehicleDocsForUser } from "@/lib/firestore-access";
import { getCanonicalStoreOptions, normalizeStoreKey } from "@/lib/store-utils";
import { createManagedAccess } from "@/lib/user-auth";
import {
  changeUserAccess,
  parseManagedUser,
  updateUserAccount,
  userInputSchema,
  userManagementMessage,
  type AccessRole,
  type ManagedUser,
  type UserInput,
} from "@/lib/user-management";
import { PageHeader } from "@/components/layout/PageHeader";
import { MetricCard } from "@/components/layout/MetricCard";
import { StatusBanner } from "@/components/layout/StatusBanner";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
} from "@/components/ui/sheet";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { UserAccessBadge } from "./UserAccessBadge";
import { cn } from "@/lib/utils";

type View = "all" | "active" | "blocked" | "pending";
type AccountAction = "block" | "activate" | "require-password" | "recover";
type LinkedVehicle = {
  id: string;
  plate: string;
  model: string;
  storeId: string;
};
const roleLabels = { admin: "Administrador", user: "Responsável" };
const roleDescriptions = {
  admin:
    "Gerencia usuários, cadastros, toda a frota e relatórios de todas as unidades.",
  user: "Opera rotas, abastecimentos e manutenções dos veículos vinculados ao seu acesso.",
};
const emptyForm: UserInput = {
  name: "",
  email: "",
  username: "",
  storeId: "",
  role: "user",
  mustChangePassword: true,
};
function initials(name: string) {
  return name
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}
function formatDate(value: string | null) {
  return value
    ? new Intl.DateTimeFormat("pt-BR", {
        day: "2-digit",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      }).format(new Date(value))
    : "Sem registro";
}
function normalize(value: string) {
  return value
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

export default function UserManagementPage() {
  const { user } = useAuth();
  const router = useRouter();
  const userId = user?.id;
  const isAdmin = user?.role === "admin";
  const [users, setUsers] = useState<ManagedUser[]>([]);
  const [loading, setLoading] = useState(true);
  const [retry, setRetry] = useState(0);
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  const [search, setSearch] = useState("");
  const [view, setView] = useState<View>("all");
  const [roleFilter, setRoleFilter] = useState("all");
  const [storeFilter, setStoreFilter] = useState("all");
  const [sort, setSort] = useState("name");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [formOpen, setFormOpen] = useState(false);
  const [editing, setEditing] = useState<ManagedUser | null>(null);
  const [form, setForm] = useState<UserInput>(emptyForm);
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [action, setAction] = useState<{
    type: AccountAction;
    account: ManagedUser;
  } | null>(null);
  const [actionError, setActionError] = useState("");
  const [notice, setNotice] = useState<{
    name: string;
    username: string;
    password: string;
  } | null>(null);
  const [showPassword, setShowPassword] = useState(false);
  const [copied, setCopied] = useState(false);
  const [copyError, setCopyError] = useState("");
  const [detailId, setDetailId] = useState<string | null>(null);
  const [vehicles, setVehicles] = useState<LinkedVehicle[]>([]);
  const [vehiclesLoading, setVehiclesLoading] = useState(false);
  const [vehiclesError, setVehiclesError] = useState("");
  const detail = users.find((account) => account.id === detailId) ?? null;

  useEffect(() => {
    if (userId && !isAdmin) router.replace("/rotas");
  }, [isAdmin, userId, router]);
  useEffect(() => {
    if (!isAdmin || !userId) return;
    return onSnapshot(
      collection(db, "users"),
      (snapshot) => {
        setUsers(
          snapshot.docs.map((row) => parseManagedUser(row.id, row.data())),
        );
        setLoading(false);
        setError("");
      },
      (cause) => {
        setError(userManagementMessage(cause));
        setLoading(false);
      },
    );
  }, [isAdmin, userId, retry]);

  useEffect(() => {
    if (!detailId || !isAdmin) return;
    let current = true;
    getVehicleDocsForUser(db, { id: detailId, role: "user" })
      .then((rows) => {
        if (!current) return;
        setVehicles(
          rows.map((row) => ({
            id: row.id,
            plate: row.data().plate ?? "Sem placa",
            model: row.data().model ?? "",
            storeId: row.data().storeId ?? "",
          })),
        );
      })
      .catch(() => {
        if (current)
          setVehiclesError("Não foi possível carregar os veículos vinculados.");
      })
      .finally(() => {
        if (current) setVehiclesLoading(false);
      });
    return () => {
      current = false;
    };
  }, [detailId, isAdmin]);

  const stores = useMemo(
    () => getCanonicalStoreOptions(users.map((account) => account.storeId)),
    [users],
  );
  const activeCount = users.filter((account) => account.active).length;
  const adminsCount = users.filter(
    (account) => account.active && account.role === "admin",
  ).length;
  const pendingCount = users.filter(
    (account) => account.active && account.mustChangePassword,
  ).length;
  const filtered = useMemo(
    () =>
      users
        .filter((account) => {
          const query = normalize(search);
          return (
            (!query ||
              normalize(
                [
                  account.name,
                  account.email,
                  account.username,
                  account.storeId,
                  roleLabels[account.role],
                ].join(" "),
              ).includes(query)) &&
            (view === "all" ||
              (view === "active" && account.active) ||
              (view === "blocked" && !account.active) ||
              (view === "pending" &&
                account.active &&
                account.mustChangePassword)) &&
            (roleFilter === "all" || account.role === roleFilter) &&
            (storeFilter === "all" ||
              normalizeStoreKey(account.storeId) === storeFilter)
          );
        })
        .sort((a, b) =>
          sort === "recent"
            ? (b.updatedAt ?? "").localeCompare(a.updatedAt ?? "") ||
              a.name.localeCompare(b.name, "pt-BR")
            : sort === "store"
              ? a.storeId.localeCompare(b.storeId, "pt-BR") ||
                a.name.localeCompare(b.name, "pt-BR")
              : a.name.localeCompare(b.name, "pt-BR"),
        ),
    [users, search, view, roleFilter, storeFilter, sort],
  );
  const pages = Math.max(1, Math.ceil(filtered.length / pageSize));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice(
    (currentPage - 1) * pageSize,
    currentPage * pageSize,
  );
  const hasFilters = Boolean(
    search || view !== "all" || roleFilter !== "all" || storeFilter !== "all",
  );

  function clearFilters() {
    setSearch("");
    setView("all");
    setRoleFilter("all");
    setStoreFilter("all");
    setPage(1);
  }
  function openForm(account?: ManagedUser) {
    setEditing(account ?? null);
    setDetailId(null);
    setFormError("");
    setFieldErrors({});
    setForm(
      account
        ? {
            name: account.name,
            email: account.email,
            username: account.username,
            storeId: account.storeId,
            role: account.role,
            mustChangePassword: account.mustChangePassword,
          }
        : { ...emptyForm, storeId: user?.storeId ?? "" },
    );
    setFormOpen(true);
  }
  function openDetail(account: ManagedUser) {
    setVehicles([]);
    setVehiclesError("");
    setVehiclesLoading(true);
    setDetailId(account.id);
  }
  function requestAction(type: AccountAction, account: ManagedUser) {
    setActionError("");
    setDetailId(null);
    setAction({ type, account });
  }
  function changeField<K extends keyof UserInput>(
    field: K,
    value: UserInput[K],
  ) {
    setForm((previous) => ({ ...previous, [field]: value }));
    setFieldErrors((previous) => ({ ...previous, [field]: "" }));
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (!user || saving) return;
    setFormError("");
    const result = userInputSchema.safeParse(form);
    if (!result.success) {
      setFieldErrors(
        Object.fromEntries(
          result.error.issues.map((issue) => [
            String(issue.path[0]),
            issue.message,
          ]),
        ),
      );
      return;
    }
    setSaving(true);
    const canonicalStore = stores.find(
      (store) => store.key === normalizeStoreKey(result.data.storeId),
    );
    const input = {
      ...result.data,
      storeId: canonicalStore?.label ?? result.data.storeId,
    };
    try {
      if (editing) {
        await updateUserAccount(db, user, editing, input);
        setMessage("Dados e permissões do usuário atualizados.");
      } else {
        setNotice(await createManagedAccess(db, secondaryAuth, user, input));
        setShowPassword(false);
        setCopied(false);
        setCopyError("");
        setMessage("Acesso criado. Entregue as credenciais ao responsável.");
      }
      setFormOpen(false);
    } catch (cause) {
      setFormError(userManagementMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  async function confirmAction() {
    if (!action || !user || saving) return;
    setSaving(true);
    setActionError("");
    try {
      if (action.type === "recover") {
        await sendPasswordResetEmail(auth, action.account.email);
        setMessage(
          `Solicitação de recuperação enviada para ${action.account.email}. Oriente a pessoa a conferir também o spam.`,
        );
      } else {
        await changeUserAccess(db, user, action.account, action.type);
        setMessage(
          action.type === "block"
            ? "Acesso bloqueado. A sessão será encerrada ao receber a atualização."
            : action.type === "activate"
              ? "Usuário reativado e liberado para acessar o sistema."
              : "Troca de senha solicitada para o próximo acesso ao sistema.",
        );
      }
      setAction(null);
    } catch (cause) {
      setActionError(userManagementMessage(cause));
    } finally {
      setSaving(false);
    }
  }
  async function copyCredentials() {
    if (!notice) return;
    try {
      await navigator.clipboard.writeText(
        `MM Frota\nUsuário: ${notice.username}\nSenha temporária: ${notice.password}\nAltere a senha no primeiro acesso.`,
      );
      setCopied(true);
      setCopyError("");
    } catch {
      setCopyError(
        "Não foi possível copiar automaticamente. Use a opção de mostrar senha e copie os campos manualmente.",
      );
    }
  }

  function rowActions(account: ManagedUser) {
    const own = account.id === userId;
    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            variant="ghost"
            size="icon"
            aria-label={`Ações para ${account.name}`}
          >
            <MoreHorizontal />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56">
          <DropdownMenuItem onClick={() => openDetail(account)}>
            <Eye />
            Ver detalhes
          </DropdownMenuItem>
          <DropdownMenuItem onClick={() => openForm(account)}>
            <Pencil />
            Editar usuário
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={!account.active || !account.email || own}
            onClick={() => requestAction("recover", account)}
          >
            <Mail />
            Recuperar senha por e-mail
          </DropdownMenuItem>
          <DropdownMenuItem
            disabled={!account.active || own || account.mustChangePassword}
            onClick={() => requestAction("require-password", account)}
          >
            <KeyRound />
            Exigir troca de senha
          </DropdownMenuItem>
          <DropdownMenuSeparator />
          <DropdownMenuItem
            disabled={own}
            className={
              account.active
                ? "text-red-600 focus:text-red-600"
                : "text-emerald-700"
            }
            onClick={() =>
              requestAction(account.active ? "block" : "activate", account)
            }
          >
            {account.active ? <LockKeyhole /> : <UnlockKeyhole />}
            {account.active ? "Bloquear acesso" : "Reativar acesso"}
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  if (!isAdmin)
    return (
      <div className="app-panel p-6" role="status">
        {user ? "Área restrita à administração." : "Carregando seus acessos…"}
      </div>
    );

  return (
    <div className="app-page user-management">
      <PageHeader
        eyebrow="Administração"
        title="Usuários e acessos"
        description="Gerencie a equipe, as permissões e os vínculos de cada unidade."
        icon={Users}
        actions={
          <Button onClick={() => openForm()}>
            <Plus />
            Novo usuário
          </Button>
        }
      />

      {message && (
        <StatusBanner tone="success">
          <div className="flex items-center justify-between gap-4">
            <span>{message}</span>
            <button
              onClick={() => setMessage("")}
              aria-label="Dispensar mensagem"
            >
              <X size={16} />
            </button>
          </div>
        </StatusBanner>
      )}
      {error && (
        <StatusBanner tone="error">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <span>{error}</span>
            <Button
              size="sm"
              variant="outline"
              onClick={() => {
                setLoading(true);
                setRetry((value) => value + 1);
              }}
            >
              Tentar novamente
            </Button>
          </div>
        </StatusBanner>
      )}

      {notice && (
        <section
          className="credential-notice"
          aria-label="Credenciais do novo usuário"
        >
          <div className="flex items-start gap-3">
            <div className="rounded-xl bg-blue-100 p-2.5 text-blue-700 dark:bg-blue-500/15 dark:text-blue-200">
              <KeyRound size={19} />
            </div>
            <div className="min-w-0 flex-1">
              <h2 className="font-semibold">Acesso de {notice.name} criado</h2>
              <p className="mt-1 text-sm text-muted-foreground">
                A senha ficará disponível até fechar este aviso. A troca será
                solicitada no primeiro acesso.
              </p>
            </div>
            <Button
              size="icon-sm"
              variant="ghost"
              aria-label="Fechar e ocultar credenciais"
              onClick={() => setNotice(null)}
            >
              <X />
            </Button>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-[1fr_1.5fr_auto] sm:items-end">
            <div>
              <span className="form-label">Usuário</span>
              <div className="credential-value">{notice.username}</div>
            </div>
            <div>
              <label className="form-label" htmlFor="temporary-password">
                Senha temporária
              </label>
              <div className="relative">
                <Input
                  id="temporary-password"
                  readOnly
                  type={showPassword ? "text" : "password"}
                  value={notice.password}
                  className="pr-11 font-mono"
                />
                <Button
                  type="button"
                  size="icon-sm"
                  variant="ghost"
                  className="absolute right-1 top-1.5"
                  onClick={() => setShowPassword((value) => !value)}
                  aria-label={
                    showPassword
                      ? "Ocultar senha temporária"
                      : "Mostrar senha temporária"
                  }
                >
                  {showPassword ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </div>
            <Button variant="outline" onClick={copyCredentials}>
              {copied ? <Check /> : <Copy />}
              {copied ? "Copiado" : "Copiar acesso"}
            </Button>
          </div>
          {copyError && (
            <p
              role="alert"
              className="mt-3 text-xs text-red-600 dark:text-red-300"
            >
              {copyError}
            </p>
          )}
        </section>
      )}

      <div className="fleet-stat-strip">
        <MetricCard
          label="Usuários cadastrados"
          value={loading ? "—" : String(users.length)}
          helper={`${stores.length} unidades na operação`}
          icon={Users}
        />
        <MetricCard
          label="Acessos ativos"
          value={loading ? "—" : String(activeCount)}
          helper="Liberados para usar o sistema"
          icon={Check}
          accent="green"
        />
        <MetricCard
          label="Administradores"
          value={loading ? "—" : String(adminsCount)}
          helper="Gestão completa da operação"
          icon={ShieldCheck}
        />
        <MetricCard
          label="Senhas pendentes"
          value={loading ? "—" : String(pendingCount)}
          helper="Troca de senha solicitada"
          icon={KeyRound}
          accent="yellow"
        />
      </div>

      <section
        className="app-panel overflow-hidden"
        aria-label="Diretório de usuários"
        aria-busy={loading}
      >
        <div className="user-directory-header">
          <div>
            <h2 className="font-semibold">Diretório de usuários</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Gerencie os acessos da sua operação em um só lugar.
            </p>
          </div>
          <span className="text-xs text-muted-foreground">
            {loading
              ? "Carregando…"
              : `${filtered.length} ${filtered.length === 1 ? "usuário encontrado" : "usuários encontrados"}`}
          </span>
        </div>
        <div
          className="user-tabs"
          role="group"
          aria-label="Filtrar situação dos usuários"
        >
          {(
            [
              { key: "all", label: "Todos", count: users.length },
              { key: "active", label: "Ativos", count: activeCount },
              {
                key: "blocked",
                label: "Bloqueados",
                count: users.length - activeCount,
              },
              { key: "pending", label: "Senha pendente", count: pendingCount },
            ] as const
          ).map((tab) => (
            <button
              key={tab.key}
              type="button"
              aria-pressed={view === tab.key}
              className={cn("user-tab", view === tab.key && "is-active")}
              onClick={() => {
                setView(tab.key);
                setPage(1);
              }}
            >
              {tab.label}
              <span>{loading ? "—" : tab.count}</span>
            </button>
          ))}
        </div>
        <div className="user-directory-filters">
          <div className="relative min-w-0">
            <Search
              className="pointer-events-none absolute left-3 top-3.5 text-slate-400"
              size={16}
            />
            <Input
              aria-label="Buscar usuário"
              placeholder="Buscar por nome, usuário ou e-mail…"
              value={search}
              onChange={(event) => {
                setSearch(event.target.value);
                setPage(1);
              }}
              className="pl-10"
            />
          </div>
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <SlidersHorizontal
              size={15}
              className="hidden text-slate-400 lg:block"
              aria-hidden="true"
            />
            <select
              aria-label="Filtrar por perfil"
              className="app-select user-filter-select"
              value={roleFilter}
              onChange={(event) => {
                setRoleFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todos os perfis</option>
              <option value="admin">Administradores</option>
              <option value="user">Responsáveis</option>
            </select>
            <select
              aria-label="Filtrar por unidade"
              className="app-select user-filter-select"
              value={storeFilter}
              onChange={(event) => {
                setStoreFilter(event.target.value);
                setPage(1);
              }}
            >
              <option value="all">Todas as unidades</option>
              {stores.map((store) => (
                <option key={store.key} value={store.key}>
                  {store.label}
                </option>
              ))}
            </select>
            <div className="relative">
              <ArrowDownUp
                size={14}
                className="pointer-events-none absolute left-3 top-3.5 text-slate-400"
              />
              <select
                aria-label="Ordenar usuários"
                className="app-select user-filter-select pl-9"
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value);
                  setPage(1);
                }}
              >
                <option value="name">Nome A–Z</option>
                <option value="store">Unidade A–Z</option>
                <option value="recent">Alterações recentes</option>
              </select>
            </div>
            {hasFilters && (
              <Button variant="ghost" size="sm" onClick={clearFilters}>
                <X size={14} />
                Limpar
              </Button>
            )}
          </div>
        </div>

        {loading ? (
          <div
            className="space-y-4 p-6"
            role="status"
            aria-label="Carregando usuários"
          >
            {Array.from({ length: 5 }, (_, index) => (
              <div className="flex items-center gap-4" key={index}>
                <div className="h-10 w-10 animate-pulse rounded-full bg-muted" />
                <div className="h-8 flex-1 animate-pulse rounded-lg bg-muted" />
              </div>
            ))}
          </div>
        ) : visible.length === 0 ? (
          <div className="user-empty">
            <div className="user-empty-icon">
              <Users size={26} />
            </div>
            <h3 className="font-semibold">
              {hasFilters
                ? "Nenhum usuário encontrado"
                : "Sua equipe começa aqui"}
            </h3>
            <p>
              {hasFilters
                ? "Tente outro termo ou ajuste os filtros para localizar um acesso."
                : "Cadastre o primeiro usuário e organize os acessos por unidade."}
            </p>
            <Button
              variant="outline"
              onClick={hasFilters ? clearFilters : () => openForm()}
            >
              {hasFilters ? "Limpar filtros" : "Adicionar usuário"}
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
                  {visible.map((account) => (
                    <tr key={account.id}>
                      <td>
                        <button
                          className="user-identity"
                          onClick={() => openDetail(account)}
                        >
                          <span
                            className={cn(
                              "user-avatar",
                              account.role === "admin" && "user-avatar-admin",
                            )}
                          >
                            {initials(account.name)}
                          </span>
                          <span className="min-w-0 text-left">
                            <span className="flex items-center gap-2 font-semibold text-foreground">
                              {account.name}
                              {account.id === userId && (
                                <span className="user-own-label">Você</span>
                              )}
                            </span>
                            <span className="mt-1 block text-xs text-muted-foreground">
                              {account.email || `@${account.username}`}
                            </span>
                          </span>
                        </button>
                      </td>
                      <td>
                        <span className="inline-flex items-center gap-2">
                          <Building2 size={14} className="text-slate-400" />
                          {account.storeId || "Não informada"}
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
                          {roleLabels[account.role]}
                        </span>
                      </td>
                      <td className="whitespace-nowrap text-xs text-muted-foreground">
                        {formatDate(account.lastLoginAt)}
                      </td>
                      <td>
                        <UserAccessBadge
                          active={account.active}
                          pending={account.mustChangePassword}
                        />
                      </td>
                      <td className="text-right">{rowActions(account)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <div className="divide-y divide-border md:hidden">
              {visible.map((account) => (
                <div key={account.id} className="p-4">
                  <div className="flex items-start justify-between gap-3">
                    <button
                      className="user-identity"
                      onClick={() => openDetail(account)}
                    >
                      <span className="user-avatar">
                        {initials(account.name)}
                      </span>
                      <span className="min-w-0 text-left">
                        <span className="block font-semibold">
                          {account.name}
                        </span>
                        <span className="mt-0.5 block text-xs text-muted-foreground">
                          @{account.username}
                        </span>
                      </span>
                    </button>
                    {rowActions(account)}
                  </div>
                  <div className="mt-3 flex flex-wrap items-center gap-2">
                    <UserAccessBadge
                      active={account.active}
                      pending={account.mustChangePassword}
                    />
                    <span className="text-xs text-muted-foreground">
                      {roleLabels[account.role]} · {account.storeId}
                    </span>
                  </div>
                </div>
              ))}
            </div>
          </>
        )}
        <div className="user-pagination">
          <p className="text-xs text-muted-foreground">
            {filtered.length === 0
              ? "Nenhum registro"
              : `${(currentPage - 1) * pageSize + 1}–${Math.min(currentPage * pageSize, filtered.length)} de ${filtered.length} usuários`}
          </p>
          <div className="flex items-center gap-3">
            <select
              className="app-select user-page-size"
              aria-label="Usuários por página"
              value={pageSize}
              onChange={(event) => {
                setPageSize(Number(event.target.value));
                setPage(1);
              }}
            >
              <option value={10}>10 por página</option>
              <option value={20}>20 por página</option>
              <option value={50}>50 por página</option>
            </select>
            <span className="whitespace-nowrap text-xs text-muted-foreground">
              {currentPage} de {pages}
            </span>
            <div className="flex gap-1">
              <Button
                size="icon-sm"
                variant="outline"
                aria-label="Página anterior"
                disabled={currentPage <= 1}
                onClick={() => setPage(currentPage - 1)}
              >
                <ChevronLeft />
              </Button>
              <Button
                size="icon-sm"
                variant="outline"
                aria-label="Próxima página"
                disabled={currentPage >= pages}
                onClick={() => setPage(currentPage + 1)}
              >
                <ChevronRight />
              </Button>
            </div>
          </div>
        </div>
      </section>

      <div className="flex items-start gap-2 text-xs leading-5 text-muted-foreground">
        <ShieldCheck size={15} className="mt-0.5 shrink-0" />
        <span>
          Administradores gerenciam toda a operação. Responsáveis operam os
          veículos vinculados ao seu acesso.
        </span>
      </div>

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (!saving) setFormOpen(open);
        }}
      >
        <DialogContent
          className="user-form-dialog sm:max-w-[650px]"
          showCloseButton={!saving}
        >
          <DialogHeader>
            <div className="dialog-icon">
              <Users size={22} />
            </div>
            <DialogTitle>
              {editing ? "Editar usuário" : "Adicionar à equipe"}
            </DialogTitle>
            <DialogDescription>
              {editing
                ? "Atualize os dados e o nível de acesso desta pessoa."
                : "Preencha os dados e defina como esta pessoa vai usar o MM Frota."}
            </DialogDescription>
          </DialogHeader>
          <form onSubmit={submit} className="space-y-6">
            <div className="grid gap-4 sm:grid-cols-2">
              {(
                [
                  {
                    field: "name",
                    label: "Nome completo",
                    placeholder: "Como a pessoa se chama",
                    type: "text",
                    complete: "name",
                  },
                  {
                    field: "email",
                    label: "E-mail",
                    placeholder: "nome@empresa.com.br",
                    type: "email",
                    complete: "email",
                  },
                  {
                    field: "username",
                    label: "Usuário de acesso",
                    placeholder: "ex.: maria.silva",
                    type: "text",
                    complete: "off",
                  },
                  {
                    field: "storeId",
                    label: "Unidade",
                    placeholder: "Selecione ou informe uma unidade",
                    type: "text",
                    complete: "off",
                  },
                ] as const
              ).map((item) => (
                <div key={item.field}>
                  <label
                    className="form-label"
                    htmlFor={`account-${item.field}`}
                  >
                    {item.label}
                  </label>
                  <Input
                    id={`account-${item.field}`}
                    type={item.type}
                    value={form[item.field]}
                    onChange={(event) =>
                      changeField(item.field, event.target.value)
                    }
                    placeholder={item.placeholder}
                    autoComplete={item.complete}
                    disabled={
                      saving || (item.field === "email" && Boolean(editing))
                    }
                    required
                    aria-invalid={Boolean(fieldErrors[item.field])}
                    aria-describedby={
                      fieldErrors[item.field]
                        ? `${item.field}-error`
                        : undefined
                    }
                    list={
                      item.field === "storeId" ? "account-stores" : undefined
                    }
                    maxLength={item.field === "username" ? 40 : 100}
                  />
                  {fieldErrors[item.field] && (
                    <p
                      id={`${item.field}-error`}
                      className="mt-1.5 text-xs text-red-600 dark:text-red-300"
                    >
                      {fieldErrors[item.field]}
                    </p>
                  )}
                  {item.field === "email" && editing && (
                    <p className="mt-1.5 text-xs text-muted-foreground">
                      O e-mail está vinculado à autenticação desta conta.
                    </p>
                  )}
                </div>
              ))}
            </div>
            <datalist id="account-stores">
              {stores.map((store) => (
                <option key={store.key} value={store.label} />
              ))}
            </datalist>
            <fieldset disabled={saving || editing?.id === userId}>
              <legend className="form-label">Perfil de acesso</legend>
              <div className="grid gap-3 sm:grid-cols-2">
                {(["user", "admin"] as AccessRole[]).map((value) => (
                  <label
                    key={value}
                    className={cn(
                      "role-option",
                      form.role === value && "is-selected",
                    )}
                  >
                    <div className="flex items-center justify-between">
                      <span className="inline-flex items-center gap-2 font-semibold">
                        {value === "admin" ? (
                          <ShieldCheck size={17} />
                        ) : (
                          <Car size={17} />
                        )}
                        {roleLabels[value]}
                      </span>
                      <input
                        type="radio"
                        name="account-role"
                        checked={form.role === value}
                        onChange={() => changeField("role", value)}
                        className="accent-blue-600"
                      />
                    </div>
                    <p>{roleDescriptions[value]}</p>
                  </label>
                ))}
              </div>
              {editing?.id === userId && (
                <p className="mt-2 text-xs text-muted-foreground">
                  Outro administrador deve alterar o perfil da sua conta.
                </p>
              )}
            </fieldset>
            {editing ? (
              <label className="flex items-start gap-3 rounded-xl border border-border p-4">
                <input
                  type="checkbox"
                  className="mt-0.5 accent-blue-600"
                  checked={form.mustChangePassword}
                  onChange={(event) =>
                    changeField("mustChangePassword", event.target.checked)
                  }
                  disabled={saving}
                />
                <span>
                  <span className="block text-sm font-medium">
                    Solicitar troca de senha
                  </span>
                  <span className="mt-1 block text-xs text-muted-foreground">
                    A pessoa precisará definir uma nova senha ao entrar no
                    sistema.
                  </span>
                </span>
              </label>
            ) : (
              <div className="flex items-start gap-3 rounded-xl bg-muted/60 p-4 text-sm">
                <KeyRound size={17} className="mt-0.5 shrink-0 text-blue-600" />
                <p className="text-muted-foreground">
                  Uma senha temporária será gerada ao concluir. A troca é
                  solicitada no primeiro acesso.
                </p>
              </div>
            )}
            {formError && <StatusBanner tone="error">{formError}</StatusBanner>}
            <DialogFooter className="border-t border-border pt-4">
              <Button
                variant="outline"
                type="button"
                disabled={saving}
                onClick={() => setFormOpen(false)}
              >
                Cancelar
              </Button>
              <Button type="submit" disabled={saving}>
                {saving ? (
                  <LoaderCircle className="animate-spin" />
                ) : editing ? (
                  <Check />
                ) : (
                  <Plus />
                )}
                {saving
                  ? "Salvando…"
                  : editing
                    ? "Salvar alterações"
                    : "Criar acesso"}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      <Dialog
        open={Boolean(action)}
        onOpenChange={(open) => {
          if (!open && !saving) setAction(null);
        }}
      >
        <DialogContent showCloseButton={!saving}>
          <DialogHeader>
            <div
              className={cn(
                "dialog-icon",
                action?.type === "block" &&
                  "bg-red-50 text-red-600 dark:bg-red-500/10 dark:text-red-300",
              )}
            >
              {action?.type === "recover" ? (
                <Mail />
              ) : action?.type === "block" ? (
                <LockKeyhole />
              ) : (
                <KeyRound />
              )}
            </div>
            <DialogTitle>
              {action?.type === "block"
                ? "Bloquear este acesso?"
                : action?.type === "activate"
                  ? "Reativar acesso?"
                  : action?.type === "recover"
                    ? "Recuperação de senha"
                    : "Solicitar troca de senha?"}
            </DialogTitle>
            <DialogDescription>
              {action?.type === "block"
                ? `${action.account.name} deixará de acessar o sistema. Os registros e vínculos serão preservados.`
                : action?.type === "activate"
                  ? `${action.account.name} poderá voltar a operar com as permissões atuais.`
                  : action?.type === "recover"
                    ? `Solicite instruções de redefinição para ${action.account.email}. Confirme se este endereço pertence à pessoa.`
                    : `A troca de senha será solicitada quando ${action?.account.name} acessar o sistema.`}
            </DialogDescription>
          </DialogHeader>
          {actionError && (
            <StatusBanner tone="error">{actionError}</StatusBanner>
          )}
          <DialogFooter>
            <Button
              variant="outline"
              disabled={saving}
              onClick={() => setAction(null)}
            >
              Cancelar
            </Button>
            <Button
              variant={action?.type === "block" ? "destructive" : "default"}
              disabled={saving}
              onClick={confirmAction}
            >
              {saving && <LoaderCircle className="animate-spin" />}
              {saving
                ? "Processando…"
                : action?.type === "recover"
                  ? "Enviar instruções"
                  : action?.type === "block"
                    ? "Bloquear acesso"
                    : action?.type === "activate"
                      ? "Reativar acesso"
                      : "Solicitar troca"}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      <Sheet
        open={Boolean(detail)}
        onOpenChange={(open) => {
          if (!open) setDetailId(null);
        }}
      >
        <SheetContent className="w-full overflow-y-auto sm:max-w-[480px]">
          <SheetHeader className="border-b border-border p-6">
            <SheetTitle>Detalhes do usuário</SheetTitle>
            <SheetDescription>
              Dados da conta, permissões e veículos vinculados.
            </SheetDescription>
          </SheetHeader>
          {detail && (
            <div className="space-y-6 p-6 pt-1">
              <div className="flex items-center gap-4">
                <span className="user-avatar h-14 w-14 text-lg">
                  {initials(detail.name)}
                </span>
                <div>
                  <h2 className="text-lg font-semibold">{detail.name}</h2>
                  <p className="mt-1 text-sm text-muted-foreground">
                    @{detail.username}
                  </p>
                </div>
              </div>
              <UserAccessBadge
                active={detail.active}
                pending={detail.mustChangePassword}
              />
              <dl className="user-detail-list">
                <div>
                  <dt>E-mail</dt>
                  <dd className="break-all">
                    {detail.email || "Não informado"}
                  </dd>
                </div>
                <div>
                  <dt>Unidade</dt>
                  <dd>{detail.storeId || "Não informada"}</dd>
                </div>
                <div>
                  <dt>Criado em</dt>
                  <dd>{formatDate(detail.createdAt)}</dd>
                </div>
                <div>
                  <dt>Última alteração</dt>
                  <dd>{formatDate(detail.updatedAt)}</dd>
                </div>
                <div>
                  <dt>Último acesso registrado</dt>
                  <dd>{formatDate(detail.lastLoginAt)}</dd>
                </div>
              </dl>
              <section className="rounded-xl border border-border p-4">
                <h3 className="inline-flex items-center gap-2 text-sm font-semibold">
                  <ShieldCheck size={16} className="text-blue-600" />
                  {roleLabels[detail.role]}
                </h3>
                <p className="mt-2 text-sm leading-6 text-muted-foreground">
                  {roleDescriptions[detail.role]}
                </p>
              </section>
              <section>
                <div className="mb-3 flex items-center justify-between">
                  <h3 className="text-sm font-semibold">Veículos vinculados</h3>
                  {!vehiclesLoading && (
                    <span className="text-xs text-muted-foreground">
                      {vehicles.length}
                    </span>
                  )}
                </div>
                {vehiclesLoading ? (
                  <p className="text-sm text-muted-foreground" role="status">
                    Carregando veículos…
                  </p>
                ) : vehiclesError ? (
                  <p className="text-sm text-red-600">{vehiclesError}</p>
                ) : vehicles.length === 0 ? (
                  <p className="rounded-xl bg-muted/50 p-4 text-sm leading-6 text-muted-foreground">
                    {detail.role === "admin"
                      ? "Este administrador tem acesso à frota completa, mesmo sem vínculos individuais."
                      : "Nenhum veículo vinculado. Os vínculos são definidos no cadastro de veículos."}
                  </p>
                ) : (
                  <div className="space-y-2">
                    {vehicles.map((vehicle) => (
                      <Link
                        key={vehicle.id}
                        href={`/veiculos/${vehicle.id}`}
                        className="flex items-center gap-3 rounded-xl border border-border p-3 transition hover:bg-muted"
                      >
                        <Car size={18} className="text-blue-600" />
                        <div className="min-w-0 flex-1">
                          <p className="text-sm font-semibold">
                            {vehicle.plate}
                          </p>
                          <p className="mt-0.5 truncate text-xs text-muted-foreground">
                            {vehicle.model} · {vehicle.storeId}
                          </p>
                        </div>
                        <ArrowRight
                          size={15}
                          className="text-muted-foreground"
                        />
                      </Link>
                    ))}
                  </div>
                )}
              </section>
              <Button
                variant="outline"
                className="w-full"
                onClick={() => openForm(detail)}
              >
                <Pencil />
                Editar dados e permissões
              </Button>
            </div>
          )}
        </SheetContent>
      </Sheet>
    </div>
  );
}
