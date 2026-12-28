import { FleetLoadingIndicator } from "./FleetLoadingIndicator";

export function AppShellLoading() {
  return (
    <div className="app-shell-loading">
      <aside className="fleet-sidebar hidden lg:flex" aria-hidden="true">
        <div className="mt-1 h-12 w-36 animate-pulse rounded-lg bg-white/10" />
          <div className="mt-10 space-y-3">
            <div className="h-2 w-20 rounded bg-white/10" />
            {[0, 1, 2, 3].map((row) => (
              <div
                key={row}
                className="h-8 w-full animate-pulse rounded-lg bg-white/5"
              />
            ))}
          </div>
      </aside>
      <main className="min-w-0 flex-1 px-4 md:px-7 xl:px-9">
        <div className="fleet-topbar" aria-hidden="true">
          <div className="h-3 w-32 animate-pulse rounded bg-muted" />
          <div className="h-9 w-9 animate-pulse rounded-full bg-muted" />
        </div>
        <div className="flex min-h-[65vh] items-center justify-center">
          <FleetLoadingIndicator
            title="Preparando sua operação"
            description="Estamos organizando os dados da sua frota."
          />
        </div>
      </main>
    </div>
  );
}
