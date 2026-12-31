import {test} from "node:test";
import assert from "node:assert/strict";
import {spawnSync} from "node:child_process";
import {buildImportSql,literal} from "./projection-sql.mjs";
import {planProjection} from "./projection-plan.mjs";
import {verifyArchive} from "./migration-contract.mjs";
import {checkPrivateReports} from "./real-report-check.mjs";
import {checkAuthDirectory} from "./auth-directory-check.mjs";
const encode=x=>x===null||typeof x==="boolean"||typeof x==="string"?x:typeof x==="number"?{t:"number",v:String(x)}:Array.isArray(x)?{t:"array",v:x.map(encode)}:{t:"map",v:Object.entries(x).map(([k,v])=>[k,encode(v)])};
const d=(path,fields)=>({path,fields:encode(fields)});
const profile=(id,role,active)=>d("users/"+id,{name:id,username:id,email:id+"@example.invalid",role,active,storeId:"fixture-store"});
const vehicle={vehicleId:"fixture-v",vehiclePlate:"FIX-100",vehicleModel:"Fixture",storeId:"fixture-store",responsibleUserId:"fixture-user",responsibleUserName:"Fixture"};
const data=[
 profile("fixture-admin","admin",true),profile("fixture-user","user",true),profile("fixture-other","user",true),profile("fixture-inactive","user",false),
 d("usernames/fixture-user",{userId:"fixture-user",email:"fixture-user@example.invalid"}),d("usernames/old",{email:"fixture-user@example.invalid"}),
 d("vehicles/fixture-v",{plate:"FIX-100",model:"Fixture",currentKm:120,active:true,storeId:"fixture-store",responsibleUserId:"fixture-user"}),
 d("drivers/fixture-d",{name:"Fixture",storeId:"fixture-store",active:true,responsibleUserId:"fixture-user"}),
 d("routes/fixture-r",{...vehicle,driverId:"fixture-d",driverName:"Fixture",status:"finalizada",startKm:100,endKm:110,distanceKm:10,startAt:"2026-12-29T10:00",endAt:"2026-12-29T11:00"}),
 d("fuelings/fixture-f",{...vehicle,date:"2026-12-29T12:00",odometerKm:110,liters:10,pricePerL:5,total:50}),
 d("maintenances/fixture-m",{...vehicle,date:"2026-11-29T10:00",endDate:"2026-11-29T12:00",odometerKm:110,endKm:120,cost:25,status:"concluida"}),
 d("monthlySummaries/2026-11",{monthKey:"2026-11",totalKmRodado:10,totalCusto:25}),
];
const plan=planProjection(data);
test("private import refuses unexpected database names or unresolved projection",()=>{
 assert.throws(()=>buildImportSql(plan,{database:"postgres",commit:true}),/UNSAFE_DATABASE/);
 assert.throws(()=>buildImportSql(plan,{database:"mm_frota_fixture",commit:true}),/UNSAFE_DATABASE/);
 assert.throws(()=>buildImportSql({...plan,summary:{...plan.summary,reviewRequired:1}},{database:"mm_frota_private",commit:true}),/UNRESOLVED_PROJECTION/);
 assert.match(buildImportSql(plan,{database:"mm_frota_private",commit:true}).sql,/commit;$/);
 assert.match(buildImportSql(plan).sql,/rollback;$/);
});
test("metadata directory verifies aliases without exposing credentials, UID or email",()=>{
 const accounts=["fixture-admin","fixture-user","fixture-other","fixture-inactive"].map(uid=>({uid,email:uid+"@example.invalid",disabled:false,passwordHash:"not-copied"}));
 const actual=checkAuthDirectory(plan,accounts);
 assert.equal(actual.profilesMissingAuth,0);assert.equal(actual.loginIndexMismatch,0);assert.equal(actual.legacyAliasMatched,1);
 assert.equal(actual.passwordsTested,false);
 assert.doesNotMatch(JSON.stringify(actual),/example.invalid|fixture-user|not-copied/);
 assert.equal(checkAuthDirectory(plan,accounts.slice(1)).profilesMissingAuth,1);
});
test("durable isolated PostgreSQL import, reconnect, reports and per-profile scope",{skip:process.env.MM_FROTA_PRIVATE_SQL_CI!=="1",timeout:90000},()=>{
 assert.equal(process.env.CI,"true");assert.equal(process.env.PGHOST,"127.0.0.1");assert.equal(process.env.PGDATABASE,"mm_frota_private");
 const psql=(input,code="CI_PRIVATE_QUERY_FAILED")=>{
  const r=spawnSync("psql",["-X","-w","-q","-A","-t","-v","ON_ERROR_STOP=1"],{input,encoding:"utf8",timeout:90000,maxBuffer:16*1024*1024});
  if(r.status!==0)throw Error(code);
  return r.stdout.trim();
 };
 const {sql,readbackSql}=buildImportSql(plan,{database:"mm_frota_private",commit:true});
 psql(sql);
 const result=JSON.parse(psql(readbackSql));
 verifyArchive(data,result.archiveRows);assert.equal(result.dispositions,data.length);
 const reader=uid=>{
  const claim={sub:uid,role:"authenticated",iss:"https://private-fixture.invalid",aud:"private-fixture"};
  return JSON.parse(psql("begin; insert into mm_frota_ops.identity_config values ('https://private-fixture.invalid','private-fixture'); set local role authenticated; select set_config('request.jwt.claims',("+literal(claim)+")::text,true); select mm_frota_api.read_report_bundle(); rollback;","PRIVATE_REPORT_DENIED").split(/\r?\n/).at(-1));
 };
 const checked=checkPrivateReports(data,plan,reader);
 assert.equal(checked.activeProfiles,3);assert.equal(checked.inactiveProfilesDenied,1);assert.equal(checked.months,2);assert.equal(checked.monthlyComparisons,6);
 assert.equal(psql("select count(*) from mm_frota_ops.identity_config;"),"0");
 assert.throws(()=>psql(sql),/CI_PRIVATE_QUERY_FAILED/);
});
