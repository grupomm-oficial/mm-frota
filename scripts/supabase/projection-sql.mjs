import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import { verifyArchive } from "./migration-contract.mjs";

const columns={
 stores:["id","name","active"],users:["id","name","email","username","must_change_password"],
 memberships:["user_id","role","active","store_id"],usernames:["username","user_id","email"],
 vehicles:["id","store_id","plate","model","current_km","active"],vehicle_responsibles:["vehicle_id","user_id"],
 drivers:["id","name","store_id","responsible_user_id","historical_responsible_user_id","active"],
 operations:["kind","id","vehicle_id","historical_vehicle_id","driver_id","historical_driver_id","store_id","responsible_user_id","historical_responsible_user_id","legacy_cancellation","vehicle_plate","vehicle_model","driver_name","responsible_user_name","status","start_km","end_km","start_at","end_at","canceled_at","cancel_reason"],
 routes:["id","origem","destino","observacoes"],maintenances:["id","type","workshop_name","notes","cost"],
 fuelings:["id","vehicle_id","historical_vehicle_id","store_id","responsible_user_id","historical_responsible_user_id","vehicle_plate","vehicle_model","responsible_user_name","date","odometer_km","liters","price_per_l","total","station_name"],
 monthly_summaries:["month_key","current_revision"],monthly_versions:["month_key","revision","id","reason","actor_id","actor_name","created_at","analytics_json"],
 legacy_monthly_summaries:["month_key","total_km","total_liters","fuel_cost","maintenance_cost","total_cost","typed_snapshot"],legacy_login_indexes:["username","source_user_id","email","reason"],
 audit_logs:["id","target_collection","target_id","action","actor_id","actor_name","occurred_at","before_data","after_data"],
};
export function literal(value){
 const json=JSON.stringify(value);let tag;
 do{tag="$mm"+randomUUID().replaceAll("-","")+"$";}while(json.includes(tag));
 return tag+json+tag+"::jsonb";
}
function block(body){let tag;do{tag="$block"+randomUUID().replaceAll("-","")+"$";}while(body.includes(tag));return "do "+tag+" begin "+body+" end "+tag+";";}
export function buildImportSql(plan,{database="mm_frota_fixture",commit=false}={}){
 if(!["mm_frota_fixture","mm_frota_private"].includes(database)||commit&&database!=="mm_frota_private")throw Error("UNSAFE_DATABASE");
 if(commit&&(plan.summary.reviewRequired!==0||plan.summary.archiveOnly!==0))throw Error("UNRESOLVED_PROJECTION");
 const batch=randomUUID(), statements=["begin;","set local statement_timeout='90s';","set local lock_timeout='5s';","set local search_path=pg_catalog;"];
 const maps={
  "mm_frota_import.batches":[{id:batch,source_sha256:plan.archive.manifest.source_sha256,expected_documents:plan.archive.manifest.total}],
  "mm_frota_import.documents":plan.archive.rows.map(r=>({batch_id:batch,...r})),
  ...Object.fromEntries(Object.keys(columns).map(t=>["mm_frota_ops."+t,plan.rows[t]])),
  "mm_frota_ops.projection_dispositions":plan.dispositions.map(r=>({batch_id:batch,...r})),
 };
 // Explicitly require an empty isolated fixture database. No destructive
 // action even if someone runs the file against the wrong local instance.
 const all=[...Object.keys(maps),"mm_frota_ops.identity_config"];
 statements.push(block("if current_database()<>'"+database+"' then raise exception 'NOT_FIXTURE'; end if; "+all.map(t=>"if exists(select 1 from "+t+") then raise exception 'NONEMPTY_FIXTURE'; end if;").join(" ")));
 const readback=["begin;","set local statement_timeout='90s';","set local search_path=pg_catalog;"];
 for(const [table,values] of Object.entries(maps)){
  if(!values.length)continue;
  const cols=columns[table.split(".")[1]]??Object.keys(values[0]);
  const list=cols.join(",");
  const expected="select "+list+" from jsonb_populate_recordset(null::"+table+","+literal(values)+")";
  statements.push("insert into "+table+"("+list+") "+expected+";");
  const actual="select "+list+" from "+table;
  const verify=block("if exists(("+actual+" except all "+expected+") union all ("+expected+" except all "+actual+")) then raise exception 'ROW_READBACK_MISMATCH'; end if;");
  statements.push(verify);readback.push(verify);
 }
 statements.push("set constraints all immediate;");
 const verifyArchiveSql="select jsonb_build_object('archiveRows',coalesce((select jsonb_agg(to_jsonb(d)-'batch_id' order by source_path) from mm_frota_import.documents d),'[]'::jsonb),'dispositions',(select count(*) from mm_frota_ops.projection_dispositions));";
 if(!commit)statements.push(verifyArchiveSql);readback.push(verifyArchiveSql,"rollback;");
 statements.push(commit?"commit;":"rollback;");
 return {sql:statements.join("\n"),readbackSql:readback.join("\n"),batch};
}
export function buildRollbackSql(plan){return buildImportSql(plan).sql;}
// For synthetic CI only at this phase. Real backup data never reaches CI.
// A future private localhost run needs an independently provisioned,
// disposable database with logging and network access reviewed first.
export function checkFixtureInPostgres(documents,plan){
 if(process.env.MM_FROTA_PROJECTION_SQL!=="1"||process.env.CI!=="true"||process.env.PGDATABASE!=="mm_frota_fixture"||process.env.PGHOST!=="127.0.0.1")throw Error("CI_FIXTURE_REQUIRED");
 const r=spawnSync("psql",["-X","-w","-q","-A","-t","-v","ON_ERROR_STOP=1"],{
  input:buildRollbackSql(plan),encoding:"utf8",maxBuffer:16*1024*1024,timeout:100000,
  env:{...process.env,PGHOST:"127.0.0.1",PGPORT:"5432",PGDATABASE:"mm_frota_fixture",PGUSER:"postgres"}
 });
 if(r.status!==0)throw Error("POSTGRES_FIXTURE_REJECTED");
 const output=JSON.parse(r.stdout.trim());
 verifyArchive(documents,output.archiveRows);
 if(output.dispositions!==documents.length)throw Error("POSTGRES_DISPOSITION_MISMATCH");
 return true;
}
