import { applicationDefault, deleteApp, initializeApp } from "firebase-admin/app";
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { VectorValue } from "@google-cloud/firestore";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { open, readFile, realpath, writeFile } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import assert from "node:assert/strict";
import { planFleetMigration } from "./fleet-migration-plan.mjs";

// Local-only logical export, not the managed Firestore backup format.
// Unknown types fail closed instead of silently losing data.
const MAGIC = Buffer.from("MMFB01\0");
const MAX_BYTES = 100 * 1024 * 1024;
const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");

function encode(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "bigint") return { t: "integer", v: value.toString() };
  if (typeof value === "number") return { t: "number", v: Object.is(value, -0) ? "-0" : String(value) };
  if (value instanceof Timestamp) return { t: "timestamp", v: [value.seconds, value.nanoseconds] };
  if (value instanceof GeoPoint) return { t: "geo", v: [value.latitude, value.longitude] };
  if (value instanceof DocumentReference) return { t: "reference", v: [value.firestore.projectId, value.firestore.databaseId, value.path] };
  if (value instanceof Uint8Array) return { t: "bytes", v: Buffer.from(value).toString("base64") };
  if (value instanceof VectorValue) return { t: "vector", v: value.toArray().map(encode) };
  if (Array.isArray(value)) return { t: "array", v: value.map(encode) };
  if (Object.getPrototypeOf(value) === Object.prototype || Object.getPrototypeOf(value) === null) {
    return { t: "map", v: Object.entries(value).map(([key, item]) => [key, encode(item)]) };
  }
  throw new Error("UNSUPPORTED_TYPE");
}

function seal(data, password) {
  const body = Buffer.from(JSON.stringify(data));
  if (body.length > MAX_BYTES) throw new Error("SIZE_LIMIT");
  const salt = randomBytes(16), iv = randomBytes(12);
  const header = Buffer.concat([MAGIC, salt, iv]);
  const key = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  try {
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(header);
    return Buffer.concat([header, cipher.update(body), cipher.final(), cipher.getAuthTag()]);
  } finally { key.fill(0); body.fill(0); }
}

function unseal(file, password) {
  const offset = MAGIC.length;
  if (file.length < offset + 44 || file.length > MAX_BYTES + 100 || !file.subarray(0, offset).equals(MAGIC)) throw new Error("INVALID_FILE");
  const salt = file.subarray(offset, offset + 16), iv = file.subarray(offset + 16, offset + 28);
  const header = file.subarray(0, offset + 28);
  const key = scryptSync(password, salt, 32, { N: 32768, r: 8, p: 1, maxmem: 64 * 1024 * 1024 });
  try {
    const decipher = createDecipheriv("aes-256-gcm", key, iv);
    decipher.setAAD(header);
    decipher.setAuthTag(file.subarray(-16));
    let body;
    try { body = Buffer.concat([decipher.update(file.subarray(header.length, -16)), decipher.final()]); }
    catch { throw new Error("BACKUP_PASSWORD_OR_INTEGRITY_INVALID"); }
    try { return JSON.parse(body.toString("utf8")); }
    catch { throw new Error("INVALID_BACKUP_CONTENT"); }
    finally { body.fill(0); }
  } finally { key.fill(0); }
}

function verify(data) {
  assert.equal(data.format, "MM-FROTA-LOGICAL-1");
  assert.equal(typeof data.project, "string");
  assert.equal(typeof data.database, "string");
  assert.ok(Array.isArray(data.documents));
  assert.equal(new Set(data.documents.map(d => d.path)).size, data.documents.length);
  assert.ok(data.documents.every(d => typeof d.path === "string" && d.path.split("/").length % 2 === 0 && d.fields?.t === "map"));
  if (data.auth !== null) {
    assert.ok(Array.isArray(data.auth));
    assert.equal(new Set(data.auth.map(u => u.uid)).size, data.auth.length);
    assert.ok(data.auth.every(u => typeof u.uid === "string" && u.uid.length > 0));
  }
  return { documents: data.documents.length, authUsers: data.auth?.length ?? null, authHashesPresent: data.auth?.filter(u => u.passwordHash).length ?? null };
}

