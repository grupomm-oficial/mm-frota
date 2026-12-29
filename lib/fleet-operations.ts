import {
  collection, doc, runTransaction, serverTimestamp,
  type DocumentData, type Firestore, type Transaction,
} from "@/lib/firestore-guard";

export type FleetActor = { id: string; name: string; role?: string };
type FleetCollection = "routes" | "fuelings" | "maintenances";
type RecordData = Record<string, unknown>;

export class FleetOperationError extends Error {}

function requireState(condition: unknown, message: string): asserts condition {
  if (!condition) throw new FleetOperationError(message);
}

function validNumber(value: unknown, minimum = 0): asserts value is number {
  requireState(typeof value === "number" && Number.isFinite(value) && value >= minimum && value <= 1_000_000_000,
    "Informe valores numericos validos e positivos.");
}

function ready(data: DocumentData) {
  requireState(data.operationsVersion === 1,
    "A administracao precisa concluir a preparacao de seguranca da frota antes deste lancamento.");
}

function currentKm(data: DocumentData) {
  return typeof data.currentKm === "number" ? data.currentKm : 0;
}

function audit(
  db: Firestore, tx: Transaction, actor: FleetActor, targetCollection: FleetCollection,
  targetId: string, action: string, before: DocumentData | null, after: DocumentData | null,
) {
  const ref = after
    ? doc(collection(db, "auditLogs"))
    : doc(db, "auditLogs", `${targetCollection}_${targetId}_delete`);
  const next = after ? { ...after, lastAuditId: ref.id } : null;
  tx.set(ref, {
    targetCollection, targetId, action, actorId: actor.id, actorName: actor.name,
    occurredAt: serverTimestamp(), before, after: next,
  });
  if (next) tx.set(doc(db, targetCollection, targetId), next);
  else tx.delete(doc(db, targetCollection, targetId));
  return next;
}

export async function startRoute(db: Firestore, actor: FleetActor, data: RecordData) {
  const ref = doc(collection(db, "routes"));
  return runTransaction(db, async (tx) => {
    const vehicleRef = doc(db, "vehicles", String(data.vehicleId));
    const driverRef = doc(db, "drivers", String(data.driverId));
    const [vehicleSnap, driverSnap] = await Promise.all([tx.get(vehicleRef), tx.get(driverRef)]);
    requireState(vehicleSnap.exists() && driverSnap.exists(), "Veiculo ou motorista nao encontrado.");
    const vehicle = vehicleSnap.data();
    const driver = driverSnap.data();
    ready(vehicle); ready(driver);
    requireState(vehicle.status === "disponivel" && !vehicle.activeRouteId && !vehicle.activeMaintenanceId,
      "Este veiculo acabou de entrar em rota ou manutencao. Atualize a tela.");
    requireState(driver.active === true && !driver.activeRouteId,
      "Este motorista esta inativo ou ja iniciou outra rota. Atualize a tela.");
    requireState(vehicle.storeId && vehicle.storeId === driver.storeId,
      "Veiculo e motorista precisam pertencer a mesma loja.");
    validNumber(data.startKm);
    requireState(data.startKm >= currentKm(vehicle), `O KM inicial nao pode ser menor que ${currentKm(vehicle)} km.`);
    const now = new Date().toISOString();
    const next = audit(db, tx, actor, "routes", ref.id, "route.start", null, {
      ...data, vehiclePlate: vehicle.plate, vehicleModel: vehicle.model, storeId: vehicle.storeId,
      driverName: driver.name, responsibleUserId: actor.id, responsibleUserName: actor.name,
      status: "em_andamento", startAt: now, createdAt: now, createdById: actor.id,
      createdByName: actor.name, endAt: null, endKm: null, distanceKm: null,
    });
    tx.update(vehicleRef, { status: "em_rota", currentKm: data.startKm, activeRouteId: ref.id });
    tx.update(driverRef, { activeRouteId: ref.id });
    return { id: ref.id, ...next };
  });
}

