import { after, before, beforeEach, test } from "node:test";
import assert from "node:assert/strict";
import { mkdtemp, readFile, readdir, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { initializeTestEnvironment, assertFails, assertSucceeds, type RulesTestEnvironment } from "@firebase/rules-unit-testing";
import { collection, deleteDoc, deleteField, doc, getDoc, getDocs, setDoc, updateDoc, writeBatch, serverTimestamp, type Firestore } from "firebase/firestore";
import {
  startRoute, closeRoute, startMaintenance, completeMaintenance, createFueling,
  correctFleetRecord, deleteFleetRecord, updateRouteNotes, updateVehicleRegistration,
} from "../lib/fleet-operations";
import { getRecordDocsForUserByVehicles } from "../lib/firestore-access";
import { planFleetMigration } from "../scripts/fleet-migration-plan.mjs";
import { changeUserAccess, generateAccessPassword, parseManagedUser, registerUserProfile, updateUserAccount, userInputSchema } from "../lib/user-management";

const actor = { id: "operator", name: "Operador", role: "user" };
const admin = { id: "admin", name: "Administrador", role: "admin" };
let env: RulesTestEnvironment;
// O ambiente retorna a fachada compat; as funcoes modulares do SDK a desembrulham.
const dbFor = (id = actor.id) => env.authenticatedContext(id).firestore() as unknown as Firestore;
const routeData = (vehicleId = "v1", driverId = "d1") => ({ vehicleId, driverId, startKm: 100, origem: null, destino: null, observacoes: null });
const fuelData = (odometerKm = 130) => ({ vehicleId: "v1", odometerKm, liters: 10, pricePerL: 6, total: 60, date: new Date().toISOString(), stationName: null });
const maintenanceData = () => ({ vehicleId: "v1", odometerKm: 100, cost: 80, type: "Troca de oleo", date: new Date().toISOString(), notes: null, workshopName: null });

before(async () => {
  assert.ok(process.env.FIRESTORE_EMULATOR_HOST, "Testes exigem o emulador; acesso a producao proibido.");
  env = await initializeTestEnvironment({ projectId: "demo-mm-frota", firestore: {
    rules: await readFile("firestore.rules", "utf8"), host: "127.0.0.1", port: 8085,
  } });
});
after(async () => { await env?.cleanup(); });
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async (context) => {
    const db = context.firestore();
    await Promise.all([
      ...[actor, admin, { id: "other", name: "Outro", role: "user" }, { id: "blocked", name: "Inativo", role: "user" }].map((user) =>
        setDoc(doc(db, "users", user.id), { name: user.name, email: `${user.id}@example.test`, username: user.id, role: user.role, storeId: "Loja A", active: user.id !== "blocked", mustChangePassword: false })),
      ...["v1", "v2"].map((id) => setDoc(doc(db, "vehicles", id), {
        plate: id, model: "Teste", storeId: "Loja A", currentKm: 100, status: "disponivel",
        responsibleUserIds: [actor.id], operationsVersion: 1, activeRouteId: null, activeMaintenanceId: null,
      })),
      ...["d1", "d2"].map((id) => setDoc(doc(db, "drivers", id), {
        name: id, storeId: "Loja A", active: true, responsibleUserId: actor.id,
        operationsVersion: 1, activeRouteId: null,
      })),
      setDoc(doc(db, "monthlySummaries", "2026-10"), { totalCusto: 100 }),
    ]);
  });
});

test("usuario nao remove/adiciona papel, loja ou status no proprio cadastro", async () => {
  const ref = doc(dbFor(), "users", actor.id);
  await assertFails(updateDoc(ref, { role: "admin" }));
  await assertFails(updateDoc(ref, { role: deleteField() }));
  await assertFails(updateDoc(ref, { storeId: deleteField() }));
  await assertFails(updateDoc(ref, { privileged: true }));
  await assertSucceeds(updateDoc(ref, { mustChangePassword: true }));
  await assertFails(updateDoc(ref, { mustChangePassword: "false" }));
});

test("usuario inativo nao se reativa e administrador nao se bloqueia", async () => {
  await assertFails(updateDoc(doc(dbFor("blocked"), "users", "blocked"), { active: true }));
  await assertFails(updateDoc(doc(dbFor("blocked"), "users", "blocked"), { mustChangePassword: false }));
  await assertFails(updateDoc(doc(dbFor(admin.id), "users", admin.id), { active: false }));
  await assertFails(updateDoc(doc(dbFor(admin.id), "users", admin.id), { role: "user" }));
});

