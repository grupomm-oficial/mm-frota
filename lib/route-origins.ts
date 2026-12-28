export const ROUTE_ORIGINS = ["Entrega", "Cobrança", "Venda", "Mídia", "Outros"] as const;

export function isRouteOrigin(value: string) {
  return ROUTE_ORIGINS.some((origin) => origin === value);
}
