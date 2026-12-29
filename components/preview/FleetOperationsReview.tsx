"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { BarChart3, Car, CheckCircle2, ChevronRight, Fuel, Gauge, History, Plus, Route, Search, Settings2, Users, Wrench } from "lucide-react";
import { FleetSidebar } from "@/components/layout/AppSidebar";
import { PageHeader } from "@/components/layout/PageHeader";
import { MetricCard } from "@/components/layout/MetricCard";
import { ThemeToggle } from "@/components/layout/ThemeToggle";
import { RouteStartForm } from "@/components/fleet/RouteStartForm";
import { FleetEntryForm } from "@/components/fleet/FleetEntryForm";
import { ManagementContent } from "@/components/fleet/ManagementContent";
import { RouteClosingReview, formatRouteKm } from "@/components/fleet/RouteClosingReview";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useOperationDialogs } from "@/components/ui/operation-dialogs";
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogDescription } from "@/components/ui/dialog";
import { navigationItems, pageNavigationItems, mobileNavigationIsActive } from "@/lib/navigation";
import { buildRouteDistanceReview, parseClosingOdometer, type RouteDistanceReview, type RouteDistanceRecord } from "@/lib/route-closing-review";

const vehicles = [{ id: "demo-1", plate: "MMF-2026", model: "Fiat Strada", storeId: "Unidade Centro", currentKm: 45230 }];
const drivers = [{ id: "demo-driver", name: "Carlos Ferreira", storeId: "Unidade Centro" }];
const exampleRoute: RouteDistanceRecord = { id: "visual-demo", vehicleId: "demo-1", origem: "Entrega", destino: "Unidade Centro", startKm: 45230, status: "em_andamento" };
const exampleHistory: RouteDistanceRecord[] = [28, 35, 30, 27, 30].map((distanceKm, i) => ({ ...exampleRoute, id: "history-" + i, status: "finalizada", startKm: 45000, endKm: 45000 + distanceKm }));