export async function closeRoute(
  db: Firestore, actor: FleetActor, id: string,
  input: { status: "finalizada"; endKm: number; destino: string | null; observacoes: string | null;
           reviewedRoute?: { startKm: number; vehicleId: string; driverId: string; origem: string | null } }
    | { status: "cancelada"; cancelReason: string },
) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "routes", id);
    const snap = await tx.get(ref);
    requireState(snap.exists(), "Rota nao encontrada.");
    const route = snap.data();
    requireState(route.status === "em_andamento", "Esta rota ja foi encerrada. Atualize a tela.");
    if (input.status === "finalizada" && input.reviewedRoute) {
      const reviewed = input.reviewedRoute;
      requireState(route.startKm === reviewed.startKm && route.vehicleId === reviewed.vehicleId &&
        route.driverId === reviewed.driverId && (route.origem ?? null) === reviewed.origem,
        "Os dados da rota mudaram depois da conferência. Atualize a tela e revise novamente.");
    }
    const vehicleRef = doc(db, "vehicles", route.vehicleId);
    const driverRef = doc(db, "drivers", route.driverId);
    const [vehicleSnap, driverSnap] = await Promise.all([tx.get(vehicleRef), tx.get(driverRef)]);
    requireState(vehicleSnap.exists() && driverSnap.exists(), "Veiculo ou motorista nao encontrado.");
    const vehicle = vehicleSnap.data();
    requireState(vehicle.activeRouteId === id && driverSnap.data().activeRouteId === id,
      "Os vinculos desta rota foram alterados. Atualize a tela ou procure a administracao.");
    const now = new Date().toISOString();
    let patch: DocumentData;
    let km = currentKm(vehicle);
    if (input.status === "finalizada") {
      validNumber(input.endKm);
      requireState(input.endKm >= Math.max(route.startKm, km),
        `O KM final nao pode ser menor que ${Math.max(route.startKm, km)} km.`);
      km = input.endKm;
      patch = { status: input.status, endKm: input.endKm, destino: input.destino, observacoes: input.observacoes,
        endAt: now, distanceKm: km - route.startKm,
        finishedAt: now, finishedById: actor.id, finishedByName: actor.name };
    } else {
      requireState(input.cancelReason.trim(), "Informe o motivo do cancelamento.");
      patch = { ...input, canceledAt: now, canceledById: actor.id, canceledByName: actor.name };
    }
    audit(db, tx, actor, "routes", id, `route.${input.status}`, route, { ...route, ...patch });
    tx.update(vehicleRef, { status: "disponivel", currentKm: km, activeRouteId: null });
    tx.update(driverRef, { activeRouteId: null });
    return km;
  });
}

export async function startMaintenance(db: Firestore, actor: FleetActor, data: RecordData) {
  const ref = doc(collection(db, "maintenances"));
  return runTransaction(db, async (tx) => {
    const vehicleRef = doc(db, "vehicles", String(data.vehicleId));
    const snap = await tx.get(vehicleRef);
    requireState(snap.exists(), "Veiculo nao encontrado.");
    const vehicle = snap.data();
    ready(vehicle);
    requireState(vehicle.status === "disponivel" && !vehicle.activeRouteId && !vehicle.activeMaintenanceId,
      "Este veiculo esta em rota ou manutencao. Atualize a tela.");
    validNumber(data.odometerKm, Number.MIN_VALUE); validNumber(data.cost, Number.MIN_VALUE);
    requireState(data.odometerKm >= currentKm(vehicle), `O KM nao pode ser menor que ${currentKm(vehicle)} km.`);
    audit(db, tx, actor, "maintenances", ref.id, "maintenance.start", null, {
      ...data, vehiclePlate: vehicle.plate, vehicleModel: vehicle.model, storeId: vehicle.storeId,
      responsibleUserId: actor.id, responsibleUserName: actor.name,
      status: "em_andamento", endKm: null, endDate: null,
    });
    tx.update(vehicleRef, { status: "manutencao", currentKm: data.odometerKm, activeMaintenanceId: ref.id });
    return ref.id;
  });
}

export async function completeMaintenance(db: Firestore, actor: FleetActor, id: string, endKm: number) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "maintenances", id);
    const snap = await tx.get(ref);
    requireState(snap.exists(), "Manutencao nao encontrada.");
    const maintenance = snap.data();
    const vehicleRef = doc(db, "vehicles", maintenance.vehicleId);
    const vehicleSnap = await tx.get(vehicleRef);
    requireState(vehicleSnap.exists(), "Veiculo nao encontrado.");
    requireState(maintenance.status === "em_andamento" && vehicleSnap.data().activeMaintenanceId === id,
      "Esta manutencao ja foi encerrada ou alterada. Atualize a tela.");
    validNumber(endKm);
    requireState(endKm >= Math.max(maintenance.odometerKm, currentKm(vehicleSnap.data())),
      "O KM final nao pode ser menor que o KM atual do veiculo ou o KM de entrada.");
    const endDate = new Date().toISOString();
    audit(db, tx, actor, "maintenances", id, "maintenance.complete", maintenance,
      { ...maintenance, status: "concluida", endKm, endDate });
    tx.update(vehicleRef, { status: "disponivel", currentKm: endKm, activeMaintenanceId: null });
    return endDate;
  });
}