test("acesso a veiculo alheio e totais gerenciais e bloqueado no banco", async () => {
  await assertFails(getDoc(doc(dbFor("other"), "vehicles", "v1")));
  await assertFails(getDoc(doc(dbFor(), "monthlySummaries", "2026-10")));
  await assertSucceeds(getDoc(doc(dbFor(admin.id), "monthlySummaries", "2026-10")));
  await assertFails(getDoc(doc(env.unauthenticatedContext().firestore(), "vehicles", "v1")));
});

test("quilometragem nao pode diminuir, desaparecer ou receber numero invalido", async () => {
  for (const id of [actor.id, admin.id]) {
    const ref = doc(dbFor(id), "vehicles", "v1");
    await assertFails(updateDoc(ref, { currentKm: 99 }));
    await assertFails(updateDoc(ref, { currentKm: null }));
    await assertFails(updateDoc(ref, { currentKm: deleteField() }));
    await assertFails(updateDoc(ref, { currentKm: Infinity }));
  }
  await assertFails(updateDoc(doc(dbFor(), "vehicles", "v1"), { responsibleUserIds: deleteField() }));
});

test("finalizacao revisada recusa dados de rota divergentes sem liberar as reservas", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  const input = { status: "finalizada" as const, endKm: 140, destino: "Loja", observacoes: null };
  await assert.rejects(closeRoute(db, actor, route.id, { ...input, reviewedRoute: { startKm: 99, vehicleId: "v1", driverId: "d1", origem: null } }), /dados da rota mudaram/i);
  assert.equal((await getDoc(doc(db, "routes", route.id))).data()?.status, "em_andamento");
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.activeRouteId, route.id);
  await closeRoute(db, actor, route.id, { ...input, reviewedRoute: { startKm: 100, vehicleId: "v1", driverId: "d1", origem: null } });
  const saved = (await getDoc(doc(db, "routes", route.id))).data();
  assert.equal(saved?.distanceKm, 40);
  assert.equal(saved?.reviewedRoute, undefined);
  const audit = (await getDoc(doc(dbFor(admin.id), "auditLogs", saved!.lastAuditId))).data();
  assert.equal(audit?.after.reviewedRoute, undefined);
});

test("rota exige reserva atomica do veiculo e motorista e registra auditoria", async () => {
  const db = dbFor();
  await assertFails(setDoc(doc(db, "routes", "forged"), { ...routeData(), status: "em_andamento" }));
  const route = await startRoute(db, actor, routeData());
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.activeRouteId, route.id);
  assert.equal((await getDoc(doc(db, "drivers", "d1"))).data()?.activeRouteId, route.id);
  const logs = await getDocs(collection(dbFor(admin.id), "auditLogs"));
  assert.equal(logs.size, 1);
  assert.equal(logs.docs[0].data().actorId, actor.id);
  assert.equal(logs.docs[0].data().after.lastAuditId, logs.docs[0].id);
});

test("duas telas nao iniciam rotas simultaneas no mesmo veiculo", async () => {
  const results = await Promise.allSettled([
    startRoute(dbFor(), actor, routeData("v1", "d1")),
    startRoute(dbFor(), actor, routeData("v1", "d2")),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  assert.equal((await getDocs(collection(dbFor(admin.id), "routes"))).size, 1);
});

test("mesmo motorista nao inicia duas rotas em veiculos diferentes", async () => {
  const results = await Promise.allSettled([
    startRoute(dbFor(), actor, routeData("v1", "d1")),
    startRoute(dbFor(), actor, routeData("v2", "d1")),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("telas desatualizadas nao furam reserva nem movimentam motorista inativo", async () => {
  const db = dbFor();
  await updateDoc(doc(dbFor(admin.id), "drivers", "d1"), { active: false });
  await assert.rejects(startRoute(db, actor, routeData()));
  const route = await startRoute(db, actor, routeData("v1", "d2"));
  await assert.rejects(startRoute(db, actor, routeData("v1", "d1")));
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.activeRouteId, route.id);
});

test("rotas antigas com motorista inativo de outra loja encerram sem reativar ou transferir o motorista", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "drivers", "d1"), { active: false, storeId: "Loja B" });
  });
  await assert.rejects(startRoute(db, actor, routeData("v2", "d1")));
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 140, destino: "Loja", observacoes: null });
  const driver = (await getDoc(doc(db, "drivers", "d1"))).data();
  assert.equal(driver?.active, false);
  assert.equal(driver?.storeId, "Loja B");
  assert.equal(driver?.activeRouteId, null);
  assert.equal((await getDoc(doc(db, "routes", route.id))).data()?.storeId, "Loja A");
});

