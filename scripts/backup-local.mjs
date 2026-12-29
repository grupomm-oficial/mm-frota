import { applicationDefault, deleteApp, initializeApp } from "firebase-admin/app";
import { DocumentReference, GeoPoint, Timestamp, getFirestore } from "firebase-admin/firestore";
import { getAuth } from "firebase-admin/auth";
import { VectorValue } from "@google-cloud/firestore";
import { createCipheriv, createDecipheriv, createHash, randomBytes, scryptSync } from "node:crypto";
import { open, readFile, realpath } from "node:fs/promises";
import { basename, dirname, isAbsolute, relative, resolve, sep } from "node:path";
import { fileURLToPath } from "node:url";
import { createInterface } from "node:readline/promises";
import { Writable } from "node:stream";
import assert from "node:assert/strict";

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
    const body = Buffer.concat([decipher.update(file.subarray(header.length, -16)), decipher.final()]);
    try { return JSON.parse(body.toString("utf8")); } finally { body.fill(0); }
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

async function readPassword(confirm = false) {
  if (!process.stdin.isTTY) throw new Error("INTERACTIVE_TERMINAL_REQUIRED");
  const sink = new Writable({ write(_chunk, _encoding, cb) { cb(); } });
  const rl = createInterface({ input: process.stdin, output: sink, terminal: true });
  try {
    process.stdout.write("Senha do backup (nao aparece na tela, minimo 16 caracteres): ");
    const password = await rl.question("");
    process.stdout.write("\n");
    if (password.length < 16) throw new Error("SHORT_PASSWORD");
    if (confirm) {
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

async function exportDocuments(db, maxVisits) {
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
  if (args.includes("--self-test")) {
    const fixture = { format: "MM-FROTA-LOGICAL-1", project: "demo-mm-frota", database: "(default)", documents: [{ path: "test/fake", fields: encode({ int: 9007199254740993n, stamp: new Timestamp(1, 123), nan: NaN, negZero: -0, bytes: Buffer.from("fake"), pos: new GeoPoint(0, 0), array: [true, null], vector: new VectorValue([1, 2]), nested: { t: "map" } }) }], auth: [{ uid: "fake-user" }] };
    const password = "only-a-fictitious-self-test";
    const encrypted = seal(fixture, password);
    assert.deepEqual(unseal(encrypted, password), fixture);
    assert.deepEqual(verify(unseal(encrypted, password)), { documents: 1, authUsers: 1, authHashesPresent: 0 });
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
  const output = await privatePath(arg("file"));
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
  const password = await readPassword(true);
  const app = initializeApp({ projectId: project, credential: applicationDefault() });
  const db = getFirestore(app, database);
  db.settings({ useBigInt: true });
  try {
    const startedAt = new Date().toISOString();
    const documents = await exportDocuments(db, maxVisits);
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
  } finally { await db.terminate(); await deleteApp(app); }
}

main().catch(error => {
  // Never show document contents, credentials or private authentication metadata.
  console.error("Backup not completed. Error:", /^[A-Z_]+$/.test(error?.message ?? "") ? error.message : "CHECK_AUTHORIZATION_PATH_QUOTA_OR_INTEGRITY");
  process.exitCode = 1;
});
