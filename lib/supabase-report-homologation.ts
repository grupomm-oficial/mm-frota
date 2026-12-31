import { z } from "zod";
import { buildReportAnalytics, type ReportVehicleRecord, type ReportRouteRecord, type ReportRefuelRecord, type ReportMaintenanceRecord } from "./reporting";

// Deliberately separate from the live Firestore repository and AuthContext.
// Only the local fixture gateway is allowed in this phase; no hosted project.
export type FixtureSession = { currentUser: { uid: string; getIdToken(forceRefresh?: boolean): Promise<string> } | null };
export type FixtureOptions = { enabled:boolean; apiUrl:string; session:FixtureSession; fetcher?:typeof fetch };
const nullableText = z.string().nullable();
const id = z.string().min(1);
const km = z.number().finite().nonnegative().max(1_000_000_000);
const amount = z.number().finite().nonnegative().max(1_000_000_000_000);
const date = z.string().refine(value => Number.isFinite(Date.parse(value)), "Invalid date");
const rows = <T extends z.ZodType>(schema: T) => z.array(schema).max(20_000);
const shared = z.object({ id, vehicle_id: id, vehicle_plate: nullableText, vehicle_model: nullableText, store_id: id,
  responsible_user_id: nullableText, responsible_user_name: nullableText });
const bundleSchema = z.object({
  schemaVersion: z.literal(1),
  profile: z.object({ id, active: z.literal(true), role: z.enum(["admin", "user"]), storeId: nullableText }),
  vehicles: rows(z.object({ id, plate: id, model: id, store_id: id, current_km: km.nullable(),
    responsibles: rows(z.object({ id, name: nullableText })) })),
  routes: rows(shared.extend({ driver_id: id, driver_name: nullableText, start_km: km, end_km: km.nullable(), distance_km: km.nullable(),
    start_at: date, end_at: date.nullable(), canceled_at: date.nullable(), legacy_cancellation:z.boolean().default(false), status: z.enum(["em_andamento", "finalizada", "cancelada"]) })),
  fuelings: rows(shared.extend({ liters: amount.positive(), total: amount.positive(), price_per_l: amount.positive(),
    odometer_km: km, date, station_name: nullableText })),
  maintenances: rows(shared.extend({ cost: amount, type: nullableText, odometer_km: km, end_km: km.nullable(),
    date, end_date: date.nullable(), status: z.enum(["em_andamento", "concluida"]) })),
});

export class SupabaseHomologationError extends Error {
  constructor(public readonly code: "DISABLED" | "SESSION" | "TRANSPORT" | "FORBIDDEN" | "INVALID_DATA" | "CONFLICT" | "REJECTED") {
    super(`Homologação Supabase: ${code}`);
    this.name = "SupabaseHomologationError";
  }
}

function unique(items: {id: string}[]) {
  if (new Set(items.map(item => item.id)).size !== items.length) throw new SupabaseHomologationError("INVALID_DATA");
}

export function parseSupabaseReportBundle(payload: unknown, expectedUid: string) {
  const result = bundleSchema.safeParse(payload);
  if (!result.success) throw new SupabaseHomologationError("INVALID_DATA");
  const b = result.data;
  if (b.profile.id !== expectedUid) throw new SupabaseHomologationError("SESSION");
  for (const entries of [b.vehicles, b.routes, b.fuelings, b.maintenances]) unique(entries);
  // Do not substitute the current vehicle/store for historical snapshots.
  // Missing labels are an explicit projection issue, not a fabricated value.
  for (const entry of [...b.routes, ...b.fuelings, ...b.maintenances]) {
    if (!entry.vehicle_plate || !entry.vehicle_model) throw new SupabaseHomologationError("INVALID_DATA");
  }
  const vehicles: ReportVehicleRecord[] = b.vehicles.map(v => ({ id: v.id, plate: v.plate, model: v.model,
    storeId: v.store_id, currentKm: v.current_km ?? undefined, responsibleUserIds: v.responsibles.map(r => r.id),
    responsibleUsers: v.responsibles.flatMap(r => r.name ? [{id:r.id,name:r.name}] : []) }));
  const routes: ReportRouteRecord[] = b.routes.map(r => {
    if (r.status === "finalizada" && (r.end_km === null || r.distance_km === null || r.end_at === null ||
      r.end_km < r.start_km || Math.abs(r.distance_km - (r.end_km-r.start_km)) > 1e-6)) throw new SupabaseHomologationError("INVALID_DATA");
    if (r.status === "cancelada" && !r.canceled_at && !r.legacy_cancellation) throw new SupabaseHomologationError("INVALID_DATA");
    return { id:r.id, vehicleId:r.vehicle_id, vehiclePlate:r.vehicle_plate!, vehicleModel:r.vehicle_model!, storeId:r.store_id,
      driverId:r.driver_id, driverName:r.driver_name ?? undefined, responsibleUserId:r.responsible_user_id ?? undefined,
      responsibleUserName:r.responsible_user_name, startKm:r.start_km, endKm:r.end_km, distanceKm:r.distance_km,
      startAt:r.start_at, endAt:r.end_at, canceledAt:r.canceled_at, status:r.status };
  });
  const refuels: ReportRefuelRecord[] = b.fuelings.map(f => ({ id:f.id, vehicleId:f.vehicle_id, vehiclePlate:f.vehicle_plate!,
    vehicleModel:f.vehicle_model!, storeId:f.store_id, liters:f.liters, totalCost:f.total, pricePerLiter:f.price_per_l,
    odometerKm:f.odometer_km, date:f.date, stationName:f.station_name, responsibleUserId:f.responsible_user_id ?? undefined,
    responsibleUserName:f.responsible_user_name }));
  const maintenances: ReportMaintenanceRecord[] = b.maintenances.map(m => ({ id:m.id, vehicleId:m.vehicle_id,
    vehiclePlate:m.vehicle_plate!, vehicleModel:m.vehicle_model!, storeId:m.store_id, cost:m.cost, type:m.type ?? undefined,
    status:m.status, date:m.date, endDate:m.end_date, odometerKm:m.odometer_km, endKm:m.end_km,
    responsibleUserId:m.responsible_user_id ?? undefined, responsibleUserName:m.responsible_user_name }));
  return { profile:b.profile, vehicles, routes, refuels, maintenances };
}