test("somente administrador encerra rota antiga cuja loja historica difere do veiculo", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await env.withSecurityRulesDisabled(async (ctx) => {
    await updateDoc(doc(ctx.firestore(), "routes", route.id), { storeId: "Loja B" });
  });
  const input = { status: "finalizada" as const, endKm: 140, destino: "Loja", observacoes: null };
  await assert.rejects(closeRoute(db, actor, route.id, input));
  await closeRoute(dbFor(admin.id), admin, route.id, input);
  const saved = (await getDoc(doc(dbFor(admin.id), "routes", route.id))).data();
  assert.equal(saved?.storeId, "Loja B");
  assert.equal(saved?.status, "finalizada");
});

test("rota e manutencao disputando o mesmo veiculo nao coexistem", async () => {
  const results = await Promise.allSettled([
    startRoute(dbFor(), actor, routeData()), startMaintenance(dbFor(), actor, maintenanceData()),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("cancelar rota depois de abastecer preserva KM e libera os vinculos", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await createFueling(db, actor, fuelData());
  assert.equal(await closeRoute(db, actor, route.id, { status: "cancelada", cancelReason: "Operacao suspensa" }), 130);
  const vehicle = (await getDoc(doc(db, "vehicles", "v1"))).data();
  assert.equal(vehicle?.currentKm, 130);
  assert.equal(vehicle?.status, "disponivel");
  assert.equal((await getDoc(doc(db, "drivers", "d1"))).data()?.activeRouteId, null);
});

test("finalizacao recusa KM anterior ao abastecimento e nao pode ser repetida", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await createFueling(db, actor, fuelData());
  await assert.rejects(closeRoute(db, actor, route.id, { status: "finalizada", endKm: 120, destino: null, observacoes: null }));
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 140, destino: "Loja", observacoes: null });
  await assert.rejects(closeRoute(db, actor, route.id, { status: "finalizada", endKm: 160, destino: null, observacoes: null }));
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.currentKm, 140);
});

test("outro responsavel pelo mesmo veiculo pode encerrar a rota do colega", async () => {
  const colleague = { id: "colleague", name: "Outro responsavel", role: "user" };
  await env.withSecurityRulesDisabled(async (disabled) => {
    await setDoc(doc(disabled.firestore(), "users", colleague.id), {
      name: colleague.name, role: "user", active: true, storeId: "Loja A", mustChangePassword: false,
    });
    await updateDoc(doc(disabled.firestore(), "vehicles", "v1"), { responsibleUserIds: [actor.id, colleague.id] });
  });
  const route = await startRoute(dbFor(), actor, routeData());
  await closeRoute(dbFor(colleague.id), colleague, route.id, {
    status: "finalizada", endKm: 140, destino: null, observacoes: null,
  });
  assert.equal((await getDoc(doc(dbFor(), "routes", route.id))).data()?.finishedById, colleague.id);
});

test("abastecimento com tela desatualizada nao reduz KM nem cria registro parcial", async () => {
  const db = dbFor();
  await createFueling(db, actor, fuelData(150));
  await assert.rejects(createFueling(db, actor, fuelData(140)));
  assert.equal((await getDocs(collection(dbFor(admin.id), "fuelings"))).size, 1);
});

test("manutencao bloqueia abastecimento e a conclusao libera o veiculo uma unica vez", async () => {
  const db = dbFor();
  const id = await startMaintenance(db, actor, maintenanceData());
  await assert.rejects(createFueling(db, actor, fuelData()));
  await assert.rejects(completeMaintenance(db, actor, id, 99));
  await completeMaintenance(db, actor, id, 110);
  await assert.rejects(completeMaintenance(db, actor, id, 120));
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.activeMaintenanceId, null);
});