// Reverse the logical export without coercing large integers or timestamps.
// References to this database are remapped to the isolated recovery database.
function decode(value, db, source) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  const { t, v } = value;
  switch (t) {
    case "integer": return BigInt(v);
    case "number": return v === "-0" ? -0 : Number(v);
    case "timestamp": return new Timestamp(v[0], v[1]);
    case "geo": return new GeoPoint(v[0], v[1]);
    case "bytes": return Buffer.from(v, "base64");
    case "reference":
      if (v[0] !== source.project || v[1] !== source.database) throw new Error("CROSS_DATABASE_REFERENCE");
      return db.doc(v[2]);
    case "vector": return new VectorValue(v.map(item => decode(item, db, source)));
    case "array": return v.map(item => decode(item, db, source));
    case "map": return Object.fromEntries(v.map(([key, item]) => [key, decode(item, db, source)]));
    default: throw new Error("UNSUPPORTED_BACKUP_TYPE");
  }
}

function comparable(value, source, target) {
  if (value === null || typeof value !== "object") return value;
  const { t, v } = value;
  if (t === "map") return { t, v: [...v].sort(([a], [b]) => a.localeCompare(b)).map(([key, item]) => [key, comparable(item, source, target)]) };
  if (t === "array" || t === "vector") return { t, v: v.map(item => comparable(item, source, target)) };
  if (t === "reference" && v[0] === source.project && v[1] === source.database) return { t, v: [target.project, target.database, v[2]] };
  return value;
}

async function restoreInEmulator(data, onProgress = async () => {}) {
  verify(data);
  if (process.env.FIRESTORE_EMULATOR_HOST !== "127.0.0.1:8085") throw new Error("LOCAL_EMULATOR_REQUIRED");
  const project = "demo-mm-frota", database = "(default)";
  const app = initializeApp({ projectId: project }, "backup-recovery");
  const db = getFirestore(app, database);
  db.settings({ useBigInt: true });
  try {
    await onProgress("VALIDANDO_EMULADOR_VAZIO");
    if ((await db.listCollections()).length) throw new Error("RECOVERY_EMULATOR_NOT_EMPTY");
    // Validate every document before the first write. Never write production.
    const rows = data.documents.map(doc => ({ ref: db.doc(doc.path), fields: decode(doc.fields, db, data) }));
    for (let i = 0; i < rows.length; i += 200) {
      const batch = db.batch();
      for (const row of rows.slice(i, i + 200)) batch.create(row.ref, row.fields);
      await batch.commit();
      await onProgress(`RESTAURADOS_${Math.min(i + 200, rows.length)}_DE_${rows.length}`);
    }
    await onProgress("COMPARANDO_DOCUMENTOS_RESTAURADOS");
    const recovered = await exportDocuments(db, 10000, (visits) => {
      if (visits % 500 === 0) console.log(`Comparacao local: ${visits} visitas.`);
    });
    const byPath = new Map(recovered.map(doc => [doc.path, doc.fields]));
    if (byPath.size !== rows.length) throw new Error("RECOVERY_COUNT_MISMATCH");
    for (const doc of data.documents) {
      const expected = comparable(doc.fields, data, { project, database });
      const actual = byPath.get(doc.path);
      if (!actual) throw new Error("RECOVERY_DOCUMENT_MISSING");
      try { assert.deepEqual(comparable(actual, { project, database }, { project, database }), expected); }
      catch { throw new Error("RECOVERY_FIELD_MISMATCH"); }
    }
    return recovered.length;
  } finally { await db.terminate(); await deleteApp(app); }
}

