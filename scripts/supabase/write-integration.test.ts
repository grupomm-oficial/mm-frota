import {test} from "node:test";
import assert from "node:assert/strict";
import {createHmac,randomUUID} from "node:crypto";
import {executeFleetCommand,prepareMonthlyClosing,readMonthlyVersions,type FleetCommand} from "../../lib/supabase-write-homologation";
import {loadSupabaseReportHomologation} from "../../lib/supabase-report-homologation";

const apiUrl="http://127.0.0.1:3099";
const encode=(x:unknown)=>Buffer.from(JSON.stringify(x)).toString("base64url");
function auth(uid:string,issuer="https://fixture.invalid") {
  const base=`${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:uid,role:"authenticated",iss:issuer,aud:"fixture",exp:Math.floor(Date.now()/1000)+300})}`;
  return `${base}.${createHmac("sha256","fixture-only-ci-secret-never-use-in-production-2026").update(base).digest("base64url")}`;
}
const options=(uid:string)=>({enabled:true,apiUrl,session:{currentUser:{uid,getIdToken:async()=>auth(uid)}}});
const user=options("firebase-user"),admin=options("firebase-admin"),other=options("other"),inactive=options("inactive");
const run=(cmd:FleetCommand,opts=user,id=randomUUID())=>executeFleetCommand(opts,id,cmd);
const start=(km:number):FleetCommand=>({action:"route.start",payload:{vehicleId:"v1",driverId:"d1",startKm:km,origem:"Entrega",destino:"Loja",observacoes:null}});
const fill=(km:number):FleetCommand=>({action:"fueling.create",payload:{vehicleId:"v1",date:"2026-12-15",odometerKm:km,liters:10,pricePerL:5,total:50,stationName:"Fixture"}});
const monthKey="2026-12";
const http=process.env.MM_FROTA_FIXTURE_HTTP==="1";

test("write adapter remains disabled outside fixture, with valid request identifier required",async()=>{
  const never:typeof fetch=async()=>{throw Error("Unexpected network")};
  await assert.rejects(executeFleetCommand({...user,enabled:false,fetcher:never},randomUUID(),start(155)),/DISABLED/);
  await assert.rejects(executeFleetCommand({...user,apiUrl:"https://example.supabase.co",fetcher:never},randomUUID(),start(155)),/DISABLED/);
  await assert.rejects(executeFleetCommand({...user,fetcher:never},"broken",start(155)),/REJECTED/);
});