export async function createFueling(db: Firestore, actor: FleetActor, data: RecordData) {
  const ref = doc(collection(db, "fuelings"));
  return runTransaction(db, async (tx) => {
    const vehicleRef = doc(db, "vehicles", String(data.vehicleId));
    const snap = await tx.get(vehicleRef);
    requireState(snap.exists(), "Veiculo nao encontrado.");
    const vehicle = snap.data();
    ready(vehicle);
    requireState(vehicle.status !== "manutencao", "Este veiculo entrou em manutencao. Atualize a tela.");
    validNumber(data.odometerKm, Number.MIN_VALUE); validNumber(data.total, Number.MIN_VALUE);
    validNumber(data.pricePerL, Number.MIN_VALUE); validNumber(data.liters, Number.MIN_VALUE);
    requireState(data.odometerKm >= currentKm(vehicle), `O KM nao pode ser menor que ${currentKm(vehicle)} km.`);
    audit(db, tx, actor, "fuelings", ref.id, "fueling.create", null, {
      ...data, vehiclePlate: vehicle.plate, vehicleModel: vehicle.model, storeId: vehicle.storeId,
      responsibleUserId: actor.id, responsibleUserName: actor.name,
    });
    tx.update(vehicleRef, { currentKm: data.odometerKm });
    return ref.id;
  });
}

// Correcoes historicas nunca reduzem o hodometro operacional da frota.
export async function correctFleetRecord(
  db: Firestore, actor: FleetActor, target: FleetCollection, id: string,
  expected: RecordData, patch: RecordData,
) {
  requireState(actor.role === "admin", "Somente a administracao pode corrigir registros.");
  requireState(typeof patch.editReason === "string" && patch.editReason.trim(), "Informe o motivo da alteracao.");
  return runTransaction(db, async (tx) => {
    const ref = doc(db, target, id);
    const snap = await tx.get(ref);
    requireState(snap.exists(), "Registro nao encontrado.");
    const previous = snap.data();
    // Campos editaveis e versao da edicao; datas operacionais sao preenchidas na transacao.
    const editableKeys = new Set([
      "status", "driverId", "driverName", "origem", "destino", "startKm", "endKm",
      "distanceKm", "cancelReason", "observacoes", "date", "odometerKm", "liters",
      "pricePerL", "total", "stationName", "cost", "type", "workshopName", "notes",
      "endDate", "updatedAt", "editReason",
    ]);
    for (const [key, value] of Object.entries(expected)) {
      if (!editableKeys.has(key)) continue;
      requireState(JSON.stringify(previous[key] ?? null) === JSON.stringify(value ?? null),
        "Este registro foi alterado por outra pessoa. Atualize a tela antes de editar.");
    }
    const next = { ...previous, ...patch };
    const vehicleRef = doc(db, "vehicles", previous.vehicleId);
    const vehicleSnap = await tx.get(vehicleRef);
    requireState(vehicleSnap.exists(), "Veiculo nao encontrado.");
    let oldDriverRef;
    let newDriverRef;
    if (target === "routes" && previous.status === "em_andamento" && next.driverId !== previous.driverId) {
      oldDriverRef = doc(db, "drivers", previous.driverId);
      newDriverRef = doc(db, "drivers", next.driverId);
      const [oldDriver, newDriver] = await Promise.all([tx.get(oldDriverRef), tx.get(newDriverRef)]);
      requireState(oldDriver.exists() && newDriver.exists(), "Motorista nao encontrado.");
      ready(newDriver.data());
      requireState(oldDriver.data().activeRouteId === id && !newDriver.data().activeRouteId
        && newDriver.data().active !== false && newDriver.data().storeId === vehicleSnap.data().storeId,
      "O motorista selecionado esta indisponivel ou pertence a outra loja.");
    }
    const referenceKm = target === "routes"
      ? (next.status === "finalizada" ? next.endKm : next.startKm)
      : target === "maintenances" ? (next.endKm ?? next.odometerKm) : next.odometerKm;
    validNumber(referenceKm);
    const km = Math.max(currentKm(vehicleSnap.data()), referenceKm);
    audit(db, tx, actor, target, id, `${target}.correct`, previous, next);
    tx.update(vehicleRef, { currentKm: km });
    if (oldDriverRef && newDriverRef) {
      tx.update(oldDriverRef, { activeRouteId: null });
      tx.update(newDriverRef, { activeRouteId: id });
    }
    return km;
  });
}