// Only extract fields needed by the migration planner; never print record IDs or contents.
function migrationPlanFromBackup(data) {
  verify(data);
  const names = ["vehicles", "drivers", "routes", "maintenances", "fuelings"];
  const fields = new Set(["status", "storeId", "vehicleId", "driverId", "active", "currentKm", "startKm", "endKm", "odometerKm", "operationsVersion", "activeRouteId", "activeMaintenanceId"]);
  const rows = Object.fromEntries(names.map(name => [name, []]));
  for (const doc of data.documents) {
    const [collection, id, ...nested] = doc.path.split("/");
    if (nested.length || !names.includes(collection)) continue;
    const row = { id };
    for (const [key, value] of doc.fields.v) {
      if (!fields.has(key)) continue;
      if (value === null || typeof value === "string" || typeof value === "boolean") row[key] = value;
      else if (value?.t === "integer") {
        const number = Number(value.v);
        if (!Number.isSafeInteger(number)) throw new Error("UNSAFE_MIGRATION_INTEGER");
        row[key] = number;
      } else if (value?.t === "number") row[key] = Number(value.v);
      else throw new Error("UNEXPECTED_MIGRATION_FIELD_TYPE");
    }
    rows[collection].push(row);
  }
  const plan = planFleetMigration(rows);
  if (plan.changes.some(change => !Number.isFinite(change.patch.currentKm ?? 0))) throw new Error("INVALID_MIGRATION_KM");
  return plan;
}

function checkMigrationFromBackup(data) {
  const plan = migrationPlanFromBackup(data);
  const types = {};
  for (const conflict of plan.conflicts) {
    let kind = "OUTRO";
    if (conflict.includes("veiculo ou motorista inexistente")) kind = "ROTA_REFERENCIA_AUSENTE";
    else if (conflict.includes("motorista inativo ou loja divergente")) kind = "ROTA_MOTORISTA_OU_LOJA";
    else if (conflict.includes("operacoes simultaneas")) kind = conflict.startsWith("Motorista ") ? "MOTORISTA_ROTAS_SIMULTANEAS" : conflict.startsWith("Veiculo em manutencao ") ? "MANUTENCOES_SIMULTANEAS" : "VEICULO_ROTAS_SIMULTANEAS";
    else if (conflict.includes("rota e manutencao abertas")) kind = "ROTA_E_MANUTENCAO";
    else if (conflict.includes("veiculo inexistente")) kind = "MANUTENCAO_REFERENCIA_AUSENTE";
    else if (conflict.includes("quilometragem invalida")) kind = "KM_INVALIDO";
    else if (conflict.includes("loja historica ausente")) kind = "ROTA_SEM_LOJA_HISTORICA";
    types[kind] = (types[kind] ?? 0) + 1;
  }
  const warnings = {};
  for (const warning of plan.warnings) {
    const kind = warning.includes("motorista inativo ou loja divergente") ? "ROTA_LEGADA_PRESERVADA" : "ENCERRAMENTO_ADMINISTRADOR";
    warnings[kind] = (warnings[kind] ?? 0) + 1;
  }
  return { documents: data.documents.length, changes: plan.changes.length, conflicts: plan.conflicts.length, types, warnings };
}

const migrationCollections = ["vehicles", "drivers", "routes", "maintenances", "fuelings"];

function assertLiveMatchesBackup(data, snapshots) {
  const expected = new Map(data.documents.filter(doc => {
    const parts = doc.path.split("/");
    return parts.length === 2 && migrationCollections.includes(parts[0]);
  }).map(doc => [doc.path, doc.fields]));
  const current = snapshots.flatMap((snapshot, index) => snapshot.docs.map(row => ({
    path: `${migrationCollections[index]}/${row.id}`, fields: encode(row.data()),
  })));
  if (current.length !== expected.size) throw new Error("BACKUP_STALE");
  for (const row of current) {
    if (!expected.has(row.path)) throw new Error("BACKUP_STALE");
    // Compare complete documents, not only the fields used by the planner.
    if (JSON.stringify(comparable(row.fields, data, data)) !== JSON.stringify(comparable(expected.get(row.path), data, data))) throw new Error("BACKUP_STALE");
  }
}

