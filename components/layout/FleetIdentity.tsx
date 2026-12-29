import Image from "next/image";
import { cn } from "@/lib/utils";

/** Assinatura do produto, mantendo a marca original do Grupo MM. */
export function FleetIdentity({ className, tone = "light" }: { className?: string; tone?: "light" | "dark" }) {
  return (
    <span className={cn("fleet-identity", className)} data-tone={tone}>
      <span className="fleet-identity-mark" aria-hidden="true">
        <Image src="/mm-frota-logo.png" alt="" width={60} height={60} unoptimized />
      </span>
      <span className="fleet-identity-copy">
        <strong>MM <em>FROTA</em></strong>
        <small>Grupo MM · Gestão de frotas</small>
      </span>
    </span>
  );
}
