import {test} from "node:test";
import assert from "node:assert/strict";
import {planProjection,normalizeHistoricalDate} from "./projection-plan.mjs";
const encode=x=>x===null||typeof x==="boolean"||typeof x==="string"?x:typeof x==="number"?{t:"number",v:String(x)}:Array.isArray(x)?{t:"array",v:x.map(encode)}:{t:"map",v:Object.entries(x).map(([k,v])=>[k,encode(v)])};
const doc=(path,fields)=>({path,fields:encode(fields)});
const actor={responsibleUserId:"fixture-user",responsibleUserName:"Fixture"};
const vehicle={vehicleId:"fixture-v",vehiclePlate:"FIX-1234",vehicleModel:"Fixture model",storeId:"fixture-store",...actor};
const instant="2026-12-29T12:00:00.000Z";
const fixture=[
  doc("users/fixture-user",{name:"Fixture",email:"fixture@example.invalid",username:"fixture-login",role:"admin",active:true,storeId:"fixture-store",mustChangePassword:true}),
  doc("usernames/fixture-login",{email:"fixture@example.invalid",userId:"fixture-user"}),
  doc("vehicles/fixture-v",{storeId:"fixture-store",plate:"FIX-1234",model:"Fixture model",currentKm:155,active:true,responsibleUserId:"fixture-user",responsibleUserIds:["fixture-user"],extraLegacyField:"preserve"}),
  doc("drivers/fixture-d",{name:"Fixture driver",storeId:"fixture-store",active:true,...actor}),
  doc("routes/fixture-r",{...vehicle,driverId:"fixture-d",driverName:"Fixture driver",status:"finalizada",startKm:100,endKm:110,distanceKm:10,startAt:instant,endAt:"2026-12-29T13:00:00.000Z",origem:"A",destino:"B"}),
  doc("fuelings/fixture-f",{...vehicle,date:"2026-12-29",odometerKm:120,liters:10,pricePerL:5,total:50}),
  doc("maintenances/fixture-m",{...vehicle,date:instant,odometerKm:130,endDate:"2026-12-29T14:00:00.000Z",endKm:155,cost:10,status:"concluida"}),
  doc("monthlySummaries/2026-12",{monthKey:"2026-12",revision:2,versionId:"fixture-rev2"}),
  doc("monthlySummaries/2026-12/versions/fixture-rev1",{monthKey:"2026-12",revision:1,reason:"Initial fixture",actorId:"fixture-user",actorName:"Fixture",createdAt:instant,analyticsJson:'{"monthKey":"2026-12","overview":{"totalCost":60}}'}),
  doc("monthlySummaries/2026-12/versions/fixture-rev2",{monthKey:"2026-12",revision:2,reason:"Second fixture",actorId:"fixture-user",actorName:"Fixture",createdAt:instant,analyticsJson:'{"monthKey":"2026-12","overview":{"totalCost":65}}'}),
  doc("auditLogs/fixture-a",{targetCollection:"routes",targetId:"fixture-r",action:"route.finish",actorId:"fixture-user",actorName:"Fixture",occurredAt:instant,before:null,after:{distanceKm:10}})
];
export {fixture};
test("projects every known root and all monthly revisions, preserves IDs, raw fields and login flag",()=>{
 const p=planProjection(fixture,[{uid:"fixture-user",passwordHash:"fake-not-copied"}]);
 assert.equal(p.summary.archiveDocuments,fixture.length);
 assert.equal(p.summary.reviewRequired,0);
 assert.equal(p.summary.archiveOnly,0);
 assert.equal(p.summary.accounts.profilesMissingAuth,0);
 assert.equal(p.summary.accounts.missingLoginIndex,0);
 assert.equal(p.rows.users[0].must_change_password,true);
 assert.equal(p.rows.vehicle_responsibles.length,1);
 assert.equal(p.rows.operations[0].start_km,100);
 assert.equal(p.rows.monthly_versions.length,2);
 assert.equal(p.rows.monthly_versions[0].analytics_json,fixture[8].fields.v.find(([key])=>key==="analyticsJson")[1]);
 assert.ok(p.archive.rows.find(r=>r.source_path==="vehicles/fixture-v").typed_fields.v.some(([key])=>key==="extraLegacyField"));
 assert.ok(!JSON.stringify(p).includes("fake-not-copied"));
 assert.ok(!JSON.stringify(p.summary).includes("fixture-user"));
 assert.ok(!JSON.stringify(p.summary).includes("fixture@example.invalid"));
});
test("invalid references, distance mismatch, revisions and unclassified data fail closed without deleting source",()=>{
 const bad=fixture.filter(d=>d.path!=="monthlySummaries/2026-12/versions/fixture-rev2");
 bad.push(doc("routes/bad",{...vehicle,driverId:"fixture-d",driverName:"Fixture",status:"finalizada",startKm:100,endKm:110,distanceKm:999,startAt:instant,endAt:instant}));
 bad.push(doc("routes/bad-open",{...vehicle,vehicleId:"missing",driverId:"fixture-d",driverName:"Fixture",status:"em_andamento",startKm:100,startAt:instant}));
 bad.push(doc("unknown/legacy",{secret:"fixture-only"}));
 const p=planProjection(bad);
 assert.equal(p.summary.archiveDocuments,bad.length);
 assert.equal(p.summary.reasons.DISTANCE_MISMATCH,1);
 assert.equal(p.summary.reasons.MISSING_REFERENCE,1);
 assert.equal(p.summary.reasons.MONTHLY_HISTORY_MISMATCH,1);
 assert.equal(p.summary.archiveOnly,1);
 assert.equal(p.rows.monthly_versions.length,0);
 assert.equal(p.summary.accounts.authExportPresent,false);
 assert.equal(p.summary.accounts.profilesMissingAuth,null);
});
test("two open operations never project as a valid reservation pair",()=>{
 const route=id=>doc("routes/"+id,{...vehicle,driverId:"fixture-d",driverName:"Fixture",status:"em_andamento",startKm:155,startAt:instant});
 const p=planProjection([...fixture,route("open-a"),route("open-b")]);
 assert.equal(p.summary.reasons.OPEN_OPERATION_CONFLICT,1);
 assert.equal(p.rows.operations.filter(r=>r.status==="em_andamento").length,1);
});
test("source of an invalid projected type remains in archive, no credential material in summary",()=>{
 const docx=doc("vehicles/fixture-invalid",{plate:"FIX-9999",model:"Fixture",storeId:"fixture-store",currentKm:100,active:true});
 docx.fields.v.find(([k])=>k==="currentKm")[1]={t:"integer",v:"9007199254740993"};
 const p=planProjection([...fixture,docx]);
 assert.equal(p.summary.reasons.NUMERIC_PRECISION,1);
 assert.equal(p.archive.rows.length,fixture.length+1);
});