test("exclusao de manutencao aberta libera veiculo e registra os dados excluidos", async () => {
  const db = dbFor(admin.id);
  const id = await startMaintenance(db, admin, maintenanceData());
  await deleteFleetRecord(db, admin, "maintenances", id);
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.status, "disponivel");
  assert.equal((await getDoc(doc(db, "auditLogs", `maintenances_${id}_delete`))).data()?.before.cost, 80);
});

test("correcao administrativa de manutencao concluida preserva o maior KM", async () => {
  const db = dbFor(admin.id);
  const id = await startMaintenance(db, admin, maintenanceData());
  await completeMaintenance(db, admin, id, 150);
  const previous = (await getDoc(doc(db, "maintenances", id))).data()!;
  assert.equal(await correctFleetRecord(db, admin, "maintenances", id, previous, {
    endKm: 120, updatedAt: new Date().toISOString(), updatedById: admin.id,
    updatedByName: admin.name, editReason: "Conferencia de oficina",
  }), 150);
});

test("administrador corrige historico sem reduzir KM e edicao obsoleta e recusada", async () => {
  const db = dbFor();
  const id = await createFueling(db, actor, fuelData(150));
  const previous = (await getDoc(doc(db, "fuelings", id))).data()!;
  const adminDb = dbFor(admin.id);
  const patch = { odometerKm: 120, updatedAt: new Date().toISOString(), updatedById: admin.id, updatedByName: admin.name, editReason: "Correcao do comprovante" };
  assert.equal(await correctFleetRecord(adminDb, admin, "fuelings", id, { id, ...previous }, patch), 150);
  await assert.rejects(correctFleetRecord(adminDb, admin, "fuelings", id, previous, { ...patch, odometerKm: 130 }));
});

test("troca administrativa de motorista transfere a reserva sem liberar outro veiculo", async () => {
  const db = dbFor(admin.id);
  const route = await startRoute(db, admin, routeData());
  const previous = (await getDoc(doc(db, "routes", route.id))).data()!;
  await correctFleetRecord(db, admin, "routes", route.id, previous, {
    driverId: "d2", driverName: "d2", editReason: "Substituicao", updatedAt: new Date().toISOString(), updatedById: admin.id, updatedByName: admin.name,
  });
  assert.equal((await getDoc(doc(db, "drivers", "d1"))).data()?.activeRouteId, null);
  assert.equal((await getDoc(doc(db, "drivers", "d2"))).data()?.activeRouteId, route.id);
});

test("observacoes de rota encerrada seguem editaveis com auditoria", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await closeRoute(db, actor, route.id, { status: "cancelada", cancelReason: "Sem demanda" });
  await updateRouteNotes(db, actor, route.id, null, { observacoes: "Conferido", updatedObsAt: new Date().toISOString(), updatedObsById: actor.id, updatedObsByName: actor.name });
  await assert.rejects(updateRouteNotes(db, actor, route.id, null, { observacoes: "Obsoleto", updatedObsAt: new Date().toISOString(), updatedObsById: actor.id, updatedObsByName: actor.name }));
});

test("operador nao altera quilometragem de rota encerrada mesmo apresentando auditoria", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 140, destino: null, observacoes: null });
  const before = (await getDoc(doc(db, "routes", route.id))).data()!;
  const event = doc(collection(db, "auditLogs"));
  const after = { ...before, endKm: 160, distanceKm: 60, lastAuditId: event.id };
  const batch = writeBatch(db);
  batch.set(event, { targetCollection: "routes", targetId: route.id, actorId: actor.id, actorName: actor.name, occurredAt: serverTimestamp(), before, after, action: "forged" });
  batch.set(doc(db, "routes", route.id), after);
  await assertFails(batch.commit());
});

test("reservas e cadastros ocupados nao podem ser removidos diretamente", async () => {
  const db = dbFor();
  await startRoute(db, actor, routeData());
  await assertFails(updateDoc(doc(db, "vehicles", "v1"), { activeRouteId: null, status: "disponivel" }));
  await assertFails(updateDoc(doc(db, "drivers", "d1"), { activeRouteId: null }));
  await assertFails(updateDoc(doc(db, "drivers", "d1"), { active: false }));
  await assertFails(deleteDoc(doc(dbFor(admin.id), "vehicles", "v1")));
  await assertFails(deleteDoc(doc(dbFor(admin.id), "drivers", "d1")));
});

