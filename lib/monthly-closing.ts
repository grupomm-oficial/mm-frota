import { collection, doc, getDocsFromServer, orderBy, query, runTransaction, serverTimestamp, type Firestore } from "@/lib/firestore-guard";
import { getMonthBounds, type ReportAnalytics } from "./reporting";

export type ClosingActor = { id: string; name: string; role?: string };
export type ClosingVersion = { id: string; revision: number; reason: string; actorName: string; createdAt: string | null; analytics: ReportAnalytics };
const MAX_SNAPSHOT_BYTES = 700_000;
const monthPattern = /^[0-9]{4}-(0[1-9]|1[0-2])$/;

export function serializeClosingSnapshot(analytics: ReportAnalytics, monthKey: string) {
  if (!monthPattern.test(monthKey) || analytics.monthKey !== monthKey) throw new Error("Competência inválida.");
  const json = JSON.stringify(analytics);
  if (new TextEncoder().encode(json).byteLength > MAX_SNAPSHOT_BYTES) {
    throw new Error("O fechamento excede o tamanho seguro de uma versão. Não foi salvo; solicite uma revisão do armazenamento.");
  }
  return json;
}

export function parseClosingSnapshot(json: string, monthKey: string): ReportAnalytics {
  if (typeof json !== "string" || !monthPattern.test(monthKey)) throw new Error("Versão de fechamento inválida.");
  const value = JSON.parse(json);
  const arrays = ["filteredRoutes", "filteredRefuels", "filteredMaintenances", "vehicleRows", "responsibleRows", "driverRows", "storeRows", "costComposition", "topVehicleCostChart", "topVehicleKmChart", "responsibleCostChart", "driverKmChart"];
  if (!value || value.monthKey !== monthKey || !value.overview || typeof value.overview.totalCost !== "number" ||
      !Number.isFinite(value.overview.totalCost) || !arrays.every((key) => Array.isArray(value[key]))) {
    throw new Error("A versão salva está incompleta; não será substituída por dados atuais.");
  }
  return value as ReportAnalytics;
}

export async function saveMonthlyClosing(db: Firestore, actor: ClosingActor, monthKey: string, analytics: ReportAnalytics, expectedRevision: number, reason: string) {
  if (actor.role !== "admin") throw new Error("Somente administradores podem salvar fechamentos.");
  const cleanReason = reason.trim();
  if (cleanReason.length < 3 || cleanReason.length > 300) throw new Error("Informe um motivo de 3 a 300 caracteres.");
  if (!analytics.filteredRoutes.length && !analytics.filteredRefuels.length && !analytics.filteredMaintenances.length) throw new Error("Não há dados neste mês para fechar.");
  const analyticsJson = serializeClosingSnapshot(analytics, monthKey);
  const { overview } = analytics;
  const bounds = getMonthBounds(monthKey);
  const [year, month] = monthKey.split("-").map(Number);
  const ref = doc(db, "monthlySummaries", monthKey);
  const version = doc(collection(ref, "versions"));
  const audit = doc(collection(db, "auditLogs"));
  return runTransaction(db, async (tx) => {
    const before = await tx.get(ref);
    const old = before.data() ?? null;
    const revision = Number(old?.revision ?? 0) + 1;
    if (revision !== expectedRevision + 1) throw new Error("O fechamento foi atualizado por outro administrador. Recarregue os relatórios antes de tentar novamente.");
    const next = {
      monthKey, year, month, periodStart: bounds.startDate, periodEnd: bounds.endDate,
      totalKmRodado: overview.totalKm, totalLitros: overview.totalLiters,
      totalCombustivel: overview.totalFuelCost, totalManutencao: overview.totalMaintenanceCost, totalCusto: overview.totalCost,
      kmMedioPorVeiculo: overview.vehiclesWithMovement ? overview.totalKm / overview.vehiclesWithMovement : 0,
      costPerKm: overview.costPerKm, kmPorLitro: overview.kmPerLiter,
      avgFuelTicket: overview.avgFuelTicket, avgMaintenanceTicket: overview.avgMaintenanceTicket,
      vehiclesWithMovement: overview.vehiclesWithMovement, activeVehicles: overview.activeVehicles,
      routesCount: overview.totalRoutes, finishedRoutesCount: overview.finishedRoutes, cancelledRoutesCount: overview.cancelledRoutes,
      refuelsCount: overview.refuelsCount, maintenancesCount: overview.maintenancesCount,
      responsiblesCount: overview.responsiblesCount, driversCount: overview.driversCount,
      topVehicle: analytics.vehicleRows.find((item) => item.hasActivity && (item.totalCost > 0 || item.km > 0))?.vehicleLabel ?? null,
      topResponsible: analytics.responsibleRows[0]?.responsibleName ?? null,
      revision, versionId: version.id, versionReason: cleanReason,
      updatedById: actor.id, updatedByName: actor.name, createdAt: serverTimestamp(), lastAuditId: audit.id,
    };
    tx.set(version, { monthKey, revision, reason: cleanReason, actorId: actor.id, actorName: actor.name, createdAt: serverTimestamp(), analyticsJson });
    tx.set(ref, next);
    tx.set(audit, { targetCollection: "monthlySummaries", targetId: monthKey, action: "monthlyClosing.version", actorId: actor.id, actorName: actor.name, occurredAt: serverTimestamp(), before: old, after: next });
    return { ...next, createdAt: new Date().toISOString() };
  });
}

export async function getClosingVersions(db: Firestore, monthKey: string): Promise<ClosingVersion[]> {
  if (!monthPattern.test(monthKey)) throw new Error("Competência inválida.");
  const snap = await getDocsFromServer(query(collection(db, "monthlySummaries", monthKey, "versions"), orderBy("revision", "desc")));
  return snap.docs.map((row) => {
    const data = row.data();
    if (!Number.isInteger(data.revision) || data.revision < 1 || data.monthKey !== monthKey) throw new Error("Metadados da versão inválidos.");
    return { id: row.id, revision: data.revision, reason: data.reason, actorName: data.actorName, createdAt: data.createdAt?.toDate()?.toISOString() ?? null, analytics: parseClosingSnapshot(data.analyticsJson, monthKey) };
  });
}
