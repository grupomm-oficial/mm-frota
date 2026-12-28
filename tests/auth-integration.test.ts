import { after, before, test } from "node:test";
import assert from "node:assert/strict";
import { initializeApp, deleteApp, type FirebaseApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signOut, type Auth } from "firebase/auth";
import { connectFirestoreEmulator, initializeFirestore, doc, getDocFromServer, getDocsFromServer, collection, updateDoc, terminate, type Firestore } from "firebase/firestore";
import { DEMO_PASSWORD, DEMO_PROJECT, seedDemoFleet, assertDemoEnvironment } from "../scripts/demo-fixtures.mjs";
import { signInFleetUser, changeFleetPassword } from "../lib/auth-session";
import { getVehicleDocsForUser, getRecordDocsForUserByVehicles } from "../lib/firestore-access";
import { startRoute, closeRoute, createFueling, startMaintenance, completeMaintenance } from "../lib/fleet-operations";

let app: FirebaseApp;
let auth: Auth;
let db: Firestore;

before(async () => {
  assertDemoEnvironment();
  await seedDemoFleet();
  app = initializeApp({ apiKey: "demo-mm-frota-local", projectId: DEMO_PROJECT, authDomain: DEMO_PROJECT + ".firebaseapp.com" }, "auth-integration");
  auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  db = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8085);
});
after(async () => {
  if (auth) await signOut(auth).catch(() => undefined);
  if (db) await terminate(db);
  if (app) await deleteApp(app);
});

test("login real no emulador: credenciais inválidas, bloqueio e administrador", async () => {
  await assert.rejects(signInFleetUser(auth, db, "admin.demo", "senha-errada"));
  assert.equal(auth.currentUser, null);
  await assert.rejects(signInFleetUser(auth, db, "bloqueado.demo", DEMO_PASSWORD), /inativo/i);
  assert.equal(auth.currentUser, null);
  const session = await signInFleetUser(auth, db, " ADMIN.DEMO ", DEMO_PASSWORD);
  assert.equal(session.role, "admin");
  assert.equal(session.mustChangePassword, false);
  assert.equal(session.uid, "homolog-admin");
  const profile = await getDocFromServer(doc(db, "users", session.uid));
  assert.ok(profile.data()?.lastLoginAt?.toDate());
  assert.ok((await getDocsFromServer(collection(db, "vehicles"))).size >= 2);
  await signOut(auth);
});

test("primeiro acesso exige troca de senha, senha nova autentica", async () => {
  const session = await signInFleetUser(auth, db, "primeiro.demo", DEMO_PASSWORD);
  assert.equal(session.mustChangePassword, true);
  await assert.rejects(changeFleetPassword(auth, db, session.uid, "curta"));
  await changeFleetPassword(auth, db, session.uid, "NovaSenhaDemo2026!");
  await signOut(auth);
  await assert.rejects(signInFleetUser(auth, db, "primeiro.demo", DEMO_PASSWORD));
  const updated = await signInFleetUser(auth, db, "primeiro.demo", "NovaSenhaDemo2026!");
  assert.equal(updated.mustChangePassword, false);
  await signOut(auth);
});

test("responsável autenticado executa operações e não acessa veículos de outra loja", async () => {
  const session = await signInFleetUser(auth, db, "responsavel.demo", DEMO_PASSWORD);
  assert.equal(session.role, "user");
  const actor = { id: session.uid, role: session.role, name: "Responsavel Demo" };
  const vehicles = await getVehicleDocsForUser(db, actor);
  assert.deepEqual(vehicles.map((vehicle) => vehicle.id), ["homolog-v1"]);
  await assert.rejects(getDocFromServer(doc(db, "vehicles", "homolog-v2")));
  await assert.rejects(getDocsFromServer(collection(db, "monthlySummaries")));
  const routeData = { vehicleId: "homolog-v1", driverId: "homolog-d1", startKm: 100, origem: "Entrega", destino: "Destino Demo", observacoes: null };
  await assert.rejects(startRoute(db, actor, { ...routeData, driverId: "homolog-d2" }));
  const route = await startRoute(db, actor, routeData);
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 125, destino: "Destino Demo", observacoes: null });
  const fuel = await createFueling(db, actor, { vehicleId: "homolog-v1", odometerKm: 130, liters: 10, pricePerL: 6, total: 60, date: new Date().toISOString(), stationName: "Posto Demo" });
  const maintenance = await startMaintenance(db, actor, { vehicleId: "homolog-v1", odometerKm: 130, cost: 80, type: "Revisao", date: new Date().toISOString(), notes: null, workshopName: "Oficina Demo" });
  await completeMaintenance(db, actor, maintenance, 135);
  assert.equal((await getDocFromServer(doc(db, "vehicles", "homolog-v1"))).data()?.currentKm, 135);
  await assert.rejects(updateDoc(doc(db, "users", session.uid), { role: "admin" }));
  assert.ok((await getRecordDocsForUserByVehicles(db, "routes", actor, ["homolog-v1"])).some((row) => row.id === route.id));
  assert.ok((await getRecordDocsForUserByVehicles(db, "fuelings", actor, ["homolog-v1"])).some((row) => row.id === fuel));
  assert.ok((await getRecordDocsForUserByVehicles(db, "maintenances", actor, ["homolog-v1"])).some((row) => row.id === maintenance));
  await signOut(auth);
});

test("administrador bloqueia responsável e sessão perde acesso às operações", async () => {
  const session = await signInFleetUser(auth, db, "admin.demo", DEMO_PASSWORD);
  assert.equal(session.role, "admin");
  const { parseManagedUser, changeUserAccess } = await import("../lib/user-management");
  const snapshot = await getDocFromServer(doc(db, "users", "homolog-operador"));
  await changeUserAccess(db, { id: session.uid, name: "Administrador Demo" }, parseManagedUser(snapshot.id, snapshot.data()!), "block");
  await signOut(auth);
  await assert.rejects(signInFleetUser(auth, db, "responsavel.demo", DEMO_PASSWORD), /inativo/i);
  assert.equal(auth.currentUser, null);
});