test("exclusao administrativa libera os vinculos e preserva o historico de auditoria", async () => {
  const db = dbFor(admin.id);
  const route = await startRoute(db, admin, routeData());
  await deleteFleetRecord(db, admin, "routes", route.id);
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.status, "disponivel");
  assert.equal((await getDoc(doc(db, "drivers", "d1"))).data()?.activeRouteId, null);
  const log = doc(db, "auditLogs", `routes_${route.id}_delete`);
  await assertSucceeds(getDoc(log));
  await assertFails(updateDoc(log, { action: "ocultar" }));
  await assertFails(deleteDoc(log));
});

test("edicao cadastral com KM obsoleto nao sobrescreve abastecimento recente", async () => {
  await createFueling(dbFor(), actor, fuelData(150));
  await assert.rejects(updateVehicleRegistration(dbFor(admin.id), "v1", { currentKm: 100, storeId: "Loja A" }));
});

test("preparacao detecta conflitos e preserva maior KM sem apagar historicos", () => {
  const data = { vehicles: [{ id: "v1", currentKm: 100, storeId: "Loja A" }], drivers: [{ id: "d1", storeId: "Loja A", active: true }],
    routes: [{ id: "r1", vehicleId: "v1", driverId: "d1", storeId: "Loja A", status: "em_andamento", startKm: 120 }],
    maintenances: [], fuelings: [{ vehicleId: "v1", odometerKm: 150 }] };
  const plan = planFleetMigration(data);
  assert.equal(plan.conflicts.length, 0);
  assert.equal(plan.changes.find((row: { collection: string }) => row.collection === "vehicles")?.patch.currentKm, 150);
  const prepared = { ...data, vehicles: data.vehicles.map((row) => ({ ...row, ...plan.changes.find((change: { collection: string }) => change.collection === "vehicles")?.patch })),
    drivers: data.drivers.map((row) => ({ ...row, ...plan.changes.find((change: { collection: string }) => change.collection === "drivers")?.patch })) };
  assert.equal(planFleetMigration(prepared).changes.length, 0);
  assert.ok(planFleetMigration({ ...data, routes: [...data.routes, { ...data.routes[0], id: "r2" }] }).conflicts.length > 0);
  const legacy = planFleetMigration({ ...data, drivers: [{ ...data.drivers[0], active: false, storeId: "Loja B" }] });
  assert.equal(legacy.conflicts.length, 0);
  assert.equal(legacy.warnings.length, 1);
  assert.equal(legacy.changes.find(row => row.collection === "drivers")?.patch.active, false);
  assert.equal(legacy.changes.find(row => row.collection === "drivers")?.patch.activeRouteId, "r1");
  assert.equal(legacy.changes.some(row => Object.hasOwn(row.patch, "storeId")), false);
});

test("utilitario simula sem gravar e prepara cadastros antigos com backup", { timeout: 60_000 }, async (context) => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await env.withSecurityRulesDisabled(async (disabled) => {
    await updateDoc(doc(disabled.firestore(), "vehicles", "v1"), { operationsVersion: deleteField(), activeRouteId: deleteField() });
    await updateDoc(doc(disabled.firestore(), "drivers", "d1"), { operationsVersion: deleteField(), activeRouteId: deleteField() });
  });
  const directory = await mkdtemp(path.join(tmpdir(), "mm-frota-test-"));
  context.after(async () => {
    assert.equal(path.dirname(directory), path.resolve(tmpdir()));
    await rm(directory, { recursive: true, force: true });
  });
  const run = promisify(execFile);
  const script = path.resolve("scripts/prepare-fleet.mjs");
  const options = { cwd: directory, env: { ...process.env, FIRESTORE_EMULATOR_HOST: "127.0.0.1:8085" }, timeout: 25_000, windowsHide: true };
  const simulation = await run(process.execPath, [script, "--project=demo-mm-frota"], options);
  assert.match(simulation.stdout, /dry-run/);
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.operationsVersion, undefined);
  assert.equal((await readdir(directory)).length, 0);
  await run(process.execPath, [script, "--project=demo-mm-frota", "--apply"], options);
  const vehicle = (await getDoc(doc(db, "vehicles", "v1"))).data();
  assert.equal(vehicle?.operationsVersion, 1);
  assert.equal(vehicle?.activeRouteId, route.id);
  assert.equal((await getDoc(doc(db, "drivers", "d1"))).data()?.activeRouteId, route.id);
  assert.equal((await readdir(directory)).filter((name) => name.startsWith("fleet-backup-")).length, 1);
});

