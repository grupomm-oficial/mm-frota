import {z} from "zod";
import {callFixtureRpc,parseSupabaseReportBundle,SupabaseHomologationError,type FixtureOptions} from "./supabase-report-homologation";

const id=z.string().min(1), text=z.string().nullable(), active=z.boolean(), revision=z.number().int().positive();
const schema=z.object({report:z.unknown(),stores:z.array(z.object({id,name:id,active})),
  vehicles:z.array(z.object({id,plate:id,model:id,storeId:id,active,currentKm:z.number().nonnegative().nullable(),revision,status:z.enum(["disponivel","em_rota","manutencao"]),responsibleIds:z.array(id)})),
  drivers:z.array(z.object({id,name:id,storeId:text,active,revision,responsibleId:text,busy:z.boolean()})),
  routeDetails:z.array(z.object({id,origem:text,destino:text,observacoes:text,cancelReason:text})),
  maintenanceDetails:z.array(z.object({id,workshopName:text,notes:text})),
  users:z.array(z.object({id,name:id,role:z.enum(["admin","user"]),active,storeId:text}))});

export function parseUiBundle(raw:unknown,uid:string) {
  const value=schema.safeParse(raw);
  if(!value.success) throw new SupabaseHomologationError("INVALID_DATA");
  const data=value.data, report=parseSupabaseReportBundle(data.report,uid);
  for(const list of [data.stores,data.vehicles,data.drivers,data.routeDetails,data.maintenanceDetails,data.users]) {
    if(list.length>20000 || new Set(list.map(x=>x.id)).size!==list.length) throw new SupabaseHomologationError("INVALID_DATA");
  }
  if(report.profile.role!=="admin"&&data.users.length) throw new SupabaseHomologationError("INVALID_DATA");
  const reportVehicleIds=new Set(report.vehicles.map(v=>v.id));
  if(data.vehicles.length!==report.vehicles.length||data.vehicles.some(v=>!reportVehicleIds.has(v.id))) throw new SupabaseHomologationError("INVALID_DATA");
  const routeDetails=new Map(data.routeDetails.map(x=>[x.id,x]));
  const maintenanceDetails=new Map(data.maintenanceDetails.map(x=>[x.id,x]));
  const routes=report.routes.map(r=>{const detail=routeDetails.get(r.id);if(!detail)throw new SupabaseHomologationError("INVALID_DATA");return {...r,...detail}});
  const maintenances=report.maintenances.map(m=>{const detail=maintenanceDetails.get(m.id);if(!detail)throw new SupabaseHomologationError("INVALID_DATA");return {...m,...detail}});
  return {...data,report:{...report,routes,maintenances}};
}
export type UiBundle=ReturnType<typeof parseUiBundle>;
export async function loadUiBundle(options:FixtureOptions) {const {payload,uid}=await callFixtureRpc(options,"read_ui_bundle");return parseUiBundle(payload,uid);}
type VehicleFields={plate:string;model:string;storeId:string;currentKm:number;active:boolean;responsibleIds:string[]};
type DriverFields={name:string;storeId:string;active:boolean;responsibleId:string|null};
export type CatalogCommand=
  | {action:"vehicle.create";payload:VehicleFields}
  | {action:"vehicle.update";payload:VehicleFields&{id:string;expectedRevision:number;expectedKm:number|null}}
  | {action:"driver.create";payload:DriverFields}
  | {action:"driver.update";payload:DriverFields&{id:string;expectedRevision:number}};
export async function executeCatalogCommand(options:FixtureOptions,requestId:string,command:CatalogCommand) {
  if(!z.uuid().safeParse(requestId).success)throw new SupabaseHomologationError("REJECTED");
  const {payload}=await callFixtureRpc(options,"execute_catalog_command",{action:command.action,request_id:requestId,payload:command.payload});
  const result=z.object({id,record:z.record(z.string(),z.unknown())}).safeParse(payload);
  if(!result.success)throw new SupabaseHomologationError("INVALID_DATA");
  return result.data;
}
