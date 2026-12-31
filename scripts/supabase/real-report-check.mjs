import { buildReportAnalytics,getMonthKeyFromIso,getRouteReferenceDate } from "../../lib/reporting.ts";
import { parseSupabaseReportBundle } from "../../lib/supabase-report-homologation.ts";
import { normalizeHistoricalDate } from "./projection-plan.mjs";
const need=(ok,code)=>{if(!ok)throw Error(code);};
const raw=v=>{
 if(v===null||typeof v==="string"||typeof v==="boolean")return v;
 if(v?.t==="integer"||v?.t==="number")return Number(v.v);
 if(v?.t==="timestamp")return new Date(v.v[0]*1000+Math.floor(v.v[1]/1e6)).toISOString();
 if(v?.t==="array")return v.v.map(raw);
 if(v?.t==="map")return Object.fromEntries(v.v.map(([k,x])=>[k,raw(x)]));
 return undefined;
};
const date=v=>v==null?null:normalizeHistoricalDate(v);
const numberOrNull=v=>v==null?null:Number(v);
const sameIds=(a,b)=>a.length===b.length&&JSON.stringify(a.map(v=>v.id).sort())===JSON.stringify(b.map(v=>v.id).sort());
function sourceRecords(documents){
 const vehicles=[],routes=[],refuels=[],maintenances=[];
 for(const d of documents){
  const [root,id,...nested]=d.path.split("/");
  if(nested.length||!["vehicles","routes","fuelings","maintenances"].includes(root))continue;
  const x=raw(d.fields);
  if(root==="vehicles"){vehicles.push({id,plate:x.plate,model:x.model,storeId:x.storeId,currentKm:Number(x.currentKm??0),responsibleUserId:x.responsibleUserId,responsibleUserName:x.responsibleUserName,responsibleUserIds:x.responsibleUserIds,responsibleUsers:x.responsibleUsers});continue;}
  const shared={id,vehicleId:x.vehicleId,vehiclePlate:x.vehiclePlate,vehicleModel:x.vehicleModel,storeId:x.storeId??(root==="routes"?x.vehicleStoreId:null),responsibleUserId:x.responsibleUserId,responsibleUserName:x.responsibleUserName??null};
  if(root==="routes")routes.push({...shared,driverId:x.driverId,driverName:x.driverName,startKm:Number(x.startKm??0),endKm:numberOrNull(x.endKm),distanceKm:numberOrNull(x.distanceKm),startAt:date(x.startAt),endAt:date(x.endAt),canceledAt:date(x.canceledAt),status:x.status??"em_andamento"});
  if(root==="fuelings")refuels.push({...shared,liters:Number(x.liters??0),totalCost:Number(x.totalCost??x.total??0),pricePerLiter:numberOrNull(x.pricePerLiter??x.pricePerL),odometerKm:numberOrNull(x.odometerKm),date:date(x.date),stationName:x.stationName??null});
  if(root==="maintenances")maintenances.push({...shared,cost:Number(x.cost??0),type:x.type,status:x.status??"em_andamento",date:date(x.date),endDate:date(x.endDate),odometerKm:numberOrNull(x.odometerKm),endKm:numberOrNull(x.endKm)});
 }
 return {vehicles,routes,refuels,maintenances};
}
const metrics=["totalKm","totalLiters","totalFuelCost","totalMaintenanceCost","totalCost","totalRoutes","finishedRoutes","cancelledRoutes","inProgressRoutes","refuelsCount","maintenancesCount","openMaintenances","completedMaintenances"];
const equalNumber=(a,b)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=Math.max(1e-6,Math.abs(a)*1e-10);
export function checkPrivateReports(documents,plan,readReport){
 const source=sourceRecords(documents);
 const months=new Set([...source.routes.map(r=>getMonthKeyFromIso(getRouteReferenceDate(r))),...source.refuels.map(r=>getMonthKeyFromIso(r.date)),...source.maintenances.map(r=>getMonthKeyFromIso(r.date)),...plan.rows.legacy_monthly_summaries.map(r=>r.month_key),...plan.rows.monthly_summaries.map(r=>r.month_key)].filter(Boolean));
 need(months.size>0,"NO_REPORT_MONTHS");
 let activeProfiles=0,inactiveProfilesDenied=0,monthlyComparisons=0,adminProfiles=0;
 for(const profile of plan.rows.memberships){
  if(!profile.active){
   let denied=false;try{readReport(profile.user_id);}catch(e){if(e.message!=="PRIVATE_REPORT_DENIED")throw e;denied=true;}
   need(denied,"INACTIVE_PROFILE_ACCESS");inactiveProfilesDenied++;continue;
  }
  const uid=profile.user_id,admin=profile.role==="admin";
  if(admin)adminProfiles++;
  const actual=parseSupabaseReportBundle(readReport(uid),uid);
  need(actual.profile.role===profile.role&&actual.profile.storeId===profile.store_id,"PROFILE_SCOPE_MISMATCH");
  const vehicles=source.vehicles.filter(v=>admin||v.responsibleUserId===uid||v.responsibleUserIds?.includes(uid));
  const accessible=new Set(vehicles.map(v=>v.id));
  const allowed=r=>admin||r.responsibleUserId===uid||accessible.has(r.vehicleId);
  const expected={vehicles,routes:source.routes.filter(allowed),refuels:source.refuels.filter(allowed),maintenances:source.maintenances.filter(allowed)};
  for(const k of ["vehicles","routes","refuels","maintenances"])need(sameIds(expected[k],actual[k]),"REPORT_SCOPE_MISMATCH");
  activeProfiles++;
  for(const monthKey of months){
   const old=buildReportAnalytics({monthKey,...expected}),next=buildReportAnalytics({monthKey,vehicles:actual.vehicles,routes:actual.routes,refuels:actual.refuels,maintenances:actual.maintenances});
   for(const metric of metrics)need(equalNumber(old.overview[metric],next.overview[metric]),"REPORT_TOTAL_MISMATCH");
   monthlyComparisons++;
  }
 }
 need(adminProfiles>0,"NO_ACTIVE_ADMIN");
 return {activeProfiles,inactiveProfilesDenied,adminProfiles,months:months.size,monthlyComparisons,metricsCompared:metrics.length,sourceScopeVerified:true,monthlyTotalsVerified:true,syntheticIdentityOnly:true};
}
