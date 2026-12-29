export interface RouteDistanceRecord {
  id: string;
  vehicleId: string;
  origem?: string | null;
  destino?: string | null;
  status: string;
  startKm: number;
  endKm?: number | null;
  distanceKm?: number | null;
  finishedAt?: string | null;
  endAt?: string | null;
  startAt?: string | null;
}

export interface RouteDistanceReview {
  routeId: string;
  startKm: number;
  endKm: number;
  distanceKm: number;
  destination: string | null;
  notes: string | null;
  averageKm: number | null;
  sampleCount: number;
  reference: string | null;
  aboveAveragePercent: number | null;
  warning: string | null;
}

const MIN_SAMPLE = 3;
const MAX_SAMPLE = 20;

export function parseClosingOdometer(value: string): number | null {
  const trimmed = value.trim();
  // Aceita decimal, mas não separadores de milhares nem notação científica.
  if (!/^\d+(?:[,.]\d{1,2})?$/.test(trimmed)) return null;
  const number = Number(trimmed.replace(",", "."));
  return Number.isFinite(number) && number >= 0 && number <= 1_000_000_000 ? number : null;
}

function normalizePlace(value?: string | null) {
  return (value ?? "").normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().replace(/\s+/g, " ").toLowerCase();
}

function historicalDistance(route: RouteDistanceRecord): number | null {
  const km = typeof route.endKm === "number" && Number.isFinite(route.startKm)
    ? route.endKm - route.startKm : route.distanceKm;
  return typeof km === "number" && Number.isFinite(km) && km > 0 && km <= 1_000_000_000 ? km : null;
}

export function buildRouteDistanceReview(route: RouteDistanceRecord, history: readonly RouteDistanceRecord[], endKm: number, destination: string | null, notes: string | null): RouteDistanceReview {
  if (!Number.isFinite(route.startKm) || route.startKm < 0 || !Number.isFinite(endKm) || endKm < route.startKm || endKm > 1_000_000_000) {
    throw new Error("O KM final precisa ser válido e igual ou maior que o KM inicial.");
  }
  const distanceKm = endKm - route.startKm;
  const finalDestination = normalizePlace(destination);
  const origin = normalizePlace(route.origem);
  const unique = new Map<string, RouteDistanceRecord>();
  for (const row of history) if (row.id !== route.id && row.status === "finalizada") unique.set(row.id, row);
  const valid = [...unique.values()].sort((a, b) => (b.finishedAt ?? b.endAt ?? b.startAt ?? "").localeCompare(a.finishedAt ?? a.endAt ?? a.startAt ?? ""))
    .flatMap((row) => { const km = historicalDistance(row); return km == null ? [] : [{ row, km }]; });
  const sameTrip = (row: RouteDistanceRecord) => Boolean(origin && finalDestination && normalizePlace(row.origem) === origin && normalizePlace(row.destino) === finalDestination);
  const groups = [
    { reference: "Mesmo veículo e trajeto", rows: valid.filter(({ row }) => row.vehicleId === route.vehicleId && sameTrip(row)) },
    { reference: "Mesmo trajeto", rows: valid.filter(({ row }) => sameTrip(row)) },
    { reference: "Histórico deste veículo", rows: valid.filter(({ row }) => row.vehicleId === route.vehicleId) },
  ];
  const selected = groups.find((group) => group.rows.length >= MIN_SAMPLE);
  const sample = selected?.rows.slice(0, MAX_SAMPLE) ?? [];
  const averageKm = sample.length ? sample.reduce((sum, row) => sum + row.km, 0) / sample.length : null;
  const aboveAveragePercent = averageKm !== null ? ((distanceKm - averageKm) / averageKm) * 100 : null;
  let warning: string | null = null;
  if (distanceKm === 0) warning = "O KM final é igual ao inicial. Confira se o veículo realmente não percorreu nenhuma distância.";
  else if (averageKm !== null && distanceKm > averageKm * 1.5 && distanceKm - averageKm >= 5) {
    warning = "A distância está significativamente acima da média das rotas comparáveis. Confira se não houve um dígito a mais ou uma leitura incorreta.";
  } else if (distanceKm >= 500 && averageKm === null) {
    warning = "A distância é de 500 km ou mais e não há histórico comparável suficiente. Confira o hodômetro antes de continuar.";
  }
  return { routeId: route.id, startKm: route.startKm, endKm, distanceKm, destination, notes, averageKm, sampleCount: sample.length, reference: selected?.reference ?? null, aboveAveragePercent, warning };
}
