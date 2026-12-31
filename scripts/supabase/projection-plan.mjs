import { buildArchive, verifyArchive } from "./migration-contract.mjs";

// Pure, offline projection preflight. It never changes the source, invents
// missing historical facts, or exposes identifiers in the public summary.
const roots = new Set(["users","usernames","stores","vehicles","drivers","routes","fuelings","maintenances","monthlySummaries","auditLogs"]);
const tables = ["stores","users","memberships","usernames","vehicles","vehicle_responsibles","drivers","operations","routes","maintenances","fuelings","monthly_summaries","monthly_versions","legacy_monthly_summaries","legacy_login_indexes","audit_logs"];
const month = /^[0-9]{4}-(0[1-9]|1[0-2])$/;
function need(value, code) { if (!value) throw new Error(code); }
function plain(value) {
  if (value === null || typeof value === "string" || typeof value === "boolean") return value;
  if (value.t === "integer" || value.t === "number") {
    const n = Number(value.v);
    // The typed archive preserves all precision regardless of projection.
    if (!Number.isFinite(n) || (value.t === "integer" && !Number.isSafeInteger(n))) throw Error("NUMERIC_PRECISION");
    return n;
  }
  if (value.t === "timestamp") {
    const [s,ns]=value.v;
    // PostgreSQL has microsecond precision; source is retained in the archive.
    if (ns % 1000) throw Error("SUBMICROSECOND_DATE");
    const base=new Date(s*1000).toISOString();
    return base.replace(".000Z","."+String(ns/1000).padStart(6,"0")+"Z");
  }
  if (value.t === "array") return value.v.map(plain);
  if (value.t === "map") return Object.fromEntries(value.v.map(([k,v])=>[k,plain(v)]));
  throw Error("UNSUPPORTED_PROJECTED_TYPE");
}
const text=(x,required=false)=>{if(x==null&&!required)return null;need(typeof x==="string"&&(!required||x.trim().length>0),"INVALID_TEXT");return x;};
const numeric=(x,min=0,max=1e9,required=true)=>{if(x==null&&!required)return null;need(typeof x==="number"&&Number.isFinite(x)&&x>=min&&x<=max,"INVALID_NUMERIC");return x;};
const positive=(x,max)=>{need(typeof x==="number"&&x>0,"INVALID_NUMERIC");return numeric(x,0,max);};
const boolean=(x)=>{need(typeof x==="boolean","INVALID_ACTIVE");return x;};
export function normalizeHistoricalDate(x,required=true) {
  if(x==null&&!required)return null;
  need(typeof x==="string","INVALID_DATE");
  const m=/^(\d{4})-(\d{2})-(\d{2})(?:T(\d{2}):(\d{2})(?::(\d{2})(\.\d{1,6})?)?(Z|[+-]\d{2}:\d{2})?)?$/.exec(x);
  need(m,"INVALID_DATE");
  const [,year,mon,day,hour,minute,second,fraction,zone]=m;
  const y=Number(year),mo=Number(mon),d=Number(day),h=Number(hour??0),mi=Number(minute??0),sec=Number(second??0);
  const calendar=new Date(Date.UTC(y,mo-1,d));
  need(y>=1900&&calendar.getUTCFullYear()===y&&calendar.getUTCMonth()===mo-1&&calendar.getUTCDate()===d&&h<24&&mi<60&&sec<60,"INVALID_DATE");
  // datetime-local was written directly by the former form. Business dates
  // in this system from 2020 onward use the Sao Paulo/Brasilia offset -03.
  // Older offset-free timestamps are deliberately not guessed.
  need(zone||y>=2020,"AMBIGUOUS_HISTORICAL_TIMEZONE");
  const result=year+"-"+mon+"-"+day+"T"+(hour??"00")+":"+(minute??"00")+":"+(second??"00")+(fraction??"")+(zone??"-03:00");
  need(Number.isFinite(Date.parse(result)),"INVALID_DATE");
  return result;
}
const date=normalizeHistoricalDate;
const reference=(set,x,required=false)=>{const key=text(x,required);need(key===null||set.has(key),"MISSING_REFERENCE");return key;};