export async function deleteFleetRecord(db: Firestore, actor: FleetActor, target: FleetCollection, id: string) {
  requireState(actor.role === "admin", "Somente a administracao pode excluir registros.");
  return runTransaction(db, async (tx) => {
    const ref = doc(db, target, id);
    const snap = await tx.get(ref);
    requireState(snap.exists(), "Registro nao encontrado.");
    const previous = snap.data();
    const isOpen = previous.status === "em_andamento" && target !== "fuelings";
    const vehicleRef = doc(db, "vehicles", previous.vehicleId);
    const vehicleSnap = isOpen ? await tx.get(vehicleRef) : null;
    const driverRef = isOpen && target === "routes" ? doc(db, "drivers", previous.driverId) : null;
    const driverSnap = driverRef ? await tx.get(driverRef) : null;
    if (isOpen) {
      const lock = target === "routes" ? "activeRouteId" : "activeMaintenanceId";
      requireState(vehicleSnap?.exists() && vehicleSnap.data()[lock] === id,
        "O vinculo do veiculo mudou. Atualize a tela.");
      if (driverRef) requireState(driverSnap?.exists() && driverSnap.data().activeRouteId === id,
        "O vinculo do motorista mudou. Atualize a tela.");
      tx.update(vehicleRef, { status: "disponivel", [lock]: null });
      if (driverRef) tx.update(driverRef, { activeRouteId: null });
    }
    audit(db, tx, actor, target, id, `${target}.delete`, previous, null);
  });
}

export async function updateVehicleRegistration(db: Firestore, id: string, patch: RecordData) {
  return runTransaction(db, async (tx) => {
    const ref = doc(db, "vehicles", id);
    const snap = await tx.get(ref);
    requireState(snap.exists(), "Veiculo nao encontrado.");
    const previous = snap.data();
    const km = patch.currentKm;
    requireState((km == null && previous.currentKm == null)
      || (typeof km === "number" && Number.isFinite(km) && km >= currentKm(previous)),
    `O KM atual nao pode ser menor que ${currentKm(previous)} km.`);
    requireState(!previous.activeRouteId && !previous.activeMaintenanceId
      || patch.storeId === previous.storeId, "Encerre a operacao antes de transferir o veiculo de loja.");
    tx.update(ref, patch);
  });
}

export async function updateRouteNotes(
  db: Firestore, actor: FleetActor, id: string, expectedNotes: string | null,
  patch: { observacoes: string | null; updatedObsAt: string; updatedObsById: string; updatedObsByName: string },
) {
  return runTransaction(db, async (tx) => {
    const snap = await tx.get(doc(db, "routes", id));
    requireState(snap.exists(), "Rota nao encontrada.");
    const previous = snap.data();
    requireState((previous.observacoes ?? null) === expectedNotes,
      "As observacoes foram alteradas por outra pessoa. Atualize a tela.");
    audit(db, tx, actor, "routes", id, "route.notes", previous, { ...previous, ...patch });
  });
}

export function fleetErrorMessage(error: unknown, fallback: string) {
  if (error instanceof FleetOperationError) return error.message;
  const code = (error as { code?: string } | null)?.code;
  if (code === "aborted") return "Outro operador alterou estes dados. Atualize a tela e tente novamente.";
  if (code === "permission-denied") return "Operacao bloqueada pelas permissoes ou pelos dados atuais. Atualize a tela e confira seu acesso.";
  if (code === "unavailable" || code === "deadline-exceeded" || (typeof navigator !== "undefined" && navigator.onLine === false)) return "Não foi possível confirmar o salvamento. Confira sua internet e consulte o histórico antes de tentar novamente.";
  return fallback;
}