export function FleetOperationsReview({ initialSection = "/rotas" }: { initialSection?: string }) {
  const router = useRouter();
  const [section, setSection] = useState(initialSection);
  const [open, setOpen] = useState(false);
  const [vehicleId, setVehicleId] = useState("");
  const [driverId, setDriverId] = useState("");
  const [origin, setOrigin] = useState("");
  const [destination, setDestination] = useState("");
  const [km, setKm] = useState("");
  const [total, setTotal] = useState("");
  const [price, setPrice] = useState("");
  const [service, setService] = useState("");
  const [closeOpen, setCloseOpen] = useState(false);
  const [closeReview, setCloseReview] = useState<RouteDistanceReview | null>(null);
  const [demoEndKm, setDemoEndKm] = useState("45320");
  const [demoDestination, setDemoDestination] = useState("Unidade Centro");
  const [demoNotes, setDemoNotes] = useState("");
  const [demoError, setDemoError] = useState("");
  const [demoCompleted, setDemoCompleted] = useState(false);
  const { confirm, showSuccess, operationDialogs } = useOperationDialogs();
  const label = pageNavigationItems.find(item => item.href === section)?.label || "Rotas";
  const isRoutes = section === "/rotas";
  const isFuel = section === "/abastecimentos";
  const Icon = isRoutes ? Route : isFuel ? Fuel : Wrench;
  const title = isRoutes ? "Nova rota" : isFuel ? "Novo abastecimento" : "Nova manutenção";
  const isOperation = ["/rotas", "/abastecimentos", "/manutencoes"].includes(section);
  function navigate(href: string) {
    if (href === "/admin/usuarios") { router.push("/preview/design"); return; }
    setSection(href);
  }
  function openClosingDemo() {
    setDemoEndKm("45320"); setDemoDestination("Unidade Centro"); setDemoNotes(""); setDemoError(""); setCloseReview(null); setCloseOpen(true);
  }
  function openEntryDemo() {
    setVehicleId(""); setDriverId(""); setOrigin(""); setDestination("");
    setKm(""); setTotal(""); setPrice(""); setService(""); setOpen(true);
  }
  function reviewDemo(event: React.FormEvent) {
    event.preventDefault();
    const end = parseClosingOdometer(demoEndKm);
    if (end === null) { setDemoError("Digite o KM sem separador de milhares."); return; }
    try { setCloseReview(buildRouteDistanceReview(exampleRoute, exampleHistory, end, demoDestination, demoNotes)); setDemoError(""); }
    catch (error) { setDemoError(error instanceof Error ? error.message : "Confira o KM."); }
  }
  function confirmDemo() {
    if (!closeReview) return;
    setCloseOpen(false); setDemoCompleted(true);
    showSuccess({ title: "Rota concluída!", description: "Demonstração: nenhum dado real foi alterado.", details: [{ label: "Distância percorrida", value: formatRouteKm(closeReview.distanceKm) }, { label: "KM final", value: formatRouteKm(closeReview.endKm) }, { label: "Destino", value: closeReview.destination || "Não informado" }] });
  }
  function submitDemo(event: React.FormEvent) {
    event.preventDefault();
    setOpen(false);
    showSuccess({ title: isRoutes ? "Rota iniciada!" : isFuel ? "Abastecimento registrado!" : "Manutenção aberta!", description: "Demonstração visual com dados fictícios.", details: [{ label: "Veículo", value: vehicles[0].plate + " · " + vehicles[0].model }, { label: isRoutes ? "Origem" : isFuel ? "Valor total" : "Serviço", value: isRoutes ? origin : isFuel ? "R$ " + total : service }, { label: "Quilometragem", value: (km || "45230") + " km" }] });
  }
  const metrics = isRoutes ? [["Em andamento", demoCompleted ? "01" : "02", "Saídas ainda abertas"], ["Veículos disponíveis", demoCompleted ? "06" : "05", "Prontos para sair"], ["Finalizadas no mês", demoCompleted ? "39" : "38", "Histórico de demonstração"]] : isFuel ? [["Total do período", "R$ 1.482,50", "Custos de combustível"], ["Litros abastecidos", "280,25 L", "No período"], ["Preço médio por litro", "R$ 5,29", "Média calculada"]] : [["Em manutenção", "01", "Veículo indisponível"], ["Concluídas no mês", "04", "Serviços encerrados"], ["Custo no período", "R$ 850,00", "Manutenções registradas"]];

  return (
    <div className="app-shell flex min-h-screen">
      {operationDialogs}
      <div className="hidden lg:block"><FleetSidebar role="admin" pathname={section} onNavigate={navigate} /></div>
      <div className="fleet-workspace">
        <header className="fleet-topbar"><div className="fleet-breadcrumb"><span>Grupo MM</span><ChevronRight size={13} /><span>{label}</span></div><div className="flex items-center gap-3"><ThemeToggle compact /><span className="fleet-account-avatar">AM</span><span className="hidden text-xs sm:block">Ana Martins<br /><small className="text-muted-foreground">Unidade Centro</small></span></div></header>
        <main className="fleet-main">
          <div className="mb-5"><div className="design-review-notice"><span><strong>Prévia visual</strong> · Dados fictícios. Nenhum registro é enviado.</span></div></div>
          {section === "/gerenciamento" ? <ManagementContent isAdmin onNavigate={navigate} /> : !isOperation ? <SecondaryPreview key={section} section={section} /> : <div className="app-page">
            <PageHeader eyebrow="Operação da frota" title={isRoutes ? "Rotas da frota" : label} description={isRoutes ? "Inicie uma saída, acompanhe as rotas em andamento e registre o retorno." : isFuel ? "Registre os abastecimentos e acompanhe os gastos." : "Organize os serviços e acompanhe a disponibilidade dos veículos."} icon={Icon} actions={<Button size="lg" onClick={openEntryDemo}><Plus size={18} />{title}</Button>} />
            <div className="grid gap-3 sm:grid-cols-3">{metrics.map(([label, value, helper], i) => <MetricCard key={label} label={label} value={value} helper={helper} icon={i === 1 ? Gauge : Icon} accent={i === 0 ? "yellow" : i === 1 ? "green" : "blue"} />)}</div>
            <section className="app-panel overflow-hidden">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-border p-5"><div><h2 className="text-lg font-semibold">{isRoutes ? "Rotas em andamento" : "Registros recentes"}</h2><p className="mt-1 text-sm text-muted-foreground">{isRoutes ? "Finalize a rota após conferir a leitura do hodômetro." : "Acompanhe os detalhes da operação."}</p></div>{isRoutes && <Button variant="outline" size="sm" onClick={() => navigate("/rotas/realizadas")}>Ver histórico</Button>}</div>
              <div className="flex flex-wrap items-center justify-between gap-4 p-5"><div><span className="app-chip">{isRoutes ? demoCompleted ? "Concluída · demonstração" : "Em rota" : isFuel ? "Registrado" : "Em manutenção"}</span><h3 className="mt-3 text-lg font-semibold">MMF-2026 · Fiat Strada</h3><p className="mt-1 text-sm text-muted-foreground">Carlos Ferreira · Unidade Centro</p><p className="mt-3 text-sm">{isRoutes ? "Entrega → Unidade Centro · KM inicial 45.230" : isFuel ? "47,26 L · R$ 250,00" : "Revisão preventiva · Oficina Centro"}</p></div>
                {isRoutes ? <Button onClick={openClosingDemo}><CheckCircle2 size={16}/>{demoCompleted ? "Simular novamente" : "Finalizar rota"}</Button> : <Button variant="outline" onClick={async () => { if (await confirm({ title: "Conferir registro?", description: "Confira os dados antes de concluir a operação.", confirmLabel: "Confirmar", details: [{ label: "Veículo", value: "MMF-2026" }, { label: "Registro", value: isFuel ? "R$ 250,00" : "Revisão preventiva" }] })) showSuccess({ title: "Dados conferidos!", description: "Demonstração visual. Nenhum registro real foi alterado.", details: [{ label: "Veículo", value: "MMF-2026" }] }); }}>Conferir registro</Button>}
              </div>
            </section>
          </div>}
        </main>
      </div>
      <nav className="fleet-mobile-nav lg:hidden" aria-label="Navegação da prévia"><div>{navigationItems.map(({ href, label: name, icon: Icon }) => <a key={href} href={href} className={mobileNavigationIsActive(section, href) ? "is-active" : ""} aria-current={mobileNavigationIsActive(section, href) ? "page" : undefined} onClick={event => { event.preventDefault(); navigate(href); }}><Icon size={19} /><span>{name}</span></a>)}</div></nav>
      <Dialog open={closeOpen} onOpenChange={setCloseOpen}>
        <DialogContent className="fleet-close-dialog sm:max-w-xl">
          {closeReview ? <RouteClosingReview review={closeReview} vehicle="MMF-2026 · Fiat Strada" driver="Carlos Ferreira" origin="Entrega" saving={false} error={demoError} onBack={() => { setCloseReview(null); setDemoError(""); }} onConfirm={confirmDemo} /> : <>
            <DialogHeader><p className="fleet-review-step"><span>1 de 2</span> Dados do retorno</p><DialogTitle>Finalizar rota</DialogTitle><DialogDescription>Experimente a conferência com os dados fictícios preenchidos. Você pode alterar o KM final.</DialogDescription></DialogHeader>
            <FleetEntryForm padded={false} sections={[{ title: "Encerramento da rota", fields: [{ name: "end", label: "KM final", required: true, inputMode: "decimal", value: demoEndKm, onChange: setDemoEndKm, hint: "Exemplo: 45320. A média do histórico fictício é 30 km." }, { name: "destination", label: "Destino final", value: demoDestination, onChange: setDemoDestination }, { name: "notes", label: "Observações", type: "textarea", value: demoNotes, onChange: setDemoNotes }] }]} summary={[{ label: "Veículo", value: "MMF-2026 · Fiat Strada" }, { label: "Motorista", value: "Carlos Ferreira" }, { label: "KM inicial", value: "45.230 km" }, { label: "Distância calculada", value: parseClosingOdometer(demoEndKm) !== null && parseClosingOdometer(demoEndKm)! >= exampleRoute.startKm ? formatRouteKm(parseClosingOdometer(demoEndKm)! - exampleRoute.startKm) : "Informe um KM válido" }]} note="A rota só será encerrada depois da conferência." error={demoError} saving={false} submitLabel="Revisar finalização" cancelLabel="Voltar" onSubmit={reviewDemo} onCancel={() => setCloseOpen(false)} />
          </>}
        </DialogContent>
      </Dialog>
      <Dialog open={open} onOpenChange={setOpen}>
        <DialogContent className="fleet-record-dialog overflow-hidden p-0 sm:max-w-2xl">
          {isRoutes ? <div className="flex max-h-[90dvh] flex-col"><DialogHeader className="shrink-0 border-b border-border px-6 py-5"><DialogTitle>{title}</DialogTitle><DialogDescription>Selecione o veículo, o motorista e a finalidade da saída.</DialogDescription></DialogHeader><RouteStartForm vehicles={vehicles} drivers={drivers} vehicleId={vehicleId} driverId={driverId} origin={origin} destination={destination} startKm={km} onVehicleChange={setVehicleId} onDriverChange={setDriverId} onOriginChange={setOrigin} onDestinationChange={setDestination} onStartKmChange={setKm} onSubmit={submitDemo} onCancel={() => setOpen(false)} saving={false} error="" /></div> : <div className="flex max-h-[90dvh] flex-col">
            <DialogHeader className="border-b border-border px-6 py-5"><DialogTitle>{title}</DialogTitle><DialogDescription>Preencha os dados para conferir o formulário.</DialogDescription></DialogHeader>
            <FleetEntryForm sections={[{ title: "Veículo e registro", fields: [{ name: "vehicle", label: "Veículo", type: "select", value: vehicleId, onChange: setVehicleId, required: true, options: vehicles.map(v => ({ value: v.id, label: v.plate + " · " + v.model })) }, { name: "km", label: "Hodômetro (km)", inputMode: "decimal", required: true, value: km, onChange: setKm, placeholder: "Ex.: 45230" }] }, { title: isFuel ? "Dados do comprovante" : "Serviço e custos", fields: isFuel ? [{ name: "total", label: "Valor total (R$)", required: true, inputMode: "decimal", value: total, onChange: setTotal }, { name: "price", label: "Preço por litro (R$)", required: true, inputMode: "decimal", value: price, onChange: setPrice }] : [{ name: "service", label: "Tipo de manutenção", required: true, value: service, onChange: setService }, { name: "cost", label: "Custo total (R$)", required: true, inputMode: "decimal", value: total, onChange: setTotal }] }]} summary={[{ label: "Veículo", value: vehicleId ? "MMF-2026 · Fiat Strada" : "Selecione um veículo" }]} error="" saving={false} submitLabel={isFuel ? "Registrar abastecimento" : "Abrir manutenção"} onSubmit={submitDemo} onCancel={() => setOpen(false)} />
          </div>}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function SecondaryPreview({ section }: { section: string }) {
  const [search, setSearch] = useState("");
  const sections = {
    "/veiculos": { title: "Veículos do Grupo MM", description: "Consulte disponibilidade, hodômetro e unidade responsável.", icon: Car, stats: [["Frota cadastrada", "08"], ["Disponíveis", "05"], ["Em rota", "02"], ["Em manutenção", "01"]], columns: ["Veículo", "Unidade", "KM atual", "Situação"], rows: [["MMF-2026 · Fiat Strada", "Unidade Centro", "45.230 km", "Em rota"], ["MMF-2027 · Volkswagen Saveiro", "Unidade Norte", "28.410 km", "Disponível"], ["MMF-2028 · Fiat Toro", "Unidade Sul", "74.600 km", "Em manutenção"]] },
    "/motoristas": { title: "Motoristas", description: "Acompanhe a disponibilidade e os vínculos da equipe.", icon: Users, stats: [["Cadastrados", "12"], ["Ativos", "10"], ["Em rota", "02"], ["Inativos", "02"]], columns: ["Motorista", "Unidade", "Vínculo", "Situação"], rows: [["Carlos Ferreira", "Unidade Centro", "Responsável demo", "Em rota"], ["Mariana Costa", "Unidade Norte", "Responsável demo", "Disponível"], ["Rafael Oliveira", "Unidade Sul", "Responsável demo", "Inativo"]] },
    "/rotas/realizadas": { title: "Histórico de rotas", description: "Consulte as saídas encerradas, com destino e quilometragem.", icon: History, stats: [["Concluídas", "38"], ["Canceladas", "02"], ["KM do período", "1.245 km"], ["Média por rota", "32,8 km"]], columns: ["Veículo / motorista", "Destino", "Distância", "Situação"], rows: [["MMF-2026 · Carlos Ferreira", "Unidade Centro", "30 km", "Finalizada"], ["MMF-2027 · Mariana Costa", "Unidade Norte", "46 km", "Finalizada"], ["MMF-2028 · Rafael Oliveira", "Unidade Sul", "—", "Cancelada"]] },
    "/relatorios": { title: "Relatórios da frota", description: "Acompanhe custos, desempenho e fechamentos mensais.", icon: BarChart3, stats: [["Custo total", "R$ 2.332,50"], ["KM rodado", "1.245 km"], ["Combustível", "R$ 1.482,50"], ["Manutenção", "R$ 850,00"]], columns: ["Competência", "Quilometragem", "Custo", "Fechamento"], rows: [["Dezembro/2026", "1.245 km", "R$ 2.332,50", "Em aberto"], ["Novembro/2026", "1.382 km", "R$ 2.716,00", "Versão 2"], ["Outubro/2026", "1.106 km", "R$ 2.190,00", "Versão 1"]] },
  };
  const data = sections[section as keyof typeof sections];
  if (!data) return <div className="app-page"><PageHeader icon={Settings2} title="Configurações" description="Escolha o tema mais confortável para trabalhar."/><section className="app-panel p-6"><h2 className="text-lg font-semibold">Aparência do sistema</h2><p className="mt-2 mb-5 text-muted-foreground">Alterar o modo claro ou escuro.</p><ThemeToggle /></section></div>;
  const rows = data.rows.filter(row => row.join(" ").toLocaleLowerCase("pt-BR").includes(search.toLocaleLowerCase("pt-BR")));
  return <div className="app-page"><PageHeader icon={data.icon} title={data.title} description={data.description}/><div className="grid grid-cols-2 gap-3 xl:grid-cols-4">{data.stats.map(([label,value],i) => <MetricCard key={label} label={label} value={value} icon={data.icon} accent={i === 0 ? "yellow" : i === 1 ? "green" : "blue"}/>)}</div><section className="app-panel overflow-hidden"><div className="flex flex-wrap items-center justify-between gap-4 border-b border-border p-5"><div><h2 className="font-semibold text-lg">{section === "/relatorios" ? "Fechamentos mensais" : "Registros"}</h2><p className="text-sm text-muted-foreground">Dados de demonstração</p></div><div className="relative w-full sm:w-64"><Search className="absolute left-3 top-3.5 text-muted-foreground" size={17}/><Input className="pl-10" value={search} onChange={e => setSearch(e.target.value)} placeholder="Buscar registros" aria-label="Buscar registros" /></div></div><div className="overflow-x-auto"><table className="app-table min-w-[540px] w-full"><thead><tr>{data.columns.map(column => <th key={column} className="text-left">{column}</th>)}</tr></thead><tbody>{rows.map(row => <tr key={row[0]} className="border-b border-border">{row.map((value,i) => <td key={i}>{i === 0 ? <strong>{value}</strong> : i === row.length - 1 ? <span className="app-chip">{value}</span> : value}</td>)}</tr>)}</tbody></table>{!rows.length && <p className="p-6 text-center text-muted-foreground">Nenhum registro encontrado.</p>}</div></section></div>;
}
