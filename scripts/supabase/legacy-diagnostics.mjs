// Aggregate-only analysis of the typed backup. Fixed field names, shapes and
// counts only; never includes document paths, identity values or email addresses.
const supported = {
 users:["name","email","username","role","active","storeId","mustChangePassword"],
 usernames:["email","userId","uid"],
 vehicles:["plate","model","storeId","currentKm","active","responsibleUserId","responsibleUserIds"],
 drivers:["name","storeId","active","responsibleUserId","createdById"],
 routes:["vehicleId","vehiclePlate","vehicleModel","driverId","driverName","storeId","responsibleUserId","responsibleUserName","status","startKm","endKm","distanceKm","startAt","endAt","canceledAt","cancelReason","createdById","createdAt"],
 fuelings:["vehicleId","vehiclePlate","vehicleModel","storeId","responsibleUserId","responsibleUserName","status","date","odometerKm","liters","pricePerL","total","stationName","createdById"],
 maintenances:["vehicleId","vehiclePlate","vehicleModel","storeId","responsibleUserId","responsibleUserName","status","date","endDate","odometerKm","endKm","cost","type","createdById"],
 monthlySummaries:["monthKey","year","month","revision","versionId","periodStart","periodEnd","totalKmRodado","totalLitros","totalCombustivel","totalManutencao","totalCusto","createdAt","updatedAt","updatedById","updatedByName","analyticsJson"],
};
const references={userId:"users",uid:"users",responsibleUserId:"users",createdById:"users",updatedById:"users",vehicleId:"vehicles",driverId:"drivers"};
function shape(value, present){
 if(!present)return "missing";
 if(value===null)return "null";
 if(typeof value==="string"){
  if(!value.trim())return "empty";
  if(/^\d{4}-\d\d-\d\d$/.test(value))return "date_only";
  if(/^\d{4}-\d\d-\d\dT\d\d:\d\d(:\d\d(\.\d+)?)?$/.test(value))return "local_datetime";
  if(/^\d{4}-\d\d-\d\dT.*(Z|[+-]\d\d:\d\d)$/.test(value))return "zoned_datetime";
  if(/^\d\d\/\d\d\/\d{4}/.test(value))return "br_date";
  return "string";
 }
 if(typeof value==="boolean")return "boolean";
 return ["integer","number","timestamp","array","map","reference","bytes","geo","vector"].includes(value?.t)?value.t:"other";
}
export function diagnoseLegacy(documents,dispositions){
 const byPath=new Set(documents.map(d=>d.path)), pending=new Set(dispositions.filter(d=>d.disposition!=="projected").map(d=>d.source_path));
 const output={}; 
 for(const doc of documents){
  const [root,,...nested]=doc.path.split("/");
  if(nested.length||!Object.hasOwn(supported,root)||!pending.has(doc.path))continue;
  const group=output[root]??={count:0,fields:{},statuses:{},refIssues:{}};
  group.count++;
  const fields=new Map(doc.fields.v);
  for(const field of supported[root]){
   const value=fields.get(field), key=shape(value,fields.has(field)), counts=group.fields[field]??={};
   counts[key]=(counts[key]??0)+1;
   if(references[field]&&typeof value==="string"&&value.trim()){
    const target=references[field]+"/"+value;
    const status=byPath.has(target)?pending.has(target)?"target_review":"found":"target_missing";
    const ref=group.refIssues[field]??={};ref[status]=(ref[status]??0)+1;
   }
  }
  const status=fields.get("status");
  if(root==="routes"||root==="maintenances"){
   const key=["em_andamento","finalizada","cancelada","concluida"].includes(status)?status:status==null?"missing":"other";
   group.statuses[key]=(group.statuses[key]??0)+1;
  }
 }
 return output;
}