export async function callFixtureRpc(options: FixtureOptions, rpc: "read_report_bundle" | "execute_fleet_command" | "prepare_month_closing" | "read_closing_versions" | "read_ui_bundle" | "execute_catalog_command", body?: object) {
  if (!options.enabled || process.env.NODE_ENV === "production") throw new SupabaseHomologationError("DISABLED");
  let base: URL;
  try { base = new URL(options.apiUrl); } catch { throw new SupabaseHomologationError("DISABLED"); }
  if (base.protocol !== "http:" || base.hostname !== "127.0.0.1" || base.port !== "3099" ||
      base.pathname !== "/" || base.username || base.password || base.search || base.hash) throw new SupabaseHomologationError("DISABLED");
  const user = options.session.currentUser;
  if (!user) throw new SupabaseHomologationError("SESSION");
  let token: string;
  try { token = await user.getIdToken(false); } catch { throw new SupabaseHomologationError("SESSION"); }
  if (!/^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/.test(token) || options.session.currentUser !== user) {
    throw new SupabaseHomologationError("SESSION");
  }
  // This check is NOT authentication. It prevents a real Firebase token from
  // ever being sent to the fixture gateway. The gateway verifies signatures.
  try {
    const segment = token.split(".")[1].replace(/-/g,"+").replace(/_/g,"/");
    const claims = JSON.parse(atob(segment));
    if (claims.iss !== "https://fixture.invalid" || claims.aud !== "fixture" || claims.sub !== user.uid) throw new Error();
  } catch { throw new SupabaseHomologationError("SESSION"); }
  let response: Response;
  try {
    response = await (options.fetcher ?? fetch)(new URL(`rpc/${rpc}`,base), {
      method:body ? "POST" : "GET", headers:{ Authorization:`Bearer ${token}`, "Accept-Profile":"mm_frota_api", "Content-Profile":"mm_frota_api", Accept:"application/json", ...(body ? {"Content-Type":"application/json"} : {}) },
      ...(body ? {body:JSON.stringify(body)} : {}),
      cache:"no-store", redirect:"error", credentials:"omit", signal:AbortSignal.timeout(15000),
    });
  } catch { throw new SupabaseHomologationError("TRANSPORT"); }
  if (response.status === 401 || response.status === 403) throw new SupabaseHomologationError("FORBIDDEN");
  if (!response.ok) {
    let code:unknown;
    try { code=(await response.json()).code; } catch { /* no trusted error body */ }
    if (code==="40001" || code==="23505") throw new SupabaseHomologationError("CONFLICT");
    if (typeof code==="string" && (code.startsWith("22") || code==="23514")) throw new SupabaseHomologationError("REJECTED");
    throw new SupabaseHomologationError("TRANSPORT");
  }
  let payload: unknown;
  try { payload = await response.json(); } catch { throw new SupabaseHomologationError("INVALID_DATA"); }
  if (options.session.currentUser !== user) throw new SupabaseHomologationError("SESSION");
  return {payload,uid:user.uid};
}

export async function loadSupabaseReportHomologation(options: FixtureOptions & {monthKey:string}) {
  const {payload,uid}=await callFixtureRpc(options,"read_report_bundle");
  const bundle = parseSupabaseReportBundle(payload,uid);
  return { ...bundle, analytics:buildReportAnalytics({ monthKey:options.monthKey, vehicles:bundle.vehicles,
    routes:bundle.routes, refuels:bundle.refuels, maintenances:bundle.maintenances }) };
}
