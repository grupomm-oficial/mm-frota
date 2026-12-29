export const isReadOnlyPreview = process.env.NEXT_PUBLIC_MM_FROTA_READ_ONLY === "1";

if (isReadOnlyPreview && (process.env.NODE_ENV !== "development" || process.env.NEXT_PUBLIC_MM_FROTA_EMULATOR === "1")) {
  throw new Error("A visualizacao de dados reais somente leitura exige um servidor local de desenvolvimento separado.");
}

export const readOnlyMessage = "Prévia de dados reais: alterações estão bloqueadas. Use a versão publicada para operar a frota.";

export function guardMutation<T extends (...args: never[]) => unknown>(fn: T): T {
  if (!isReadOnlyPreview) return fn;
  return new Proxy(fn, {
    apply() { return Promise.reject(new Error(readOnlyMessage)); },
  });
}
