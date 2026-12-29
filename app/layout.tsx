import "./globals.css";

import { AuthProvider } from "@/context/AuthContext";
import { ThemeProvider } from "@/context/ThemeContext";

export const metadata = {
  title: "MM Frota",
  description: "Sistema de Gestao de Frota do Grupo MM",
};

export default function RootLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  return (
    <html lang="pt-br" suppressHydrationWarning>
      <body>
        <ThemeProvider>
          <AuthProvider>
            {process.env.NEXT_PUBLIC_MM_FROTA_READ_ONLY === "1" && (
              <div role="status" className="sticky top-0 z-[100] bg-amber-300 px-3 py-2 text-center text-xs font-bold text-slate-950">
                DADOS REAIS — Prévia local somente para consulta. Alterações bloqueadas. Não publicada.
              </div>
            )}
            {process.env.NEXT_PUBLIC_MM_FROTA_EMULATOR === "1" && (
              <div role="status" className="sticky top-0 z-[100] bg-amber-300 px-3 py-2 text-center text-xs font-bold text-slate-950">
                HOMOLOGAÇÃO — Dados fictícios. Nenhuma alteração na frota real.
              </div>
            )}
            {children}
          </AuthProvider>
        </ThemeProvider>
      </body>
    </html>
  );
}