test("PostgreSQL fixture imports projected rows and confirms private archive readback before rollback",{skip:process.env.MM_FROTA_PROJECTION_SQL!=="1"},async()=>{
 const {checkFixtureInPostgres}=await import("./projection-sql.mjs");
 assert.equal(checkFixtureInPostgres(fixture,planProjection(fixture)),true);
});

const legacyFixtures=[
 doc("usernames/old-login",{email:"old@example.invalid",userId:"deleted-profile"}),
 doc("usernames/email-only",{email:"fixture@example.invalid"}),
 doc("drivers/legacy-driver",{name:"Fixture old driver",storeId:"fixture-store",active:true,responsibleUserId:"deleted-profile"}),
 doc("routes/legacy-route",{...vehicle,vehicleId:"deleted-vehicle",driverId:"deleted-driver",driverName:"Historic driver",responsibleUserId:"deleted-profile",status:"finalizada",startKm:10,endKm:20,distanceKm:10,startAt:"2026-12-29T10:00",endAt:"2026-12-29T10:30"}),
 doc("routes/legacy-cancel",{...vehicle,driverId:"fixture-d",driverName:"Fixture driver",status:"cancelada",startKm:10,startAt:instant}),
 doc("fuelings/legacy-fueling",{...vehicle,vehicleId:"deleted-vehicle",responsibleUserId:"deleted-profile",date:"2026-12-29T11:12",odometerKm:120,liters:10,pricePerLiter:5,totalCost:50}),
 doc("maintenances/legacy-maintenance",{...vehicle,date:"2026-12-29T10:00",odometerKm:130,endDate:"2026-12-29T14:00",endKm:155,cost:10,status:"concluida"}),
 doc("monthlySummaries/2026-11",{monthKey:"2026-11",totalKmRodado:120,totalLitros:20,totalCombustivel:100,totalManutencao:25,totalCusto:125}),
];
test("datetime-local history respects the business timezone without guessing earlier timezones",()=>{
 assert.equal(normalizeHistoricalDate("2026-12-29T12:34"),"2026-12-29T12:34:00-03:00");
 assert.equal(normalizeHistoricalDate("2026-12-29T12:34:00.123456Z"),"2026-12-29T12:34:00.123456Z");
 assert.throws(()=>normalizeHistoricalDate("2026-02-30T11:00"),/INVALID_DATE/);
 assert.throws(()=>normalizeHistoricalDate("2018-12-29T12:34"),/AMBIGUOUS_HISTORICAL_TIMEZONE/);
});
test("legacy historical references, cancellations, date forms, login quarantine and unversioned closing are preserved without inventing live records",()=>{
 const data=[...fixture,...legacyFixtures], p=planProjection(data);
 assert.equal(p.summary.reviewRequired,0);
 assert.equal(p.rows.users.length,1);
 assert.equal(p.rows.memberships.length,1);
 assert.equal(p.rows.usernames.length,1);
 assert.equal(p.rows.legacy_login_indexes.find(r=>r.username==="old-login").source_user_id,"deleted-profile");
 assert.equal(p.rows.legacy_login_indexes.find(r=>r.username==="email-only").source_user_id,null);
 assert.equal(p.rows.legacy_login_indexes.find(r=>r.username==="email-only").reason,"UID_NOT_RECORDED");
 assert.equal(p.rows.drivers.find(r=>r.id==="legacy-driver").responsible_user_id,null);
 const route=p.rows.operations.find(r=>r.id==="legacy-route");
 assert.equal(route.vehicle_id,null);
 assert.equal(route.historical_vehicle_id,"deleted-vehicle");
 assert.equal(route.historical_driver_id,"deleted-driver");
 assert.equal(route.historical_responsible_user_id,"deleted-profile");
 assert.equal(p.rows.operations.find(r=>r.id==="legacy-cancel").legacy_cancellation,true);
 assert.equal(p.rows.legacy_monthly_summaries[0].total_cost,125);
 assert.equal(p.rows.monthly_versions.length,2);
 assert.equal(p.summary.accounts.loginIndexes,1);
 assert.equal(p.summary.compatibility.blockedLoginIndexes,2);
 assert.equal(p.archive.rows.length,data.length);
});
test("historical compatibility imports in PostgreSQL and rolls back",{skip:process.env.MM_FROTA_PROJECTION_SQL!=="1"},async()=>{
 const {checkFixtureInPostgres}=await import("./projection-sql.mjs");
 const data=[...fixture,...legacyFixtures];
 assert.equal(checkFixtureInPostgres(data,planProjection(data)),true);
});
test("diagnostics contains only aggregate field shapes; not values or identifiers",async()=>{
 const {diagnoseLegacy}=await import("./legacy-diagnostics.mjs");
 const d=doc("fuelings/private-reference",{vehicleId:"private-vehicle",date:"2026-12-29T11:12",responsibleUserId:"secret-person"});
 const diagnostic=diagnoseLegacy([d],[{source_path:d.path,disposition:"review_required"}]);
 assert.equal(diagnostic.fuelings.fields.date.local_datetime,1);
 assert.equal(diagnostic.fuelings.refIssues.vehicleId.target_missing,1);
 assert.doesNotMatch(JSON.stringify(diagnostic),/private-reference|private-vehicle|secret-person/);
});
