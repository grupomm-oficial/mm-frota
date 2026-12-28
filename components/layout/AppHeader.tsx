"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { signOut } from "firebase/auth";
import {
  ChevronDown,
  ChevronRight,
  Command,
  LogOut,
  Menu,
  Search,
  Settings2,
  ShieldCheck,
} from "lucide-react";
import { auth } from "@/lib/firebase";
import { visiblePageNavigation } from "@/lib/navigation";
import { useAuth } from "@/context/AuthContext";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { ThemeToggle } from "./ThemeToggle";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

export function AppHeader() {
  const { user } = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const allItems = visiblePageNavigation(user?.role);
  const current = [...allItems].sort((a, b) => b.href.length - a.href.length).find(
    (item) => pathname === item.href || pathname.startsWith(`${item.href}/`),
  );
  const results = allItems.filter((item) =>
    item.label
      .normalize("NFD")
      .replace(/[\u0300-\u036f]/g, "")
      .toLowerCase()
      .includes(
        query
          .normalize("NFD")
          .replace(/[\u0300-\u036f]/g, "")
          .toLowerCase()
          .trim(),
      ),
  );
  useEffect(() => {
    function handleKey(event: KeyboardEvent) {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setOpen((value) => !value);
      }
    }
    window.addEventListener("keydown", handleKey);
    return () => window.removeEventListener("keydown", handleKey);
  }, []);
  const initials = (user?.name ?? "MM")
    .trim()
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
  return (
    <>
      <header className="fleet-topbar">
        <div className="flex min-w-0 items-center gap-3">
          <Button
            variant="ghost"
            size="icon"
            className="lg:hidden"
            aria-label="Abrir navegação"
            onClick={() => setOpen(true)}
          >
            <Menu />
          </Button>
          <div className="fleet-breadcrumb">
            <span className="hidden sm:inline">Grupo MM</span>
            <ChevronRight className="hidden sm:block" size={13} />
            <span className="truncate">
              {current?.label ?? "Central gerencial"}
            </span>
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2 md:gap-3">
          <button
            className="fleet-search-trigger"
            onClick={() => setOpen(true)}
            aria-label="Buscar página"
          >
            <Search size={15} />
            <span className="hidden xl:inline">Buscar página</span>
            <kbd className="hidden xl:inline">Ctrl K</kbd>
          </button>
          <ThemeToggle
            compact
            className="border-0 bg-transparent shadow-none"
          />
          <div className="hidden h-6 w-px bg-border sm:block" />
          <DropdownMenu>
            <DropdownMenuTrigger asChild>
              <button
                className="fleet-account-trigger"
                aria-label="Abrir menu da conta"
              >
                <span className="fleet-account-avatar">{initials}</span>
                <span className="hidden max-w-36 text-left sm:block">
                  <strong className="block truncate text-xs font-semibold">
                    {user?.name}
                  </strong>
                  <small className="mt-0.5 block truncate text-[10px] text-muted-foreground">
                    {user?.storeId || "Grupo MM"}
                  </small>
                </span>
                <ChevronDown size={13} className="text-muted-foreground" />
              </button>
            </DropdownMenuTrigger>
            <DropdownMenuContent align="end" className="w-60">
              <DropdownMenuLabel>
                <span className="block truncate">{user?.name}</span>
                <span className="mt-1 block text-xs font-normal text-muted-foreground">
                  {user?.role === "admin" ? "Administrador" : "Responsável"} ·{" "}
                  {user?.storeId}
                </span>
              </DropdownMenuLabel>
              <DropdownMenuSeparator />
              <DropdownMenuItem asChild>
                <Link href="/configuracoes">
                  <Settings2 />
                  Preferências
                </Link>
              </DropdownMenuItem>
              {user?.role === "admin" && (
                <DropdownMenuItem asChild>
                  <Link href="/admin/usuarios">
                    <ShieldCheck />
                    Usuários e acessos
                  </Link>
                </DropdownMenuItem>
              )}
              <DropdownMenuSeparator />
              <DropdownMenuItem
                onClick={() => void signOut(auth)}
                className="text-red-600 focus:text-red-600"
              >
                <LogOut />
                Sair do sistema
              </DropdownMenuItem>
            </DropdownMenuContent>
          </DropdownMenu>
        </div>
      </header>
      <Dialog
        open={open}
        onOpenChange={(next) => {
          setOpen(next);
          if (!next) setQuery("");
        }}
      >
        <DialogContent className="overflow-hidden p-0 sm:max-w-[520px]">
          <DialogHeader className="sr-only">
            <DialogTitle>Navegar pelo sistema</DialogTitle>
            <DialogDescription>
              Busque o nome de uma página e selecione para abrir.
            </DialogDescription>
          </DialogHeader>
          <div className="flex items-center gap-3 border-b border-border px-5 py-3 pr-12">
            <Search size={18} className="text-muted-foreground" />
            <Input
              autoFocus
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter" && results[0]) {
                  event.preventDefault();
                  router.push(results[0].href);
                  setOpen(false);
                  setQuery("");
                }
              }}
              placeholder="Para onde você quer ir?"
              aria-label="Buscar página do sistema"
              className="border-0 bg-transparent px-0 shadow-none focus-visible:ring-0"
            />
          </div>
          <nav
            className="max-h-[60vh] space-y-1 overflow-y-auto p-2"
            aria-label="Resultados da navegação"
          >
            {results.length === 0 ? (
              <p className="p-6 text-center text-sm text-muted-foreground">
                Nenhuma página encontrada.
              </p>
            ) : (
              results.map(({ href, label, icon: Icon }) => (
                <Link
                  key={href}
                  href={href}
                  className="flex items-center gap-3 rounded-lg px-3 py-3 text-sm transition hover:bg-muted focus-visible:bg-muted focus-visible:outline-none"
                  onClick={() => {
                    setOpen(false);
                    setQuery("");
                  }}
                >
                  <Icon
                    size={17}
                    className="text-blue-600 dark:text-blue-300"
                  />
                  {label}
                  <ChevronRight
                    size={14}
                    className="ml-auto text-muted-foreground"
                  />
                </Link>
              ))
            )}
          </nav>
          <div className="flex items-center gap-2 border-t border-border bg-muted/40 px-5 py-3 text-[11px] text-muted-foreground">
            <Command size={12} />
            Ctrl + K para abrir a navegação
          </div>
        </DialogContent>
      </Dialog>
    </>
  );
}
