import {z} from "zod";
import {callFixtureRpc, parseSupabaseReportBundle, SupabaseHomologationError, type FixtureOptions} from "./supabase-report-homologation";
import {buildReportAnalytics} from "./reporting";

type Notes = string|null;
export type FleetCommand =
  | {action:"route.start";payload:{vehicleId:string;driverId:string;startKm:number;origem:Notes;destino:Notes;observacoes:Notes}}
  | {action:"route.finish";payload:{id:string;endKm:number;destino:Notes;observacoes:Notes;reviewStartKm:number;reviewVehicleId:string;reviewDriverId:string;reviewOrigem:Notes}}
  | {action:"route.cancel";payload:{id:string;reason:string}}
  | {action:"route.notes";payload:{id:string;expectedNotes:Notes;observacoes:Notes}}
  | {action:"fueling.create";payload:{vehicleId:string;date:string;odometerKm:number;liters:number;pricePerL:number;total:number;stationName:Notes}}
  | {action:"maintenance.start";payload:{vehicleId:string;date:string;odometerKm:number;cost:number;type:string;workshopName:Notes;notes:Notes}}
  | {action:"maintenance.complete";payload:{id:string;endKm:number}}
  | {action:"monthlyClosing.save";payload:{monthKey:string;expectedRevision:number;fingerprint:string;reason:string}};

const resultSchema=z.object({id:z.string().min(1),revision:z.number().int().positive().optional(),record:z.record(z.string(),z.unknown()).optional()});
const candidateSchema=z.object({revision:z.number().int().nonnegative(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),snapshot:z.object({snapshotVersion:z.literal(2),monthKey:z.string(),sourceBundle:z.unknown()})});

// Keep the SAME requestId when a network response is uncertain. Server receipt
// replay prevents duplicate writes; do not automatically retry with a new ID.
export async function executeFleetCommand(options:FixtureOptions,requestId:string,command:FleetCommand) {
  if (!z.uuid().safeParse(requestId).success) throw new SupabaseHomologationError("REJECTED");
  const {payload}=await callFixtureRpc(options,"execute_fleet_command",{action:command.action,request_id:requestId,payload:command.payload});
  const result=resultSchema.safeParse(payload);
  if(!result.success || (command.action==="monthlyClosing.save" ? !result.data.revision : !result.data.record)) throw new SupabaseHomologationError("INVALID_DATA");
  return result.data;
}

export async function prepareMonthlyClosing(options:FixtureOptions,monthKey:string) {
  const {payload,uid}=await callFixtureRpc(options,"prepare_month_closing",{month_key:monthKey});
  const result=candidateSchema.safeParse(payload);
  if(!result.success || result.data.snapshot.monthKey!==monthKey) throw new SupabaseHomologationError("INVALID_DATA");
  const bundle=parseSupabaseReportBundle(result.data.snapshot.sourceBundle,uid);
  const analytics=buildReportAnalytics({monthKey,vehicles:bundle.vehicles,routes:bundle.routes,refuels:bundle.refuels,maintenances:bundle.maintenances});
  return {revision:result.data.revision,fingerprint:result.data.fingerprint,analytics};
}

// Historical documents are returned unmodified. Snapshot format 2 is a frozen
// source bundle, rather than a recalculation from the current database.
export async function readMonthlyVersions(options:FixtureOptions,monthKey:string) {
  const {payload}=await callFixtureRpc(options,"read_closing_versions",{month_key:monthKey});
  const parsed=z.array(z.object({id:z.string(),revision:z.number().int().positive(),reason:z.string(),actorName:z.string(),createdAt:z.string(),snapshot:z.record(z.string(),z.unknown())})).safeParse(payload);
  if(!parsed.success) throw new SupabaseHomologationError("INVALID_DATA");
  return parsed.data;
}