const newAccount = (username = "maria.silva") => ({ name: "Maria Silva", email: "maria@example.test", username, storeId: "Loja A", role: "user" as const, mustChangePassword: true });

test("cadastro valida e normaliza nomes de acesso, e-mails e senhas temporarias", () => {
  assert.equal(userInputSchema.parse({ ...newAccount(), email: "  MARIA@example.test  ", username: " MARIA.SILVA " }).email, "maria@example.test");
  assert.equal(userInputSchema.safeParse({ ...newAccount(), username: "maria/admin" }).success, false);
  assert.equal(userInputSchema.safeParse({ ...newAccount(), email: "sem-email" }).success, false);
  const password = generateAccessPassword();
  assert.ok(password.length >= 20);
  assert.notEqual(password, generateAccessPassword());
});

test("criacao de usuario grava perfil, nome de login e auditoria atomicamente", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  const profile = (await getDoc(doc(db, "users", "maria"))).data()!;
  assert.equal(profile.mustChangePassword, true);
  assert.equal((await getDoc(doc(db, "usernames", "maria.silva"))).data()?.userId, "maria");
  const log = (await getDoc(doc(db, "auditLogs", profile.lastAuditId))).data()!;
  assert.equal(log.action, "user.create");
  assert.equal(log.after.password, undefined);
  await assert.rejects(registerUserProfile(dbFor(), actor, "unauthorized", newAccount("intruso")));
  await assertFails(setDoc(doc(dbFor(), "users", "intruso"), { ...newAccount("intruso"), active: true }));
});

test("dois administradores nao reservam o mesmo nome de usuario", async () => {
  const results = await Promise.allSettled([
    registerUserProfile(dbFor(admin.id), admin, "maria1", newAccount()),
    registerUserProfile(dbFor(admin.id), admin, "maria2", newAccount()),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
  const db = dbFor(admin.id);
  const profiles = await Promise.all([getDoc(doc(db, "users", "maria1")), getDoc(doc(db, "users", "maria2"))]);
  assert.equal(profiles.filter((profile) => profile.exists()).length, 1);
});

test("editar usuario renomeia o login sem alterar o e-mail de autenticacao", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  const original = parseManagedUser("maria", (await getDoc(doc(db, "users", "maria"))).data()!);
  await updateUserAccount(db, admin, original, { ...newAccount("maria.nova"), name: "Maria Atualizada" });
  assert.equal((await getDoc(doc(db, "usernames", "maria.silva"))).exists(), false);
  assert.equal((await getDoc(doc(db, "usernames", "maria.nova"))).data()?.userId, "maria");
  const latest = parseManagedUser("maria", (await getDoc(doc(db, "users", "maria"))).data()!);
  await assert.rejects(updateUserAccount(db, admin, latest, { ...newAccount("maria.nova"), email: "outro@example.test" }));
});

test("edicao administrativa obsoleta e recusada e nao sobrescreve outra alteracao", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  const original = parseManagedUser("maria", (await getDoc(doc(db, "users", "maria"))).data()!);
  await changeUserAccess(db, admin, original, "block");
  await assert.rejects(updateUserAccount(db, admin, original, { ...newAccount(), name: "Formulario antigo" }));
  assert.equal((await getDoc(doc(db, "users", "maria"))).data()?.active, false);
});

test("editar cadastro nao reverte troca de senha concluida durante o formulario", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  const original = parseManagedUser("maria", (await getDoc(doc(db, "users", "maria"))).data()!);
  await updateDoc(doc(dbFor("maria"), "users", "maria"), { mustChangePassword: false });
  await assert.rejects(updateUserAccount(db, admin, original, { ...newAccount(), name: "Maria Atualizada" }));
  assert.equal((await getDoc(doc(db, "users", "maria"))).data()?.mustChangePassword, false);
});

test("bloqueio, reativacao e solicitacao de senha ficam registrados no historico", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  for (const action of ["block", "activate", "require-password"] as const) {
    const original = parseManagedUser("maria", (await getDoc(doc(db, "users", "maria"))).data()!);
    await changeUserAccess(db, admin, original, action);
  }
  const profile = (await getDoc(doc(db, "users", "maria"))).data()!;
  assert.equal(profile.active, true);
  assert.equal((await getDoc(doc(db, "auditLogs", profile.lastAuditId))).data()?.action, "user.require-password");
  await assertFails(deleteDoc(doc(db, "auditLogs", profile.lastAuditId)));
});

