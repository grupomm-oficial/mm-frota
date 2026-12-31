import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, realpathSync, writeFileSync, appendFileSync, rmSync, readFileSync, unlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import { basename, dirname, join, resolve, relative, isAbsolute, sep } from "node:path";
import { randomBytes } from "node:crypto";
import { createServer } from "node:net";
import { fileURLToPath } from "node:url";
import { buildImportSql, literal } from "./projection-sql.mjs";
import { verifyArchive } from "./migration-contract.mjs";

const root=resolve(dirname(fileURLToPath(import.meta.url)),"../..");
const database="mm_frota_private";
const user="mm_frota_local";
const safeError=code=>{throw Error(code);};
function run(exe,args,{input,env,timeout=120000,code="LOCAL_POSTGRES_COMMAND_FAILED"}={}){
  const r=spawnSync(exe,args,{input,env,encoding:"utf8",timeout,maxBuffer:64*1024*1024,windowsHide:true});
  // Never print stderr, SQL, database values or external credentials.
  if(r.error||r.status!==0)safeError(code);
  return r.stdout.trim();
}
function privateAcl(folder){
  const output=run("whoami.exe",["/user","/fo","csv","/nh"],{code:"WINDOWS_ACCOUNT_UNAVAILABLE"});
  const sid=output.match(/S-1-(?:\d+-)+\d+/)?.[0];
  if(!sid)safeError("WINDOWS_ACCOUNT_UNAVAILABLE");
  run("icacls.exe",[folder,"/inheritance:r","/grant:r","*"+sid+":(OI)(CI)F","*S-1-5-18:(OI)(CI)F"],{code:"PRIVATE_FOLDER_PERMISSIONS_FAILED"});
}
async function freePort(){
  const server=createServer();
  return new Promise((resolve,reject)=>{
    server.once("error",reject);
    server.listen(0,"127.0.0.1",()=>{const port=server.address().port;server.close(err=>err?reject(err):resolve(port));});
  });
}
function noPgEnv(){
  return Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^PG/i.test(k)&&!/^MM_FROTA_(?:BACKUP_FILE|PG_BIN)$/i.test(k)));
}
function verifyExecutableFolder(raw){
  if(process.platform!=="win32"||typeof raw!=="string"||!isAbsolute(raw))safeError("POSTGRES_17_NOT_FOUND");
  const bin=realpathSync(raw),names=["initdb.exe","pg_ctl.exe","postgres.exe","psql.exe","createdb.exe"];
  if(!names.every(n=>existsSync(join(bin,n))))safeError("POSTGRES_17_NOT_FOUND");
  const version=run(join(bin,"postgres.exe"),["--version"],{code:"POSTGRES_17_NOT_FOUND"});
  if(!/PostgreSQL\) 17\./.test(version))safeError("POSTGRES_17_REQUIRED");
  return bin;
}
export function checkLocalPostgres(){return verifyExecutableFolder(process.env.MM_FROTA_PG_BIN);}
export async function importPrivateBackup(documents,plan,onStage=()=>{}){
  const bin=checkLocalPostgres();
  if(plan.summary.reviewRequired||plan.summary.archiveOnly||!plan.summary.archiveRoundtripVerified)safeError("UNRESOLVED_PROJECTION");
  const port=await freePort();
  const folderRoot=realpathSync(tmpdir()),folder=mkdtempSync(join(folderRoot,"mm-frota-private-"));
  const dataDir=join(folder,"data"),log=join(folder,"postgres-private.log"),passfile=join(folder,"init-password");
  let started=false,attemptedStart=false,cleaned=false,result;
  const password=randomBytes(32).toString("hex");
  const localEnv={...noPgEnv(),PGHOST:"127.0.0.1",PGPORT:String(port),PGUSER:user,PGPASSWORD:password,PGDATABASE:database,PGCONNECT_TIMEOUT:"5",PGCLIENTENCODING:"UTF8",PGOPTIONS:"-c statement_timeout=90000",TZ:"America/Sao_Paulo"};
  const exe=name=>join(bin,name+".exe");
  const psql=(input,code="PRIVATE_SQL_FAILED",db=database)=>run(exe("psql"),["-X","-w","-q","-A","-t","-v","ON_ERROR_STOP=1","-h","127.0.0.1","-p",String(port),"-U",user,"-d",db],{input,env:{...localEnv,PGDATABASE:db},code});
  try{
    privateAcl(folder);
    await onStage("PREPARANDO_INSTANCIA_PRIVADA");
    writeFileSync(passfile,password+"\n",{flag:"wx",mode:0o600});
    run(exe("initdb"),["-D",dataDir,"-U",user,"--auth=scram-sha-256","--pwfile="+passfile,"--encoding=UTF8","--no-locale"],{env:noPgEnv(),code:"PRIVATE_INITDB_FAILED"});
    unlinkSync(passfile);
    appendFileSync(join(dataDir,"postgresql.conf"),"\nlisten_addresses = '127.0.0.1'\nport = "+port+"\nssl = off\nlog_statement = 'none'\nlog_min_error_statement = panic\nlog_min_messages = panic\nlog_error_verbosity = terse\nlog_parameter_max_length_on_error = 0\nmax_connections = 8\n");
    attemptedStart=true;
    run(exe("pg_ctl"),["start","-D",dataDir,"-l",log,"-w","-t","60"],{env:noPgEnv(),code:"PRIVATE_PG_START_FAILED"});
    started=true;
    // A new, randomly authenticated local cluster. No external DB credentials
    // or service ports are accepted from the environment.
    const guard=psql("select current_user||':'||host(inet_server_addr())||':'||inet_server_port();","PRIVATE_CONNECTION_FAILED","postgres");
    if(guard!==user+":127.0.0.1:"+port)safeError("PRIVATE_CONNECTION_MISMATCH");
    run(exe("createdb"),["-w","-h","127.0.0.1","-p",String(port),"-U",user,database],{env:{...localEnv,PGDATABASE:"postgres"},code:"PRIVATE_DATABASE_CREATE_FAILED"});
    psql("create role anon; create role authenticated; create role service_role bypassrls; create schema auth; grant usage on schema auth to authenticated; create function auth.jwt() returns jsonb language sql stable as $$ select coalesce(nullif(current_setting('request.jwt.claims',true),''),'{}')::jsonb $$;");
    for(const name of ["archive-schema-draft.sql","operational-schema-draft.sql","report-api-draft.sql"]){
      psql(readFileSync(join(root,"docs","supabase",name),"utf8"));
    }
    await onStage("IMPORTANDO_DOCUMENTOS_PRIVADOS");
    const {sql,readbackSql}=buildImportSql(plan,{database,commit:true});
    psql(sql,"PRIVATE_IMPORT_FAILED");
    await onStage("RECONFERINDO_IMPORTACAO_GRAVADA");
    const readback=JSON.parse(psql(readbackSql,"PRIVATE_READBACK_FAILED"));
    verifyArchive(documents,readback.archiveRows);
    if(readback.dispositions!==documents.length)safeError("PRIVATE_DISPOSITION_MISMATCH");
    // Only test the authenticated role with synthetic claims, inside
    // temporary transactions. The identity configuration remains empty.
    await onStage("COMPARANDO_RELATORIOS_E_PERFIS");
    const reportReader=uid=>{
      const claims={sub:uid,role:"authenticated",iss:"https://private-fixture.invalid",aud:"private-fixture"};
      const statement="begin; insert into mm_frota_ops.identity_config values ('https://private-fixture.invalid','private-fixture'); set local role authenticated; select set_config('request.jwt.claims',("+literal(claims)+")::text,true); select mm_frota_api.read_report_bundle(); rollback;";
      const lines=psql(statement,"PRIVATE_REPORT_DENIED").split(/\r?\n/);
      return JSON.parse(lines.at(-1));
    };
    const {checkPrivateReports}=await import("./real-report-check.mjs");
    const reports=checkPrivateReports(documents,plan,reportReader);
    result={importedDocuments:documents.length,projectionReadbackVerified:true,archiveReadbackVerified:true,allRowsVerified:true,reports,realAuthTestPerformed:false,productionModified:false};
  }finally{
    // Only stop the exact cluster created here. If cleanup cannot be proven,
    // leave it protected, never delete data under a running server.
    if(started||attemptedStart){
      try{run(exe("pg_ctl"),["stop","-D",dataDir,"-m","fast","-w","-t","60"],{env:noPgEnv(),code:"PRIVATE_PG_STOP_FAILED"});started=false;}catch{if(existsSync(join(dataDir,"postmaster.pid")))safeError("PRIVATE_CLUSTER_REQUIRES_CLEANUP");started=false;}
    }
    if(!started){
      const actual=realpathSync(folder),rel=relative(folderRoot,actual);
      if(dirname(actual)!==folderRoot||isAbsolute(rel)||rel.includes(sep)||!basename(actual).startsWith("mm-frota-private-"))safeError("PRIVATE_CLEANUP_PATH_MISMATCH");
      rmSync(actual,{recursive:true,force:false,maxRetries:3,retryDelay:500});cleaned=true;
    }
  }
  return {...result,temporaryClusterRemoved:cleaned};
}