async function checkLiveMigration(data) {
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("EMULATOR_ENVIRONMENT_PRESENT");
  const plan = migrationPlanFromBackup(data);
  if (plan.conflicts.length || plan.changes.length > 450) throw new Error("MIGRATION_PLAN_NOT_SAFE");
  const app = initializeApp({ projectId: data.project, credential: applicationDefault() }, "release-check");
  const db = getFirestore(app, data.database);
  db.settings({ useBigInt: true });
  try {
    const snapshots = await Promise.all(migrationCollections.map(name => db.collection(name).get()));
    assertLiveMatchesBackup(data, snapshots);
    return checkMigrationFromBackup(data);
  } finally { await db.terminate(); await deleteApp(app); }
}

async function readPassword(confirm = false, onStage = async () => {}) {
  if (!process.stdin.isTTY) throw new Error("INTERACTIVE_TERMINAL_REQUIRED");
  const sink = new Writable({ write(_chunk, _encoding, cb) { cb(); } });
  const rl = createInterface({ input: process.stdin, output: sink, terminal: true });
  try {
    process.stdout.write("Senha do backup (nao aparece na tela, minimo 16 caracteres): ");
    const password = await rl.question("");
    process.stdout.write("\n");
    if (password.length < 16) throw new Error("SHORT_PASSWORD");
    if (confirm) {
      await onStage("AGUARDANDO_REPETICAO_SENHA");
      process.stdout.write("Repita a senha: ");
      const repeated = await rl.question("");
      process.stdout.write("\n");
      if (repeated !== password) throw new Error("PASSWORD_MISMATCH");
    }
    return password;
  } finally { rl.close(); }
}

async function privatePath(path) {
  if (!path || !isAbsolute(path) || !path.toLowerCase().endsWith(".mmfb")) throw new Error("ABSOLUTE_BACKUP_PATH_REQUIRED");
  const folder = await realpath(dirname(path));
  const repo = await realpath(root);
  const rel = relative(repo, folder);
  if (!rel || (rel !== ".." && !rel.startsWith(`..${sep}`) && !isAbsolute(rel))) throw new Error("OUTSIDE_REPOSITORY_REQUIRED");
  return resolve(folder, basename(path));
}

async function exportDocuments(db, maxVisits, onProgress = () => {}) {
  const documents = [];
  let visits = 0;
  async function walk(collections) {
    for (const col of collections) {
      // Includes absent parents with existing subcollections.
      const refs = await col.listDocuments();
      if (visits + refs.length > maxVisits) throw new Error("DOCUMENT_LIMIT");
      for (const ref of refs) {
        if (++visits > maxVisits) throw new Error("DOCUMENT_LIMIT");
        const snap = await ref.get();
        if (snap.exists) documents.push({ path: ref.path, fields: encode(snap.data()) });
        await walk(await ref.listCollections());
        onProgress(visits, documents.length);
      }
    }
  }
  await walk(await db.listCollections());
  return documents;
}

async function exportUsers(auth, maxUsers) {
  const users = [];
  let pageToken;
  do {
    const page = await auth.listUsers(Math.min(1000, maxUsers - users.length + 1), pageToken);
    // toJSON returns optional undefined properties: normalize to the file's exact schema.
    users.push(...page.users.map(user => JSON.parse(JSON.stringify(user.toJSON()))));
    if (users.length > maxUsers) throw new Error("USER_LIMIT");
    pageToken = page.pageToken;
  } while (pageToken);
  return users;
}

