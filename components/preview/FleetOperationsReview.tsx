"use client";

import { useState } from "react";
import { ChevronRight, Fuel, Gauge, Plus, Route, Wrench } from "lucide-react";
import { FleetSidebar } from "@/components/layout/AppSidebar";
import { PageHeader } from "@/components/layout/PageHeader";
import { MetricCard } from "@/components/layout/MetricCard";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { RouteStartForm } from "@/components/fleet/RouteStartForm";
import { FleetEntryForm } from "@/components/fleet/FleetEntryForm";
import { ManagementContent } from "@/components/fleet/ManagementContent";
import { Button } from "@/components/ui/button";
import { useOperationDialogs } from "@/components/ui/operation-dialogs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { navigationItems } from "@/lib/navigation";

const vehicles = [{ id: "demo-1", plate: "MMF-2026", model: "Fiat Strada", storeId: "Unidade Centro", currentKm: 45230 }];
const drivers = [{ id: "demo-driver", name: "Carlos Ferreira", storeId: "Unidade Centro" }];

export function FleetOperationsReview() {
  const [section, setSection] = useState("/rotas");
  const [open, setOpen] = useState(false);
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [km, setKm] = useState("");
  const [total, setTotal] = useState("");
  const [price, setPrice] = useState("");
  const [service, setService] = useState("");
  const { confirm, showSuccess, operationDialogs } = useOperationDialogs();
  const label = navigationItems.find((item) => item.href === section)?.label || "Rotas";
  const isRoutes = section === "/rotas";
  const isFuel = section === "/abastecimentos";
  const title = isRoutes ? "Nova rota" : isFuel ? "Novo abastecimento" : "Nova manutenção";

  function submitDemo(event: React.FormEvent) {
    event.preventDefault();
    setOpen(false);
    showSuccess({ title: isRoutes ? "Rota iniciada!" : isFuel ? "Abastecimento registrado!" : "Manutenção aberta!",
      description: "Demonstração visual concluída com dados fictícios.", details: [
        { label: "Veículo", value: vehicles[0].plate + " · " + vehicles[0].model },
        { label: isRoutes ? "Origem" : isFuel ? "Valor total" : "Serviço", value: isRoutes ? origin : isFuel ? "R$ " + total : service },
        { label: "Quilometragem", value: (km || "45230") + " km" },
      ] });
  }

  return (
    <div className="app-shell flex min-h-screen">
      {operationDialogs}
      <div className="hidden lg:block"><FleetSidebar role="admin" pathname={section} /></div>
      <div className="fleet-workspace">
        <header className="fleet-topbar"><div className="fleet-breadcrumb"><span>Grupo MM</span><ChevronRight size={13} /><span>{label}</span></div><div className="flex items-center gap-3"><ThemeToggle compact /><span className="fleet-account-avatar">AM</span><span className="hidden text-xs sm:block">Ana Martins<br /><small className="text-muted-foreground">Unidade Centro</small></span></div></header>
        <main className="fleet-main">
          <div className="mb-6 space-y-3">
            <div className="design-review-notice"><span><strong>Prévia visual</strong> · Dados fictícios. Nenhum registro é enviado.</span></div>
            <div className="flex flex-wrap gap-2" aria-label="Páginas da prévia">{navigationItems.map((item) => <Button key={item.href} size="sm" variant={section === item.href ? "default" : "outline"} onClick={() => setSection(item.href)}>{item.label}</Button>)}</div>
          </div>
          {section === "/gerenciamento" ? <ManagementContent isAdmin /> : <div className="app-page" key={section}>
            <PageHeader eyebrow="Sua operação" title={label} description={isRoutes ? "Organize as saídas, acompanhe a equipe e mantenha sua frota em movimento." : isFuel ? "Controle os registros de combustível, custos e consumo da frota." : "Acompanhe os serviços e a disponibilidade dos veículos."} actions={<Button onClick={() => setOpen(true)}><Plus size={17} />{title}</Button>} />
            <div className="grid gap-4 sm:grid-cols-3">
              <MetricCard label={isRoutes ? "Em andamento" : isFuel ? "Total do período" : "Em manutenção"} value={isRoutes ? "02" : isFuel ? "R$ 1.482,50" : "01"} helper="Dados de demonstração" icon={isRoutes ? Route : isFuel ? Fuel : Wrench} accent="blue" />
              <MetricCard label={isRoutes ? "Veículos disponíveis" : isFuel ? "Litros abastecidos" : "Concluídas no mês"} value={isRoutes ? "05" : isFuel ? "280,25 L" : "04"} helper="Dados de demonstração" icon={Gauge} accent="yellow" />
              <MetricCard label={isRoutes ? "Finalizadas no mês" : isFuel ? "Preço médio por litro" : "Custo no período"} value={isRoutes ? "38" : isFuel ? "R$ 5,29" : "R$ 850,00"} helper="Dados de demonstração" icon={isRoutes ? Route : isFuel ? Fuel : Wrench} accent="green" />
            </div>
            <div className="app-panel overflow-hidden">
              <div className="border-b border-border p-5"><h2 className="font-semibold">{isRoutes ? "Rotas em andamento" : "Registros recentes"}</h2><p className="mt-1 text-sm text-muted-foreground">Acompanhe os detalhes e as ações da operação.</p></div>
              <div className="flex flex-wrap items-center justify-between gap-4 p-5"><div><span className="app-chip mb-3">{isRoutes ? "Em rota" : isFuel ? "Registrado" : "Em manutenção"}</span><h3 className="font-semibold">MMF-2026 · Fiat Strada</h3><p className="mt-1 text-sm text-muted-foreground">Carlos Ferreira · Unidade Centro</p><p className="mt-3 text-sm">{isRoutes ? "Entrega → Cliente Centro" : isFuel ? "47,26 L · R$ 250,00" : "Revisão preventiva · Oficina Centro"}</p></div><Button variant="outline" onClick={async () => {
                if (await confirm({ title: "Confirmar ajuste?", description: "Confira os dados antes de concluir a operação.", confirmLabel: "Confirmar ajustes", details: [{ label: "Veículo", value: "MMF-2026" }, { label: "Motivo", value: "Conferência do registro de demonstração" }] })) showSuccess({ title: "Ajuste confirmado!", description: "Demonstração visual. Nenhum dado real foi alterado.", details: [{ label: "Veículo", value: "MMF-2026" }] });
              }}>Conferir confirmação</Button></div>
            </div>
          </div>}
        </main>
      </div>
      <nav className="fleet-mobile-nav lg:hidden" aria-label="Navegação da prévia"><div>{navigationItems.map(({ href, label: name, icon: Icon }) => <a key={href} href={href} className={section === href ? "is-active" : ""} onClick={(event) => { event.preventDefault(); setSection(href); }}><Icon size={19} /><span>{name}</span></a>)}</div></nav>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="fleet-record-dialog overflow-hidden p-0 sm:max-w-2xl">
          {isRoutes ? <div className="flex max-h-[90dvh] flex-col"><DialogHeader className="shrink-0 border-b border-border px-6 py-5"><DialogTitle>{title}</DialogTitle><DialogDescription>Selecione o veículo, o motorista e a finalidade da saída.</DialogDescription></DialogHeader><RouteStartForm vehicles={vehicles} drivers={drivers} vehicleId={vehicleId} driverId={driverId} origin={origin} destination={destination} startKm={km} onVehicleChange={setVehicleId} onDriverChange={setDriverId} onOriginChange={setOrigin} onDestinationChange={setDestination} onStartKmChange={setKm} onSubmit={submitDemo} onCancel={() => setOpen(false)} /></div> : <div className="flex max-h-[90dvh] flex-col">
            <DialogHeader className="border-b border-border px-6 py-5"><DialogTitle>{title}</DialogTitle><DialogDescription>Preencha os dados para conferir o novo formulário.</DialogDescription></DialogHeader>
            <FleetEntryForm sections={[
              { title: "Veículo e registro", fields: [
                { name: "vehicle", label: "Veículo", type: "select", required: true, value: vehicleId, onChange: setVehicleId, options: vehicles.map((v) => ({ value: v.id, label: v.plate + " · " + v.model })) },
                { name: "km", label: "Hodômetro (km)", inputMode: "decimal", required: true, value: km, onChange: setKm, placeholder: "Ex.: 45230" },
              ] },
              { title: isFuel ? "Dados do comprovante" : "Serviço e custos", fields: isFuel ? [
                { name: "total", label: "Valor total (R$)", required: true, inputMode: "decimal", value: total, onChange: setTotal, placeholder: "Ex.: 250,00" },
                { name: "price", label: "Preço por litro (R$)", required: true, inputMode: "decimal", value: price, onChange: setPrice, placeholder: "Ex.: 5,29" },
              ] : [
                { name: "service", label: "Tipo de manutenção", required: true, value: service, onChange: setService, placeholder: "Ex.: Revisão preventiva" },
                { name: "cost", label: "Custo total (R$)", required: true, inputMode: "decimal", value: total, onChange: setTotal, placeholder: "Ex.: 350,00" },
              ] },
            ]} summary={[{ label: "Veículo", value: vehicleId ? "MMF-2026 · Fiat Strada" : "Selecione um veículo" }]} error="" saving={false} submitLabel={isFuel ? "Registrar abastecimento" : "Abrir manutenção"} onSubmit={submitDemo} onCancel={() => setOpen(false)} />
          </div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}