test("administradores concorrentes nao conseguem bloquear um ao outro ao mesmo tempo", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "admin2", { ...newAccount("admin2"), role: "admin", name: "Administrador Dois" });
  const first = parseManagedUser(admin.id, (await getDoc(doc(db, "users", admin.id))).data()!);
  const second = parseManagedUser("admin2", (await getDoc(doc(db, "users", "admin2"))).data()!);
  const results = await Promise.allSettled([
    changeUserAccess(db, admin, second, "block"),
    changeUserAccess(dbFor("admin2"), { id: "admin2", name: "Administrador Dois" }, first, "block"),
  ]);
  assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
});

test("ultimo acesso usa horario do servidor e nao permite editar outro usuario", async () => {
  await assertSucceeds(updateDoc(doc(dbFor(), "users", actor.id), { lastLoginAt: serverTimestamp() }));
  await assertFails(updateDoc(doc(dbFor(), "users", actor.id), { lastLoginAt: "2030-01-01" }));
  await assertFails(updateDoc(doc(dbFor(), "users", "other"), { lastLoginAt: serverTimestamp() }));
});

test("nomes de login nao podem ser transferidos para outra conta por sobrescrita", async () => {
  const db = dbFor(admin.id);
  await registerUserProfile(db, admin, "maria", newAccount());
  await assertFails(updateDoc(doc(db, "usernames", "maria.silva"), { userId: actor.id, email: "operator@example.test" }));
  const own = parseManagedUser(admin.id, (await getDoc(doc(db, "users", admin.id))).data()!);
  await assert.rejects(changeUserAccess(db, admin, own, "block"));
  await assert.rejects(updateUserAccount(db, admin, own, { ...newAccount(admin.id), email: own.email, role: "user" }));
});

test("veiculo legado com KM nulo inicia rota, abastece e entra em manutencao", async () => {
  const db = dbFor();
  // Simula exatamente o formato legado persistido antes da correção.
  const resetLegacyKm = async () => {
    await env.withSecurityRulesDisabled(async (context) => {
      await updateDoc(doc(context.firestore(), "vehicles", "v1"), { currentKm: null });
    });
  };
  await resetLegacyKm();
  const route = await startRoute(db, actor, { ...routeData(), startKm: 0 });
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 20, destino: null, observacoes: null });
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.currentKm, 20);
  await resetLegacyKm();
  await createFueling(db, actor, fuelData(30));
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.currentKm, 30);
  await resetLegacyKm();
  const maintenance = await startMaintenance(db, actor, maintenanceData());
  await completeMaintenance(db, actor, maintenance, 110);
  assert.equal((await getDoc(doc(db, "vehicles", "v1"))).data()?.currentKm, 110);
});

test("novos veiculos exigem KM numerico e aceitam zero", async () => {
  const db = dbFor(admin.id);
  const base = { plate: "TESTE", model: "Teste", storeId: "Loja A",
    status: "disponivel", operationsVersion: 1, activeRouteId: null, activeMaintenanceId: null,
    responsibleUserIds: [actor.id], active: true };
  await assertFails(setDoc(doc(db, "vehicles", "new"), { ...base, currentKm: null }));
  await assertSucceeds(setDoc(doc(db, "vehicles", "new"), { ...base, currentKm: 0 }));
});

