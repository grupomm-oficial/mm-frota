import assert from "node:assert/strict";
import { initializeApp, deleteApp } from "firebase/app";
import { connectAuthEmulator, getAuth, signOut } from "firebase/auth";
import { collection, connectFirestoreEmulator, doc, getDocFromServer, getDocsFromServer, initializeFirestore, terminate, type Firestore } from "firebase/firestore";
import { DEMO_PASSWORD, DEMO_PROJECT, DEMO_USERS, assertDemoEnvironment, seedDemoFleet } from "./demo-fixtures.mjs";
import { signInFleetUser } from "../lib/auth-session";
import { getVehicleDocsForUser, getRecordDocsForUserByVehicles } from "../lib/firestore-access";
import { startRoute, closeRoute, createFueling, startMaintenance, completeMaintenance, correctFleetRecord } from "../lib/fleet-operations";
import { buildRouteDistanceReview, type RouteDistanceRecord } from "../lib/route-closing-review";
import { buildReportAnalytics, getMonthKeyFromIso, type ReportRouteRecord, type ReportVehicleRecord, type ReportRefuelRecord, type ReportMaintenanceRecord } from "../lib/reporting";
import { saveMonthlyClosing, getClosingVersions } from "../lib/monthly-closing";

async function withClient<T>(name: string, action: (db: Firestore, login: (index: number) => Promise<{ id: string; name: string; role: string }>, logout: () => Promise<void>) => Promise<T>) {
  const app = initializeApp({ apiKey: "demo-mm-frota-local", projectId: DEMO_PROJECT, authDomain: `${DEMO_PROJECT}.firebaseapp.com` }, name);
  const auth = getAuth(app);
  connectAuthEmulator(auth, "http://127.0.0.1:9099", { disableWarnings: true });
  const db = initializeFirestore(app, { experimentalForceLongPolling: true });
  connectFirestoreEmulator(db, "127.0.0.1", 8085);
  try {
    return await action(db, async (index) => {
      const fixture = DEMO_USERS[index];
      const session = await signInFleetUser(auth, db, fixture.username, DEMO_PASSWORD);
      return { id: session.uid, name: fixture.name, role: session.role };
    }, () => signOut(auth));
  } finally {
    await signOut(auth).catch(() => undefined);
    await terminate(db);
    await deleteApp(app);
  }
}

async function records(db: Firestore, name: string) {
  return (await getDocsFromServer(collection(db, name))).docs.map(row => ({ ...row.data(), id: row.id }));
}

async function verifyRestored(db: Firestore) {
  const vehicles = await records(db, "vehicles");
  const vehicle = await getDocFromServer(doc(db, "vehicles", "homolog-v1"));
  assert.equal(vehicle.data()?.currentKm, 225);
  assert.equal(vehicle.data()?.status, "disponivel");
  assert.equal(vehicle.data()?.activeRouteId, null);
  assert.equal(vehicle.data()?.activeMaintenanceId, null);
  assert.equal((await getDocFromServer(doc(db, "drivers", "homolog-d1"))).data()?.activeRouteId, null);
  assert.equal(vehicles.length, 2);
  const routes = await records(db, "routes") as unknown as ReportRouteRecord[];
  assert.equal(routes.filter(r => r.status === "finalizada").length, 4);
  assert.equal(routes.filter(r => r.status === "cancelada").length, 1);
  const month = getMonthKeyFromIso(routes.find(r => r.status === "finalizada")?.endAt);
  assert.ok(month);
  const versions = await getClosingVersions(db, month);
  assert.deepEqual(versions.map(v => v.revision), [2, 1]);
  assert.deepEqual(versions.map(v => v.analytics.overview.totalCost), [155, 140]);
  assert.deepEqual(versions.map(v => v.analytics.overview.totalKm), [120, 120]);
  assert.equal((await getDocFromServer(doc(db, "monthlySummaries", month))).data()?.revision, 2);
  assert.equal((await records(db, "fuelings")).length, 1);
  assert.equal((await records(db, "maintenances")).length, 1);
  const audits = await records(db, "auditLogs");
  assert.equal(audits.length, 16);
  return { vehicles: vehicles.length, routes: routes.length, closingVersions: versions.length, auditEvents: audits.length, currentKm: vehicle.data()?.currentKm };
}

