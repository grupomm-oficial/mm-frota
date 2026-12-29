import Image from "next/image";
import { LoaderCircle } from "lucide-react";
import { cn } from "@/lib/utils";

export function FleetLoadingIndicator({
  title = "Carregando sua operação",
  description = "Aguarde enquanto preparamos os dados.",
  compact = false,
}: {
  title?: string;
  description?: string;
  compact?: boolean;
}) {
  return (
    <div
      role="status"
      aria-live="polite"
      className={cn(
        "flex w-full max-w-sm flex-col items-center gap-4 px-5 py-8 text-center",
        compact && "rounded-2xl border border-border bg-card shadow-sm",
      )}
    >
      <div className="relative flex h-16 w-16 items-center justify-center rounded-2xl border border-border bg-[#121c2b] p-1">
        <Image src="/mm-frota-logo.png" alt="" width={48} height={48} />
        <span className="absolute -bottom-2 -right-2 rounded-full border border-border bg-card p-1.5">
          <LoaderCircle
            size={16}
            className="text-[#937200] motion-safe:animate-spin dark:text-[#ffda00]"
          />
        </span>
      </div>
      <div className="mt-2 space-y-2">
        <p className="text-sm font-semibold text-foreground">{title}</p>
        <p className="text-xs leading-6 text-muted-foreground">{description}</p>
      </div>
    </div>
  );
}
