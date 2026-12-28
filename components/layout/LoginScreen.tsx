"use client";

import Image from "next/image";
import {
  ArrowRight,
  Eye,
  EyeOff,
  Fuel,
  Gauge,
  LoaderCircle,
  Route,
  ShieldCheck,
} from "lucide-react";
import { Input } from "@/components/ui/input";
import { Button } from "@/components/ui/button";
import { StatusBanner } from "./StatusBanner";
import { ThemeToggle } from "./ThemeToggle";

type Props = {
  username: string;
  password: string;
  error: string;
  busy: boolean;
  showPassword: boolean;
  onUsername: (value: string) => void;
  onPassword: (value: string) => void;
  onTogglePassword: () => void;
  onSubmit: (event: React.FormEvent<HTMLFormElement>) => void;
};
export function LoginScreen(props: Props) {
  return (
    <main className="fleet-login">
      <section
        className="fleet-login-story"
        aria-label="MM Frota, gestão de frotas do Grupo MM"
      >
        <div className="fleet-login-brand">
          <Image
            src="/mm-frota-logo.png"
            alt="Grupo MM"
            width={54}
            height={54}
            priority
          />
          <div>
            <strong>MM Frota</strong>
            <span>GESTÃO DE FROTAS · GRUPO MM</span>
          </div>
        </div>
        <div className="fleet-login-story-content">
          <span className="fleet-login-eyebrow">
            <span />
            Sua operação em um só lugar
          </span>
          <h1>
            Sua frota.
            <br />
            <span>Sob controle.</span>
          </h1>
          <p>
            Mais clareza para acompanhar veículos, cuidar da equipe e manter a
            operação em movimento.
          </p>
          <div className="fleet-login-benefits">
            {[
              {
                icon: Route,
                title: "Operação organizada",
                text: "Rotas, motoristas e veículos conectados.",
              },
              {
                icon: Fuel,
                title: "Custos à vista",
                text: "Abastecimentos e manutenções no mesmo lugar.",
              },
              {
                icon: Gauge,
                title: "Decisões com contexto",
                text: "Indicadores para acompanhar o dia a dia.",
              },
            ].map(({ icon: Icon, title, text }) => (
              <div key={title}>
                <span>
                  <Icon size={19} strokeWidth={1.6} />
                </span>
                <div>
                  <h2>{title}</h2>
                  <p>{text}</p>
                </div>
              </div>
            ))}
          </div>
        </div>
        <p className="fleet-login-story-footer">
          Grupo MM · Gestão que acompanha a sua operação.
        </p>
      </section>
      <section className="fleet-login-access">
        <div className="absolute right-5 top-5">
          <ThemeToggle compact />
        </div>
        <div className="fleet-login-form">
          <div className="mb-9 flex items-center gap-3 lg:hidden">
            <Image
              src="/mm-frota-logo.png"
              alt="Grupo MM"
              width={45}
              height={45}
              priority
            />
            <span className="text-xl font-semibold tracking-tight">
              MM Frota
            </span>
          </div>
          <p className="fleet-page-eyebrow">BEM-VINDO AO MM FROTA</p>
          <h2 className="text-[30px] font-semibold tracking-tight">
            Acesse sua operação
          </h2>
          <p className="mt-3 text-sm leading-6 text-muted-foreground">
            Entre com o usuário e a senha fornecidos pela sua unidade.
          </p>
          <form onSubmit={props.onSubmit} className="mt-8 space-y-5">
            <div>
              <label htmlFor="login-username" className="form-label">
                Usuário
              </label>
              <Input
                id="login-username"
                name="username"
                autoComplete="username"
                autoCapitalize="none"
                spellCheck={false}
                value={props.username}
                onChange={(event) => props.onUsername(event.target.value)}
                placeholder="Seu nome de usuário"
                required
                disabled={props.busy}
                className="h-12"
              />
            </div>
            <div>
              <label htmlFor="login-password" className="form-label">
                Senha
              </label>
              <div className="relative">
                <Input
                  id="login-password"
                  name="password"
                  type={props.showPassword ? "text" : "password"}
                  autoComplete="current-password"
                  value={props.password}
                  onChange={(event) => props.onPassword(event.target.value)}
                  placeholder="Sua senha de acesso"
                  required
                  disabled={props.busy}
                  className="h-12 pr-12"
                />
                <Button
                  type="button"
                  variant="ghost"
                  size="icon-sm"
                  className="absolute right-2 top-2"
                  onClick={props.onTogglePassword}
                  aria-label={
                    props.showPassword ? "Ocultar senha" : "Mostrar senha"
                  }
                >
                  {props.showPassword ? <EyeOff /> : <Eye />}
                </Button>
              </div>
            </div>
            {props.error && (
              <StatusBanner tone="error">{props.error}</StatusBanner>
            )}
            <Button
              type="submit"
              className="h-12 w-full justify-between px-4"
              disabled={props.busy}
            >
              <span>
                {props.busy ? "Validando acesso…" : "Entrar no sistema"}
              </span>
              {props.busy ? (
                <LoaderCircle className="animate-spin" />
              ) : (
                <ArrowRight size={17} />
              )}
            </Button>
          </form>
          <div className="mt-7 rounded-xl border border-border bg-muted/40 px-4 py-3.5">
            <p className="text-xs font-medium">Precisa de ajuda para entrar?</p>
            <p className="mt-1 text-xs leading-5 text-muted-foreground">
              Solicite a recuperação de acesso ao administrador da sua unidade.
            </p>
          </div>
          <div className="mt-8 flex items-center gap-2 text-[11px] text-muted-foreground">
            <ShieldCheck size={14} />
            Acesso exclusivo para a equipe autorizada.
          </div>
        </div>
        <p className="fleet-login-legal">
          MM Frota · Sistema de gestão do Grupo MM
        </p>
      </section>
    </main>
  );
}