async function simulate() {
  assertDemoEnvironment();
  if (process.argv.includes("--verify")) {
    await withClient("restore-check", async (db, login, logout) => {
      const admin = await login(0);
      assert.equal(admin.role, "admin");
      console.log("RESTAURAÇÃO FICTÍCIA VALIDADA", JSON.stringify(await verifyRestored(db)));
      await logout();
      const operator = await login(1);
      assert.deepEqual((await getVehicleDocsForUser(db, operator)).map(v => v.id), ["homolog-v1"]);
      await assert.rejects(getDocFromServer(doc(db, "vehicles", "homolog-v2")));
    });
    return;
  }
  await seedDemoFleet();
  await withClient("simulation", async (db, login, logout) => {
    const operator = await login(1);
    assert.equal(operator.role, "user");
    assert.deepEqual((await getVehicleDocsForUser(db, operator)).map(v => v.id), ["homolog-v1"]);
    await assert.rejects(getDocFromServer(doc(db, "vehicles", "homolog-v2")));
    const input = { vehicleId: "homolog-v1", driverId: "homolog-d1", origem: "Entrega", destino: "Destino Demo", observacoes: null };
    await assert.rejects(startRoute(db, operator, { ...input, startKm: 100, driverId: "homolog-d2" }));
    for (const km of [100, 120, 140]) {
      const route = await startRoute(db, operator, { ...input, startKm: km });
      await closeRoute(db, operator, route.id, { status: "finalizada", endKm: km + 20, destino: input.destino, observacoes: null });
    }
    const attempts = await Promise.allSettled([startRoute(db, operator, { ...input, startKm: 160 }), startRoute(db, operator, { ...input, startKm: 160 })]);
    const successes = attempts.flatMap(result => result.status === "fulfilled" ? [result.value] : []);
    assert.equal(successes.length, 1);
    const route = successes[0];
    const routeSnapshot = await getDocFromServer(doc(db, "routes", route.id));
    const routeRecord = { ...routeSnapshot.data(), id: route.id } as RouteDistanceRecord;
    const history = (await getRecordDocsForUserByVehicles(db, "routes", operator, [input.vehicleId])).map(row => ({ ...row.data(), id: row.id } as RouteDistanceRecord));
    const review = buildRouteDistanceReview(routeRecord, history, 220, input.destino, null);
    assert.equal(review.distanceKm, 60);
    assert.equal(review.averageKm, 20);
    assert.ok(review.warning);
    await assert.rejects(closeRoute(db, operator, route.id, { status: "finalizada", endKm: 159, destino: input.destino, observacoes: null }));
    await closeRoute(db, operator, route.id, { status: "finalizada", endKm: review.endKm, destino: review.destination, observacoes: review.notes, reviewedRoute: { vehicleId: input.vehicleId, driverId: input.driverId, origem: input.origem, startKm: review.startKm } });
    await assert.rejects(closeRoute(db, operator, route.id, { status: "finalizada", endKm: 220, destino: input.destino, observacoes: null }));
    const cancelled = await startRoute(db, operator, { ...input, startKm: 220 });
    await closeRoute(db, operator, cancelled.id, { status: "cancelada", cancelReason: "Simulação de cancelamento" });
    const date = new Date().toISOString();
    const fuelId = await createFueling(db, operator, { vehicleId: input.vehicleId, odometerKm: 220, liters: 10, pricePerL: 6, total: 60, date, stationName: "Posto Demo" });
    const maintenance = await startMaintenance(db, operator, { vehicleId: input.vehicleId, odometerKm: 220, cost: 80, type: "Revisão", date, notes: null, workshopName: "Oficina Demo" });
    await assert.rejects(startRoute(db, operator, { ...input, startKm: 220 }));
    await completeMaintenance(db, operator, maintenance, 225);
    await assert.rejects(getDocsFromServer(collection(db, "monthlySummaries")));
    console.log("OPERAÇÃO VALIDADA: concorrência, KM, alerta, cancelamento, abastecimento, manutenção e isolamento de loja.");
    await logout();
    const admin = await login(0);
    assert.equal(admin.role, "admin");
    const month = getMonthKeyFromIso(date);
    assert.ok(month);
    async function analytics() {
      const [vehicles, routes, fuels, maintenances] = await Promise.all([records(db, "vehicles"), records(db, "routes"), records(db, "fuelings"), records(db, "maintenances")]);
      const refuels = fuels.map(row => ({ ...row, totalCost: (row as unknown as { total: number }).total })) as unknown as ReportRefuelRecord[];
      return buildReportAnalytics({ monthKey: month!, vehicles: vehicles as unknown as ReportVehicleRecord[], routes: routes as unknown as ReportRouteRecord[], refuels, maintenances: maintenances as unknown as ReportMaintenanceRecord[] });
    }
    const first = await analytics();
    assert.equal(first.overview.totalKm, 120);
    assert.equal(first.overview.totalCost, 140);
    await saveMonthlyClosing(db, admin, month, first, 0, "Fechamento simulado");
    const previousFuel = (await getDocFromServer(doc(db, "fuelings", fuelId))).data()!;
    await correctFleetRecord(db, admin, "fuelings", fuelId, { total: previousFuel.total }, { total: 75, pricePerL: 7.5, editReason: "Correção simulada", updatedAt: new Date().toISOString(), updatedById: admin.id, updatedByName: admin.name });
    const second = await analytics();
    assert.equal(second.overview.totalCost, 155);
    await saveMonthlyClosing(db, admin, month, second, 1, "Revisão simulada");
    console.log("FECHAMENTO VALIDADO", JSON.stringify(await verifyRestored(db)));
  });
}

simulate().catch(error => { console.error(error); process.exitCode = 1; });
