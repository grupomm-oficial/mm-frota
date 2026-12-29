import Link from "next/link";
import { ArrowRight, BarChart3, Car, History, Settings2, ShieldCheck, Users } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/button";

const modules = [
  { title: "Veículos", href: "/veiculos", icon: Car, category: "Cadastros", description: "Organize a frota, as lojas e os responsáveis de cada veículo." },
  { title: "Motoristas", href: "/motoristas", icon: Users, category: "Cadastros", description: "Gerencie a equipe e os vínculos dos motoristas com as unidades." },
  { title: "Histórico de rotas", href: "/rotas/realizadas", icon: History, category: "Consultas", description: "Consulte saídas concluídas, distâncias e motivos de cancelamento." },
  { title: "Relatórios", href: "/relatorios", icon: BarChart3, category: "Indicadores", description: "Acompanhe custos, consumo e o fechamento mensal da operação.", adminOnly: true },
  { title: "Usuários e acessos", href: "/admin/usuarios", icon: ShieldCheck, category: "Administração", description: "Gerencie os acessos ao sistema, as lojas e as permissões da equipe.", adminOnly: true },
  { title: "Configurações", href: "/configuracoes", icon: Settings2, category: "Preferências", description: "Ajuste as preferências de uso e a aparência do sistema." },
];

export function ManagementContent({ isAdmin, onNavigate }: { isAdmin: boolean; onNavigate?: (href: string) => void }) {
  return (
    <div className="app-page">
      <PageHeader eyebrow="Gestão da frota" title="Gerencial" description="Cadastros, histórico e administração. Tudo o que você precisa para organizar a operação, em um só lugar."
        actions={<Button asChild variant="outline"><Link href="/rotas" onClick={onNavigate ? event => { event.preventDefault(); onNavigate("/rotas"); } : undefined}>Ir para Rotas<ArrowRight size={16} /></Link></Button>}
      />
      <div className="fleet-management-grid">
        {modules.filter((module) => !("adminOnly" in module) || !module.adminOnly || isAdmin).map(({ title, href, icon: Icon, category, description }) => (
          <Link key={href} href={href} className="fleet-module-link" onClick={onNavigate ? event => { event.preventDefault(); onNavigate(href); } : undefined}>
            <span className="fleet-module-icon"><Icon size={22} strokeWidth={1.7} /></span>
            <div className="min-w-0"><small>{category}</small><h2>{title}</h2><p>{description}</p></div>
            <ArrowRight size={17} />
          </Link>
        ))}
      </div>
    </div>
  );
}