export function planProjection(documents, auth=null) {
  const archive=buildArchive(documents);
  // A JSON serialization round trip models JSONB representation; this is
  // not a substitute for actual PostgreSQL readback.
  verifyArchive(documents,JSON.parse(JSON.stringify(archive.rows)));
  const rows=Object.fromEntries(tables.map(t=>[t,[]]));
  const dispositions=new Map(), reasons={}, reviewReasons={}, rootCounts={};
  const compatibility={historicalReferences:0,blockedLoginIndexes:0,unversionedClosings:0,localDates:0,legacyCanceledRoutes:0};
  const legacyDefaults={active:0,derivedStores:0,passwordChangeFlag:0}, sourceRows=new Map(archive.rows.map(r=>[r.source_path,r]));
  const rootsByName=Object.fromEntries([...roots].map(r=>[r,archive.rows.filter(x=>x.root_collection===r&&x.parent_document_path===null)]));
  const users=new Set(),stores=new Set(),vehicles=new Set(),drivers=new Set();
  const storeNames=new Set(),openVehicles=new Set(),openDrivers=new Set();
  const mark=(r,disposition,target_table=null,target_id=null,reason=null)=>{
    need(!dispositions.has(r.source_path),"DUPLICATE_DISPOSITION");
    dispositions.set(r.source_path,{source_path:r.source_path,disposition,target_table,target_id,reason});
    const group=roots.has(r.root_collection)?r.root_collection:"other";
    rootCounts[group]??={projected:0,review_required:0,archive_only:0};
    rootCounts[group][disposition]++;
    if(reason){reasons[reason]=(reasons[reason]??0)+1;if(disposition==="review_required")reviewReasons[reason]=(reviewReasons[reason]??0)+1;}
  };
  // Decode only named fields. Unknown/complex metadata stays byte-for-byte in the archive.
  const f=(r,k)=>{const pair=r.typed_fields.v.find(([key])=>key===k);return pair?plain(pair[1]):undefined;};
  const active=(r)=>{const v=f(r,"active");if(v===undefined){legacyDefaults.active++;return true;}return boolean(v);};
  const checks=(r,fn)=>{const prior={...compatibility};try{fn();}catch(e){Object.assign(compatibility,prior);mark(r,"review_required",null,null,/^[A-Z_]+$/.test(e.message)?e.message:"INVALID_PROJECTION");}};
  const add=(r,table,row,reason=null)=>{rows[table].push(row);mark(r,"projected",table,r.document_id,reason);};
  // Preserve an exact historical identifier separately from live FKs.
  // This never creates a profile, driver, vehicle or permission.
  const historicalRef=(set,value,required=false,allow=true)=>{
    const key=text(value,required);
    if(!required&&typeof key==="string"&&!key.trim())return [null,null];
    if(key===null||set.has(key))return [key,null];
    need(allow,"MISSING_REFERENCE");
    compatibility.historicalReferences++;
    return [null,key];
  };
  const historicalDate=(value,required=true)=>{
    const result=date(value,required);
    if(typeof value==="string"&&result&&!/(Z|[+-]\d{2}:\d{2})$/.test(value))compatibility.localDates++;
    return result;
  };
  for(const r of rootsByName.stores)checks(r,()=>{const name=text(f(r,"name"),true);const enabled=active(r);add(r,"stores",{id:r.document_id,name,active:enabled});stores.add(r.document_id);});
  // Existing MM Frota stores are textual identifiers in profiles/records;
  // infer exact identifiers, not aliases or a current store for old records.
  for(const collection of ["users","vehicles","drivers","routes","fuelings","maintenances"])for(const r of rootsByName[collection]){
    try{const v=text(f(r,"storeId"));if(v&&v.trim())storeNames.add(v);}catch{/* per-row validation below */}
  }
  for(const id of storeNames)if(!stores.has(id)){
    // A store with a source record that failed validation must not be invented.
    if(sourceRows.has("stores/"+id))continue;
    rows.stores.push({id,name:id,active:true});stores.add(id);legacyDefaults.derivedStores++;
  }
  let passwordChangeRequired=0, passwordFlagInvalid=0;
  for(const r of rootsByName.users)checks(r,()=>{
    const role=f(r,"role"),name=text(f(r,"name"),true),email=text(f(r,"email")),username=text(f(r,"username")),store_id=reference(stores,f(r,"storeId")),enabled=active(r),flag=f(r,"mustChangePassword");
    need(role==="admin"||role==="user","INVALID_ROLE");
    if(flag===true)passwordChangeRequired++;
    if(flag!==undefined&&typeof flag!=="boolean"){passwordFlagInvalid++;throw Error("INVALID_PASSWORD_CHANGE_FLAG");}
    if(flag===undefined)legacyDefaults.passwordChangeFlag++;
    rows.memberships.push({user_id:r.document_id,role,active:enabled,store_id});
    add(r,"users",{id:r.document_id,name,email,username,must_change_password:flag===true});users.add(r.document_id);
  });
  for(const r of rootsByName.usernames)checks(r,()=>{
    const rawUid=f(r,"userId"),email=text(f(r,"email"),true);
    if(rawUid==null){
      // Some legacy indexes contain only email. Never derive account identity
      // from matching addresses; keep the exact original in the private archive.
      add(r,"legacy_login_indexes",{username:r.document_id,source_user_id:null,email,reason:"UID_NOT_RECORDED"},"BLOCKED_LEGACY_LOGIN");compatibility.blockedLoginIndexes++;return;
    }
    const user_id=text(rawUid,true);
    if(!users.has(user_id)){
      // An orphaned index cannot authenticate or confer permissions.
      add(r,"legacy_login_indexes",{username:r.document_id,source_user_id:user_id,email,reason:"PROFILE_NOT_FOUND"},"BLOCKED_LEGACY_LOGIN");compatibility.blockedLoginIndexes++;return;
    }
    const profile=rows.users.find(u=>u.id===user_id);
    need(profile.username===r.document_id&&profile.email===email,"LOGIN_INDEX_MISMATCH");
    add(r,"usernames",{username:r.document_id,user_id,email});
  });
  for(const r of rootsByName.vehicles)checks(r,()=>{
    const id=r.document_id,store_id=reference(stores,f(r,"storeId"),true),plate=text(f(r,"plate"),true),model=text(f(r,"model"),true),current_km=numeric(f(r,"currentKm"),0,1e9,false),enabled=active(r);
    const ids=f(r,"responsibleUserIds"),primary=f(r,"responsibleUserId");
    need(ids===undefined||ids===null||Array.isArray(ids),"INVALID_RESPONSIBLES");
    const all=new Set([...(ids??[]),...(primary?[primary]:[])]);
    const links=[...all].map(v=>({vehicle_id:id,user_id:reference(users,v,true)}));
    need(!rows.vehicles.some(x=>x.plate.replaceAll("-","").toUpperCase()===plate.replaceAll("-","").toUpperCase()),"DUPLICATE_PLATE");
    rows.vehicle_responsibles.push(...links);
    add(r,"vehicles",{id,store_id,plate,model,current_km,active:enabled});vehicles.add(id);
  });
  for(const r of rootsByName.drivers)checks(r,()=>{
    const id=r.document_id,name=text(f(r,"name"),true),store_id=reference(stores,f(r,"storeId")),enabled=active(r);
    const [responsible_user_id,historical_responsible_user_id]=historicalRef(users,f(r,"responsibleUserId"));
    add(r,"drivers",{id,name,store_id,responsible_user_id,historical_responsible_user_id,active:enabled},historical_responsible_user_id?"HISTORICAL_REFERENCE":null);drivers.add(id);
  });
  for(const collection of ["routes","maintenances"])for(const r of rootsByName[collection])checks(r,()=>{
    const kind=collection==="routes"?"route":"maintenance",id=r.document_id,route=kind==="route";
    const status=f(r,"status");
    need((route?["em_andamento","finalizada","cancelada"]:["em_andamento","concluida"]).includes(status),"INVALID_STATUS");
    const closed=status!=="em_andamento";
    const [vehicle_id,historical_vehicle_id]=historicalRef(vehicles,f(r,"vehicleId"),true,closed);
    const [driver_id,historical_driver_id]=route?historicalRef(drivers,f(r,"driverId"),true,closed):[null,null];
    const [responsible_user_id,historical_responsible_user_id]=historicalRef(users,f(r,"responsibleUserId"),false,closed);
    const store_id=reference(stores,f(r,"storeId"),true),start_km=numeric(f(r,route?"startKm":"odometerKm")),start_at=historicalDate(f(r,route?"startAt":"date"));
    const end_km=numeric(f(r,"endKm"),start_km,1e9,false),end_at=historicalDate(f(r,route?"endAt":"endDate"),false),canceled_at=route?historicalDate(f(r,"canceledAt"),false):null,cancel_reason=route?text(f(r,"cancelReason")):null;
    const legacy_cancellation=status==="cancelada"&&(canceled_at===null||!cancel_reason?.trim());
    if(status==="em_andamento")need(end_km===null&&end_at===null&&canceled_at===null&&cancel_reason===null,"OPEN_OPERATION_FIELDS");
    else if(status==="cancelada")need(end_km===null&&end_at===null&&(canceled_at===null||Date.parse(canceled_at)>=Date.parse(start_at)),"INVALID_CANCELLATION");
    else need(end_km!==null&&end_at!==null&&Date.parse(end_at)>=Date.parse(start_at)&&canceled_at===null&&cancel_reason===null,"INVALID_CLOSING");
    if(route&&status==="finalizada"){
      const km=f(r,"distanceKm");need(typeof km==="number"&&Math.abs(km-(end_km-start_km))<1e-6,"DISTANCE_MISMATCH");
    }
    const base={kind,id,vehicle_id,historical_vehicle_id,driver_id,historical_driver_id,store_id,responsible_user_id,historical_responsible_user_id,legacy_cancellation,vehicle_plate:text(f(r,"vehiclePlate"),true),vehicle_model:text(f(r,"vehicleModel"),true),driver_name:route?text(f(r,"driverName"),true):null,responsible_user_name:text(f(r,"responsibleUserName")),status,start_km,end_km,start_at,end_at,canceled_at,cancel_reason};
    const detail=route?{id,origem:text(f(r,"origem")),destino:text(f(r,"destino")),observacoes:text(f(r,"observacoes"))}:{id,type:text(f(r,"type")),workshop_name:text(f(r,"workshopName")),notes:text(f(r,"notes")),cost:numeric(f(r,"cost"),0,1e12)};
    if(status==="em_andamento"){
      need(!openVehicles.has(vehicle_id)&&(!driver_id||!openDrivers.has(driver_id)),"OPEN_OPERATION_CONFLICT");
      openVehicles.add(vehicle_id);if(driver_id)openDrivers.add(driver_id);
    }
    if(legacy_cancellation)compatibility.legacyCanceledRoutes++;
    rows.operations.push(base);add(r,collection,detail,legacy_cancellation?"LEGACY_CANCELLATION":historical_vehicle_id||historical_driver_id||historical_responsible_user_id?"HISTORICAL_REFERENCE":null);
  });
  for(const r of rootsByName.fuelings)checks(r,()=>{
    const [vehicle_id,historical_vehicle_id]=historicalRef(vehicles,f(r,"vehicleId"),true);
    const [responsible_user_id,historical_responsible_user_id]=historicalRef(users,f(r,"responsibleUserId"));
    add(r,"fuelings",{id:r.document_id,vehicle_id,historical_vehicle_id,store_id:reference(stores,f(r,"storeId"),true),responsible_user_id,historical_responsible_user_id,vehicle_plate:text(f(r,"vehiclePlate"),true),vehicle_model:text(f(r,"vehicleModel"),true),responsible_user_name:text(f(r,"responsibleUserName")),date:historicalDate(f(r,"date")),odometer_km:numeric(f(r,"odometerKm")),liters:positive(f(r,"liters"),1e6),price_per_l:positive(f(r,"pricePerLiter")??f(r,"pricePerL"),1e6),total:positive(f(r,"totalCost")??f(r,"total"),1e12),station_name:text(f(r,"stationName"))},historical_vehicle_id||historical_responsible_user_id?"HISTORICAL_REFERENCE":null);
  });
  for(const r of rootsByName.monthlySummaries)checks(r,()=>{
    const month_key=r.document_id,revision=f(r,"revision"),versionId=f(r,"versionId");
    if((revision===undefined||revision===0)&&versionId==null){
      need(month.test(month_key)&&(f(r,"monthKey")===undefined||f(r,"monthKey")===month_key),"INVALID_MONTHLY_SUMMARY");
      const total_km=numeric(f(r,"totalKmRodado"),0,1e12,false),total_liters=numeric(f(r,"totalLitros"),0,1e12,false);
      const fuel_cost=numeric(f(r,"totalCombustivel"),0,1e12,false),maintenance_cost=numeric(f(r,"totalManutencao"),0,1e12,false),total_cost=numeric(f(r,"totalCusto"),0,1e12,false);
      need([total_km,total_liters,fuel_cost,maintenance_cost,total_cost].some(x=>x!==null),"EMPTY_LEGACY_CLOSING");
      const hasVersions=archive.rows.some(x=>x.parent_document_path===r.source_path&&x.source_path.split("/")[2]==="versions");
      need(!hasVersions,"MONTHLY_HISTORY_MISMATCH");
      add(r,"legacy_monthly_summaries",{month_key,total_km,total_liters,fuel_cost,maintenance_cost,total_cost,typed_snapshot:r.typed_fields},"UNVERSIONED_LEGACY_CLOSING");
      compatibility.unversionedClosings++;return;
    }
    text(versionId,true);
    need(month.test(month_key)&&Number.isInteger(revision)&&revision>0&&revision<=2147483647&&f(r,"monthKey")===month_key,"INVALID_MONTHLY_SUMMARY");
    const versions=archive.rows.filter(x=>x.parent_document_path===r.source_path&&x.source_path.split("/").length===4&&x.source_path.split("/")[2]==="versions");
    const converted=versions.map(v=>{
      const rev=f(v,"revision"),reason=text(f(v,"reason"),true),analytics_json=text(f(v,"analyticsJson"),true);
      need(Number.isInteger(rev)&&rev>0&&rev<=2147483647&&f(v,"monthKey")===month_key&&reason.trim().length>=3&&reason.trim().length<=300,"INVALID_MONTHLY_VERSION");
      let snapshot;try{snapshot=JSON.parse(analytics_json);}catch{throw Error("INVALID_MONTHLY_SNAPSHOT");}
      need(snapshot&&typeof snapshot==="object"&&!Array.isArray(snapshot)&&snapshot.monthKey===month_key,"INVALID_MONTHLY_SNAPSHOT");
      return {month_key,revision:rev,id:v.document_id,reason,actor_id:reference(users,f(v,"actorId")),actor_name:text(f(v,"actorName"),true),created_at:date(f(v,"createdAt")),analytics_json};
    });
    need(new Set(converted.map(v=>v.revision)).size===converted.length&&converted.some(v=>v.revision===revision&&v.id===versionId)&&converted.every(v=>v.revision<=revision),"MONTHLY_HISTORY_MISMATCH");
    add(r,"monthly_summaries",{month_key,current_revision:revision});
    converted.forEach((v,i)=>{rows.monthly_versions.push(v);mark(versions[i],"projected","monthly_versions",v.id);});
  });
  for(const r of rootsByName.auditLogs)checks(r,()=>{
    // Preserve before/after in their original typed form instead of rounding
    // numeric values or converting timestamp/reference tags to plain JSON.
    const raw=k=>r.typed_fields.v.find(([key])=>key===k)?.[1]??null;
    add(r,"audit_logs",{id:r.document_id,target_collection:text(f(r,"targetCollection"),true),target_id:text(f(r,"targetId"),true),action:text(f(r,"action"),true),actor_id:reference(users,f(r,"actorId")),actor_name:text(f(r,"actorName")),occurred_at:date(f(r,"occurredAt")),before_data:raw("before"),after_data:raw("after")});
  });
  for(const r of archive.rows)if(!dispositions.has(r.source_path)){
    mark(r,roots.has(r.root_collection)?"review_required":"archive_only",null,null,roots.has(r.root_collection)?"UNPROJECTED_KNOWN_SUBCOLLECTION":"UNCLASSIFIED_COLLECTION");
  }
  need(dispositions.size===documents.length,"DISPOSITION_COUNT_MISMATCH");
  const authIds=auth===null?null:new Set(auth.map(a=>a.uid));
  const missingLoginIndex=rows.users.filter(u=>u.username&&!rows.usernames.some(i=>i.user_id===u.id&&i.username===u.username)).length;
  const accounts={sourceProfiles:rootsByName.users.length,projectedProfiles:rows.users.length,loginIndexes:rows.usernames.length,missingLoginIndex,passwordChangeRequired,passwordFlagInvalid,authExportPresent:authIds!==null,profilesMissingAuth:authIds===null?null:rows.users.filter(u=>!authIds.has(u.id)).length,authWithoutProfile:authIds===null?null:[...authIds].filter(id=>!users.has(id)).length};
  return {archive,rows,dispositions:[...dispositions.values()],summary:{archiveDocuments:archive.manifest.total,archiveRoundtripVerified:true,rootCounts,reasons,reviewReasons,tableCounts:Object.fromEntries(tables.map(t=>[t,rows[t].length])),legacyDefaults,compatibility,accounts,reviewRequired:[...dispositions.values()].filter(d=>d.disposition==="review_required").length,archiveOnly:[...dispositions.values()].filter(d=>d.disposition==="archive_only").length}};
}