async function main() {
  const args = process.argv.slice(2);
  const arg = name => args.find(a => a.startsWith(`--${name}=`))?.slice(name.length + 3);
  const status = async value => {
    if (args.includes("--local-status")) await writeFile(resolve(root, ".mm-frota-backup-status.txt"), `${value}\n`, "utf8").catch(() => undefined);
  };
  if (args.includes("--self-test")) {
    const fixture = { format: "MM-FROTA-LOGICAL-1", project: "demo-mm-frota", database: "(default)", documents: [{ path: "test/fake", fields: encode({ int: 9007199254740993n, stamp: new Timestamp(1, 123), nan: NaN, negZero: -0, bytes: Buffer.from("fake"), pos: new GeoPoint(0, 0), array: [true, null], vector: new VectorValue([1, 2]), nested: { t: "map" } }) }], auth: [{ uid: "fake-user" }] };
    const password = "only-a-fictitious-self-test";
    const encrypted = seal(fixture, password);
    assert.deepEqual(unseal(encrypted, password), fixture);
    assert.deepEqual(encode(decode(fixture.documents[0].fields, {}, fixture)), fixture.documents[0].fields);
    assert.throws(() => decode({ t: "reference", v: ["another-project", "(default)", "test/fake"] }, {}, fixture), /CROSS_DATABASE_REFERENCE/);
    assert.deepEqual(verify(unseal(encrypted, password)), { documents: 1, authUsers: 1, authHashesPresent: 0 });
    const sample = { ...fixture, documents: [{ path: "vehicles/demo", fields: encode({ currentKm: 10n, status: "disponivel" }) }] };
    assert.deepEqual(checkMigrationFromBackup(sample), { documents: 1, changes: 1, conflicts: 0, types: {}, warnings: {} });
    const matching = [{ docs: [{ id: "demo", data: () => ({ status: "disponivel", currentKm: 10n }) }] }, ...Array.from({ length: 4 }, () => ({ docs: [] }))];
    assert.doesNotThrow(() => assertLiveMatchesBackup(sample, matching));
    matching[0].docs[0].data = () => ({ status: "disponivel", currentKm: 11n });
    assert.throws(() => assertLiveMatchesBackup(sample, matching), /BACKUP_STALE/);
    const withConflict = { ...sample, documents: [...sample.documents, { path: "routes/demo", fields: encode({ status: "em_andamento", vehicleId: "demo", driverId: "missing" }) }] };
    assert.deepEqual(checkMigrationFromBackup(withConflict).types, { ROTA_REFERENCIA_AUSENTE: 1 });
    assert.throws(() => unseal(encrypted, "incorrect"));
    encrypted[encrypted.length - 20] ^= 1;
    assert.throws(() => unseal(encrypted, password));
    const ref = (path, exists, children = []) => ({ path, get: async () => ({ exists, data: () => ({ value: 1n }) }), listCollections: async () => children });
    const col = (...refs) => ({ listDocuments: async () => refs });
    const fakeDb = { listCollections: async () => [col(ref("a/missing", false, [col(ref("a/missing/b/exists", true))]), ref("a/exists", true))] };
    assert.deepEqual((await exportDocuments(fakeDb, 3)).map(d => d.path), ["a/missing/b/exists", "a/exists"]);
    await assert.rejects(exportDocuments(fakeDb, 2), /DOCUMENT_LIMIT/);
    const fakeAuth = { listUsers: async (_size, pageToken) => pageToken ? { users: [{ toJSON: () => ({ uid: "two", passwordHash: undefined }) }] } : { users: [{ toJSON: () => ({ uid: "one" }) }], pageToken: "next" } };
    assert.deepEqual(await exportUsers(fakeAuth, 2), [{ uid: "one" }, { uid: "two" }]);
    await assert.rejects(exportUsers(fakeAuth, 1), /USER_LIMIT/);
    console.log("SELF-TEST OK: typed values, encryption, invalid password, tampering, recursive traversal and limits, Auth pagination.");
    return;
  }
  const output = await privatePath(arg("file") ?? process.env.MM_FROTA_BACKUP_FILE);
  if (args.includes("--supabase-private-import")) {
    const resultPath=resolve(root,".mm-frota-supabase-import.json");
    const report={status:"PREPARING",productionModified:false,realDatabaseImportPerformed:false,realAuthTestPerformed:false};
    const save=async(stage)=>{report.status=stage;await writeFile(resultPath,JSON.stringify(report,null,2),"utf8");console.log(stage);};
    try {
      await save("CHECKING_LOCAL_POSTGRES");
      const {checkLocalPostgres,importPrivateBackup}=await import("./supabase/private-postgres.mjs");
      checkLocalPostgres();
      const file=await readFile(output),hash=createHash("sha256").update(file).digest("hex");
      const prior=JSON.parse(await readFile(resolve(root,".mm-frota-supabase-preflight.json"),"utf8"));
      if(prior.status!=="PREFLIGHT_COMPLETED"||prior.projectionVersion!=="legacy-3"||prior.sourceFileSha256!==hash||prior.summary?.reviewRequired!==0||!prior.recoveryConfirmed)throw Error("VERIFIED_BACKUP_REQUIRED");
      await save("AWAITING_PASSWORD");
      const data=unseal(file,await readPassword());verify(data);
      if(data.project!=="grupomm-frota-69a09"||data.database!=="(default)")throw Error("WRONG_BACKUP_PROJECT");
      const {planProjection}=await import("./supabase/projection-plan.mjs");
      const plan=planProjection(data.documents,data.auth);
      if(plan.summary.reviewRequired||plan.summary.archiveOnly)throw Error("UNRESOLVED_PROJECTION");
      report.sourceFileSha256=hash;report.sourceCompletedAt=data.completedAt;report.documents=plan.summary.archiveDocuments;
      process.env.TZ="America/Sao_Paulo";
      const imported=await importPrivateBackup(data.documents,plan,save);
      Object.assign(report,imported,{realDatabaseImportPerformed:true});
      await save("PRIVATE_IMPORT_VERIFIED");
      if(args.includes("--read-only-auth-check")){
        await save("CHECKING_AUTH_DIRECTORY_READ_ONLY");
        if(process.env.FIREBASE_AUTH_EMULATOR_HOST||process.env.FIRESTORE_EMULATOR_HOST)throw Error("EMULATOR_ENVIRONMENT_PRESENT");
        const app=initializeApp({projectId:data.project,credential:applicationDefault()},"private-auth-check");
        try{
          const accounts=[];let pageToken;
          do{
            const page=await getAuth(app).listUsers(1000,pageToken);
            accounts.push(...page.users.map(u=>({uid:u.uid,email:u.email,disabled:u.disabled})));
            if(accounts.length>10000)throw Error("AUTH_DIRECTORY_LIMIT");
            pageToken=page.pageToken;
          }while(pageToken);
          const {checkAuthDirectory}=await import("./supabase/auth-directory-check.mjs");
          report.authDirectory=checkAuthDirectory(plan,accounts);
          report.authDirectoryReadOnlyCompleted=true;
        }finally{await deleteApp(app);}
      }
      await save("PRIVATE_IMPORT_COMPLETED");
      console.log("Importacao, leitura e comparacao concluidas. A instancia temporaria foi removida.");
      console.log("Senhas e autenticacao real ainda exigem validacao; nao publique.");
      return;
    }catch(error){
      report.reason=/^[A-Z_]+$/.test(error?.message??"")?error.message:"PRIVATE_IMPORT_FAILED";
      await save("PRIVATE_IMPORT_INTERRUPTED");throw Error(report.reason);
    }
  }
  if (args.includes("--supabase-preflight")) {
    // This code path performs no Firebase or PostgreSQL network requests.
    // Output contains aggregates only; never emit paths, login names or raw rows.
    const resultPath=resolve(root,".mm-frota-supabase-preflight.json");
    await writeFile(resultPath,JSON.stringify({status:"AWAITING_PASSWORD"}),"utf8");
    try {
      const file=await readFile(output);
      const hash=createHash("sha256").update(file).digest("hex");
      const proof=await readFile(resolve(root,".mm-frota-recovery-status.txt"),"utf8").catch(()=>"");
      const recoveryConfirmed=proof.includes("SHA256:"+hash)&&/^RESTAURACAO_EMULADOR_OK_DOCUMENTOS_\d+/m.test(proof);
      const data=unseal(file,await readPassword());
      verify(data);
      if(data.project!=="grupomm-frota-69a09"||data.database!=="(default)")throw Error("WRONG_BACKUP_PROJECT");
      const {planProjection}=await import("./supabase/projection-plan.mjs");
      const {summary,dispositions}=planProjection(data.documents,data.auth);
      const {diagnoseLegacy}=await import("./supabase/legacy-diagnostics.mjs");
      const diagnostics=diagnoseLegacy(data.documents,dispositions);
      const report={status:"PREFLIGHT_COMPLETED",projectionVersion:"legacy-3",backupCompletedAt:typeof data.completedAt==="string"?data.completedAt:null,recoveryConfirmed,sourceFileSha256:hash,summary,diagnostics,realDatabaseImportPerformed:false,realAuthTestPerformed:false,productionModified:false};
      await writeFile(resultPath,JSON.stringify(report,null,2),"utf8");
      console.log("CONFERENCIA LOCAL CONCLUIDA:",JSON.stringify(summary,null,2));
      console.log("Nenhum dado enviado ou alterado. Os numeros de revisao nao autorizam a publicacao.");
      return;
    } catch(error) {
      const reason=/^[A-Z_]+$/.test(error?.message??"")?error.message:"PREFLIGHT_FAILED";
      await writeFile(resultPath,JSON.stringify({status:"PREFLIGHT_FAILED",reason}),"utf8");
      throw Error(reason);
    }
  }
  if (args.includes("--restore-check")) {
    await status("AGUARDANDO_SENHA_RECUPERACAO");
    const file = await readFile(output);
    const data = unseal(file, await readPassword());
    if (data.project !== arg("project") || data.database !== "(default)") throw new Error("WRONG_BACKUP_PROJECT");
    console.log(`Senha confirmada. Arquivo aberto e autenticado. Iniciando recuperacao local de ${data.documents.length} documentos.`);
    const count = await restoreInEmulator(data, async stage => { console.log(stage); await status(stage); });
    await status(`RESTAURACAO_EMULADOR_OK_DOCUMENTOS_${count}\nSHA256:${createHash("sha256").update(file).digest("hex")}`);
    console.log(`RECUPERACAO FIRESTORE VALIDADA: ${count} documentos. Nenhum dado de producao foi alterado. Auth nao incluido.`);
    return;
  }
  if (args.includes("--check-live")) {
    if (arg("project") !== "grupomm-frota-69a09" || !args.includes("--maintenance-window")) throw new Error("EXPLICIT_CONFIRMATION_REQUIRED");
    await status("COMPARANDO_BACKUP_COM_FIRESTORE");
    const data = unseal(await readFile(output), await readPassword());
    if (data.project !== arg("project") || data.database !== "(default)") throw new Error("WRONG_BACKUP_PROJECT");
    const summary = await checkLiveMigration(data);
    await status(`BASE_ATUAL_CONFERE_DOCUMENTOS_${summary.documents}_ALTERACOES_${summary.changes}_CONFLITOS_${summary.conflicts}`);
    console.log("Base atual dos cadastros confere com o backup. Nenhuma escrita:", summary);
    return;
  }
  if (args.includes("--check-migration")) {
    await status("SIMULANDO_BACKUP");
    const data = unseal(await readFile(output), await readPassword());
    if (data.project !== arg("project") || data.database !== "(default)") throw new Error("WRONG_BACKUP_PROJECT");
    const summary = checkMigrationFromBackup(data);
    console.log("Simulacao local (nenhuma escrita):", summary);
    await status(`SIMULACAO_DOCUMENTOS_${summary.documents}_ALTERACOES_${summary.changes}_CONFLITOS_${summary.conflicts}\nTIPOS:${JSON.stringify(summary.types)}\nAVISOS:${JSON.stringify(summary.warnings)}`);
    if (summary.conflicts || summary.changes > 450) process.exitCode = 1;
    return;
  }
  if (args.includes("--verify")) {
    const file = await readFile(output);
    console.log("Verified:", verify(unseal(file, await readPassword())), "SHA256:", createHash("sha256").update(file).digest("hex"));
    return;
  }
  const project = arg("project"), database = arg("database");
  if (!project || !database || arg("confirm") !== project || !args.includes("--maintenance-window")) throw new Error("EXPLICIT_CONFIRMATION_REQUIRED");
  if (process.env.FIRESTORE_EMULATOR_HOST || process.env.FIREBASE_AUTH_EMULATOR_HOST) throw new Error("EMULATOR_ENVIRONMENT_PRESENT");
  const maxVisits = Number(arg("max-docs") ?? 1000), maxUsers = Number(arg("max-users") ?? 1000);
  if (!Number.isInteger(maxVisits) || maxVisits < 1 || maxVisits > 10000 || !Number.isInteger(maxUsers) || maxUsers < 1 || maxUsers > 10000) throw new Error("INVALID_LIMIT");
  await status("AGUARDANDO_SENHA");
  const password = await readPassword(true, status);
  console.log("Senha confirmada. Conectando ao Firestore; aguarde, isso pode levar alguns minutos.");
  await status("CONECTANDO_FIRESTORE");
  const app = initializeApp({ projectId: project, credential: applicationDefault() });
  const db = getFirestore(app, database);
  db.settings({ useBigInt: true });
  try {
    const startedAt = new Date().toISOString();
    let lastProgress = Date.now();
    let visited = 0;
    const heartbeat = setInterval(() => {
      console.log(`Backup em andamento: ${visited} visitas concluidas. Nao feche a janela.`);
    }, 15000);
    let documents;
    try {
      documents = await exportDocuments(db, maxVisits, (visits) => {
        visited = visits;
        if (Date.now() - lastProgress >= 5000 || visits === 1) {
          lastProgress = Date.now();
          void status(`LENDO_FIRESTORE_${visits}`);
        }
      });
    } finally { clearInterval(heartbeat); }
    console.log("Leitura concluida. Criptografando e verificando o arquivo.");
    await status("CRIPTOGRAFANDO");
    const auth = args.includes("--include-auth") ? await exportUsers(getAuth(app), maxUsers) : null;
    const data = { format: "MM-FROTA-LOGICAL-1", project, database, startedAt, completedAt: new Date().toISOString(), documents, auth };
    const summary = verify(data);
    const encrypted = seal(data, password);
    assert.deepEqual(unseal(encrypted, password), data);
    const handle = await open(output, "wx", 0o600);
    try { await handle.writeFile(encrypted); await handle.sync(); } finally { await handle.close(); }
    const saved = await readFile(output);
    assert.deepEqual(unseal(saved, password), data);
    console.log("Local backup verified:", summary, "SHA256:", createHash("sha256").update(saved).digest("hex"));
    if (args.includes("--release-backup")) {
      const plan = checkMigrationFromBackup(data);
      console.log("Simulacao da nova copia:", plan);
      await status(`SIMULACAO_DOCUMENTOS_${plan.documents}_ALTERACOES_${plan.changes}_CONFLITOS_${plan.conflicts}\nTIPOS:${JSON.stringify(plan.types)}\nAVISOS:${JSON.stringify(plan.warnings)}\nSHA256:${createHash("sha256").update(saved).digest("hex")}`);
      if (plan.conflicts || plan.changes > 450) process.exitCode = 1;
    }
  } finally { await db.terminate(); await deleteApp(app); }
}

main().catch(async error => {
  // Never show document contents, credentials or private authentication metadata.
  const reason = /^[A-Z_]+$/.test(error?.message ?? "") ? error.message : "CHECK_AUTHORIZATION_PATH_QUOTA_OR_INTEGRITY";
  console.error("Backup not completed. Error:", reason);
  if (process.argv.includes("--local-status")) {
    const grpcCode = Number.isInteger(error?.code) && error.code >= 1 && error.code <= 16 ? ` GRPC_${error.code}` : "";
    await writeFile(resolve(root, ".mm-frota-backup-status.txt"), `ERRO_${reason}${grpcCode}\n`, "utf8").catch(() => undefined);
  }
  process.exitCode = 1;
});
