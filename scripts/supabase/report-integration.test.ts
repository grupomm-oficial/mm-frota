import { test } from "node:test";
import assert from "node:assert/strict";
import { createHmac } from "node:crypto";
import { loadSupabaseReportHomologation, parseSupabaseReportBundle } from "../../lib/supabase-report-homologation";

const apiUrl = "http://127.0.0.1:3099";
const encode = (value: unknown) => Buffer.from(JSON.stringify(value)).toString("base64url");
// Synthetic JWTs only, signed by the disposable CI gateway's fixture key.
const jwt = (uid: string, issuer = "https://fixture.invalid", audience = "fixture", secret = "fixture-only-ci-secret-never-use-in-production-2026") => {
  const input = `${encode({alg:"HS256",typ:"JWT"})}.${encode({sub:uid,iss:issuer,aud:audience,role:"authenticated",exp:Math.floor(Date.now()/1000)+300})}`;
  return `${input}.${createHmac("sha256",secret).update(input).digest("base64url")}`;
};
const session = (uid: string, token = jwt(uid)) => ({currentUser:{uid,getIdToken:async () => token}});
const options = { enabled:true, apiUrl, monthKey:"2026-12" };
const minimal = {schemaVersion:1,profile:{id:"firebase-user",active:true,role:"user",storeId:"s1"},vehicles:[],routes:[],fuelings:[],maintenances:[]};

test("disabled, hosted URL and no-session fail before network",async () => {
  const fetcher:typeof fetch = async () => {throw new Error("unexpected network");};
  await assert.rejects(loadSupabaseReportHomologation({...options,enabled:false,session:session("firebase-user"),fetcher}),/DISABLED/);
  await assert.rejects(loadSupabaseReportHomologation({...options,apiUrl:"https://example.supabase.co",session:session("firebase-user"),fetcher}),/DISABLED/);
  await assert.rejects(loadSupabaseReportHomologation({...options,session:{currentUser:null},fetcher}),/SESSION/);
  await assert.rejects(loadSupabaseReportHomologation({...options,session:session("firebase-user",jwt("firebase-user","https://securetoken.google.com/real-project")),fetcher}),/SESSION/);
});
test("malformed, duplicate, wrong-version or wrong-identity report fails closed",() => {
  assert.throws(()=>parseSupabaseReportBundle({...minimal,schemaVersion:2},"firebase-user"),/INVALID_DATA/);
  assert.throws(()=>parseSupabaseReportBundle(minimal,"other"),/SESSION/);
  const vehicle={id:"v1",plate:"EXAMPLE",model:"Demo",store_id:"s1",current_km:1,responsibles:[]};
  assert.throws(()=>parseSupabaseReportBundle({...minimal,vehicles:[vehicle,vehicle]},"firebase-user"),/INVALID_DATA/);
  assert.throws(()=>parseSupabaseReportBundle({...minimal,fuelings:[{id:"invalid"}]},"firebase-user"),/INVALID_DATA/);
});
test("auth change during request discards data and API errors do not fall back",async () => {
  const auth:{currentUser:ReturnType<typeof session>["currentUser"]|null}=session("firebase-user");
  const fetcher:typeof fetch=async () => {auth.currentUser=null;return Response.json(minimal);};
  await assert.rejects(loadSupabaseReportHomologation({...options,session:auth,fetcher}),/SESSION/);
  await assert.rejects(loadSupabaseReportHomologation({...options,session:session("firebase-user"),fetcher:async()=>new Response(null,{status:403})}),/FORBIDDEN/);
});

const http = process.env.MM_FROTA_FIXTURE_HTTP === "1";
test("real PostgREST: Firebase-shaped UID, scoped records and existing report engine",{skip:!http},async () => {
  const user=await loadSupabaseReportHomologation({...options,session:session("firebase-user")});
  assert.equal(user.profile.role,"user");
  assert.deepEqual(user.vehicles.map(v=>v.id),["v1"]);
  assert.equal(user.routes.length,2);
  assert.equal(user.refuels.length,1);
  assert.equal(user.maintenances.length,0);
  assert.equal(user.analytics.overview.totalKm,55);
  assert.equal(user.analytics.overview.totalCost,51.23);
  assert.equal(user.analytics.storeRows.find(s=>s.storeId==="s2")?.km,55);
  assert.equal(user.routes.find(r=>r.id==="same-id")?.vehiclePlate,"HIST-1");
  const admin=await loadSupabaseReportHomologation({...options,session:session("firebase-admin")});
  assert.equal(admin.vehicles.length,4);
  assert.equal(admin.refuels.length,2);
  assert.equal(admin.maintenances.length,1);
  assert.equal(admin.analytics.overview.totalKm,55);
  assert.equal(admin.analytics.overview.totalCost,224.68);
  const other=await loadSupabaseReportHomologation({...options,session:session("other")});
  assert.deepEqual(other.vehicles.map(v=>v.id),["v2"]);
  assert.equal(other.routes.length,0);
});
test("real PostgREST: invalid issuer, audience, inactive, anonymous and forged JWT denied",{skip:!http},async () => {
  for(const [uid,token] of [["inactive",jwt("inactive")],["firebase-admin",jwt("firebase-admin","https://fixture.invalid","fixture","incorrect-signing-key-never-valid-2026")]]) {
    await assert.rejects(loadSupabaseReportHomologation({...options,session:session(uid,token)}),/FORBIDDEN/);
  }
  for(const token of [jwt("firebase-admin","https://wrong.invalid"),jwt("firebase-admin","https://fixture.invalid","wrong")]) {
    const r=await fetch(`${apiUrl}/rpc/read_report_bundle`,{headers:{Authorization:`Bearer ${token}`,"Accept-Profile":"mm_frota_api"}});
    assert.ok(r.status===401 || r.status===403);
  }
  const res=await fetch(`${apiUrl}/rpc/read_report_bundle`,{headers:{"Accept-Profile":"mm_frota_api"}});
  assert.ok(!res.ok);
  for(const table of ["documents","usernames","vehicles"]) {
    const r=await fetch(`${apiUrl}/${table}`,{headers:{Authorization:`Bearer ${jwt("firebase-admin")}`,"Accept-Profile":"mm_frota_api"}});
    assert.ok(!r.ok);
  }
});