test("historico proprio continua visivel e sem duplicatas apos perda do vinculo", async () => {
  const db = dbFor();
  const route = await startRoute(db, actor, routeData());
  await closeRoute(db, actor, route.id, { status: "finalizada", endKm: 120, destino: null, observacoes: null });
  const fuel = await createFueling(db, actor, fuelData(130));
  const maintenance = await startMaintenance(db, actor, { ...maintenanceData(), odometerKm: 130 });
  await completeMaintenance(db, actor, maintenance, 140);
  const ids = { routes: route.id, fuelings: fuel, maintenances: maintenance };
  for (const target of ["routes", "fuelings", "maintenances"] as const) {
    assert.deepEqual((await getRecordDocsForUserByVehicles(db, target, actor, ["v1"])).map(d => d.id), [ids[target]]);
  }
  const adminDb = dbFor(admin.id);
  await updateDoc(doc(adminDb, "vehicles", "v1"), { responsibleUserIds: ["other"], storeId: "Loja B" });
  await assertFails(getDoc(doc(db, "vehicles", "v1")));
  for (const target of ["routes", "fuelings", "maintenances"] as const) {
    assert.deepEqual((await getRecordDocsForUserByVehicles(db, target, actor, [])).map(d => d.id), [ids[target]]);
    assert.equal((await getDoc(doc(db, target, ids[target]))).data()?.storeId, "Loja A");
    await assertFails(getDoc(doc(dbFor("blocked"), target, ids[target])));
  }
  // Outro registro, de um veículo não vinculado, não entra no histórico do autor.
  await createFueling(dbFor("other"), { id: "other", name: "Outro", role: "user" }, fuelData(150));
  assert.deepEqual((await getRecordDocsForUserByVehicles(db, "fuelings", actor, [])).map(d => d.id), [fuel]);
  await assert.rejects(createFueling(db, actor, fuelData(160)));
});

test("correcao historica apos transferencia preserva a loja original", async () => {
  const db = dbFor();
  const fuel = await createFueling(db, actor, fuelData(130));
  const adminDb = dbFor(admin.id);
  await updateDoc(doc(adminDb, "vehicles", "v1"), { storeId: "Loja B" });
  const previous = (await getDoc(doc(adminDb, "fuelings", fuel))).data()!;
  const patch = { total: 66, liters: 11, editReason: "Correcao de nota fiscal", updatedAt: new Date().toISOString(), updatedById: admin.id, updatedByName: admin.name };
  await correctFleetRecord(adminDb, admin, "fuelings", fuel, previous, patch);
  assert.equal((await getDoc(doc(adminDb, "fuelings", fuel))).data()?.storeId, "Loja A");
  await assert.rejects(correctFleetRecord(adminDb, admin, "fuelings", fuel, { ...previous, ...patch }, { ...patch, storeId: "Loja B" }));
});

test("fechamento mensal versionado preserva o relatório anterior e exige auditoria do administrador", async () => {
  const db = dbFor(admin.id);
  const { buildReportAnalytics } = await import("../lib/reporting");
  const { saveMonthlyClosing, getClosingVersions } = await import("../lib/monthly-closing");
  const vehicle = { id: "v1", plate: "TESTE", model: "Demo", storeId: "Loja A" };
  const analytics = (cost: number) => buildReportAnalytics({ monthKey: "2026-11", vehicles: [vehicle], routes: [], maintenances: [],
    refuels: [{ id: "f1", vehicleId: "v1", vehiclePlate: "TESTE", storeId: "Loja A", date: "2026-11-12T15:00:00.000Z", liters: 10, totalCost: cost }] });
  const first = await saveMonthlyClosing(db, admin, "2026-11", analytics(60), 0, "Fechamento inicial");
  assert.equal(first.revision, 1);
  await assert.rejects(saveMonthlyClosing(dbFor(), actor, "2026-11", analytics(100), 1, "Alteracao indevida"));
  await assert.rejects(saveMonthlyClosing(db, admin, "2026-11", analytics(100), 0, "Formulario antigo"));
  await assert.rejects(saveMonthlyClosing(db, admin, "2026-11", analytics(100), 1, ""));
  const second = await saveMonthlyClosing(db, admin, "2026-11", analytics(80), 1, "Nota enviada posteriormente");
  assert.equal(second.revision, 2);
  const versions = await getClosingVersions(db, "2026-11");
  assert.deepEqual(versions.map((version) => [version.revision, version.analytics.overview.totalCost]), [[2,80],[1,60]]);
  assert.equal(versions[0].actorName, admin.name);
  const previous = doc(db, "monthlySummaries", "2026-11", "versions", first.versionId);
  await assertFails(updateDoc(previous, { reason: "Alterado" }));
  await assertFails(deleteDoc(previous));
  await assertFails(updateDoc(doc(db, "monthlySummaries", "2026-11"), { totalCusto: 999 }));
  await assertFails(deleteDoc(doc(db, "monthlySummaries", "2026-11")));
  await assertFails(getDocs(collection(dbFor(), "monthlySummaries", "2026-11", "versions")));
  const logs = await getDocs(collection(db, "auditLogs"));
  assert.equal(logs.docs.filter(row => row.data().targetCollection === "monthlySummaries").length, 2);
});