test("HTTP operational lifecycle, concurrency, idempotency, permissions, KM and monthly history",{skip:!http,timeout:90000},async()=>{
  await assert.rejects(run(start(154)),/REJECTED/);
  await assert.rejects(run(start(155),other),/FORBIDDEN/);
  await assert.rejects(run(start(155),inactive),/FORBIDDEN/);
  // Two simultaneous launches: one wins; neither can duplicate vehicle/driver.
  const first=await Promise.allSettled([run(start(155)),run(start(155))]);
  const wins=first.filter(x=>x.status==="fulfilled"),losses=first.filter(x=>x.status==="rejected");
  assert.equal(wins.length,1); assert.equal(losses.length,1);
  if(wins[0].status!=="fulfilled") throw Error("Unexpected result");
  const routeId=wins[0].value.id;
  assert.match(String(losses[0].status==="rejected"&&losses[0].reason),/CONFLICT/);
  const requestId=randomUUID();
  const [fuel1,fuel2]=await Promise.all([run(fill(160),user,requestId),run(fill(160),user,requestId)]);
  assert.equal(fuel1.id,fuel2.id);
  await assert.rejects(run(fill(161),user,requestId),/CONFLICT/);
  await assert.rejects(run({...fill(161),payload:{...fill(161).payload,liters:99}} as FleetCommand),/REJECTED/);
  const finish=(km:number,reviewStartKm=155):FleetCommand=>({action:"route.finish",payload:{id:routeId,endKm:km,destino:"Loja",observacoes:"Conferida",reviewStartKm,reviewVehicleId:"v1",reviewDriverId:"d1",reviewOrigem:"Entrega"}});
  await assert.rejects(run(finish(159)),/REJECTED/);
  await assert.rejects(run(finish(175,154)),/CONFLICT/);
  await assert.rejects(run(finish(175),other),/FORBIDDEN/);
  const closed=await run(finish(175)); assert.equal(closed.record?.distance_km,20);
  await assert.rejects(run(finish(180)),/CONFLICT/);
  await run({action:"route.notes",payload:{id:routeId,expectedNotes:"Conferida",observacoes:"Nova anotação"}});
  await assert.rejects(run({action:"route.notes",payload:{id:routeId,expectedNotes:"Conferida",observacoes:"Obsoleta"}}),/CONFLICT/);
  const canceled=await run(start(175));
  await assert.rejects(run({action:"route.cancel",payload:{id:canceled.id,reason:" "}}),/REJECTED/);
  const cancellation=await run({action:"route.cancel",payload:{id:canceled.id,reason:"Teste cancelamento"}});
  assert.equal(cancellation.record?.status,"cancelada"); assert.equal(cancellation.record?.end_km,null);
  const maintenance=await run({action:"maintenance.start",payload:{vehicleId:"v1",date:"2026-12-15",odometerKm:175,cost:80,type:"preventiva",workshopName:"Fixture",notes:null}});
  await assert.rejects(run(start(175)),/CONFLICT/);
  await assert.rejects(run(fill(175)),/CONFLICT/);
  await assert.rejects(run({action:"maintenance.complete",payload:{id:maintenance.id,endKm:174}}),/REJECTED/);
  await run({action:"maintenance.complete",payload:{id:maintenance.id,endKm:180}});
  const report=await loadSupabaseReportHomologation({...user,monthKey});
  assert.equal(report.vehicles.find(v=>v.id==="v1")?.currentKm,180);
  assert.equal(report.routes.find(r=>r.id===routeId)?.distanceKm,20);
  assert.equal(report.refuels.filter(f=>f.id===fuel1.id).length,1);
  assert.equal(report.maintenances.find(m=>m.id===maintenance.id)?.status,"concluida");

  await assert.rejects(prepareMonthlyClosing(user,monthKey),/FORBIDDEN/);
  await assert.rejects(readMonthlyVersions(user,monthKey),/FORBIDDEN/);
  const c1=await prepareMonthlyClosing(admin,monthKey); assert.equal(c1.revision,2);
  const save=(candidate:typeof c1):FleetCommand=>({action:"monthlyClosing.save",payload:{monthKey,expectedRevision:candidate.revision,fingerprint:candidate.fingerprint,reason:"Revisão de homologação"}});
  await assert.rejects(run(save(c1),user),/FORBIDDEN/);
  await run(fill(181)); // invalidates the reviewed candidate without changing the revision
  await assert.rejects(run(save(c1),admin),/CONFLICT/);
  const c2=await prepareMonthlyClosing(admin,monthKey);
  assert.equal(c2.revision,2); assert.notEqual(c1.fingerprint,c2.fingerprint);
  const versions=await Promise.allSettled([run(save(c2),admin),run(save(c2),admin)]);
  assert.equal(versions.filter(x=>x.status==="fulfilled").length,1);
  const history=await readMonthlyVersions(admin,monthKey);
  assert.deepEqual(history.map(v=>v.revision),[3,2,1]);
  const immutable=history[0].snapshot;
  await run(fill(182));
  const c3=await prepareMonthlyClosing(admin,monthKey);
  assert.equal(c3.revision,3);
  assert.equal((await run(save(c3),admin)).revision,4);
  const revised=await readMonthlyVersions(admin,monthKey);
  assert.deepEqual(revised.map(v=>v.revision),[4,3,2,1]);
  assert.deepEqual(revised[1].snapshot,immutable);
  assert.deepEqual(revised[3].snapshot,{total:51.23});
  const direct=await fetch(`${apiUrl}/rpc/execute_fleet_command`,{method:"POST",headers:{"Content-Type":"application/json","Content-Profile":"mm_frota_api",Authorization:`Bearer ${auth("firebase-admin")}`},body:JSON.stringify({action:"route.start",request_id:randomUUID(),payload:{...start(182).payload,actorId:"other"}})});
  assert.ok(!direct.ok);
});
