import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildReportAnalytics, getRouteReferenceDate, isDateInMonthKey,
  type ReportRouteRecord,
} from "../lib/reporting";

const v = { id: "v1", plate: "ABC1234", model: "Frota", storeId: "Loja B" };
const startAt = "2026-09-29T15:00:00.000Z";
const endAt = "2026-10-02T15:00:00.000Z";
const route: ReportRouteRecord = {
  id: "r1", vehicleId: v.id, vehiclePlate: v.plate, vehicleModel: v.model,
  startKm: 100, endKm: 140, distanceKm: 40, status: "finalizada",
  startAt, endAt, storeId: "Loja A",
};

test("rotas finalizadas e canceladas pertencem ao mes do encerramento", () => {
  assert.equal(getRouteReferenceDate(route), endAt);
  assert.equal(isDateInMonthKey(getRouteReferenceDate(route), "2026-09"), false);
  assert.equal(isDateInMonthKey(getRouteReferenceDate(route), "2026-10"), true);
  const canceled = { ...route, status: "cancelada" as const, canceledAt: endAt, endAt: null };
  assert.equal(getRouteReferenceDate(canceled), endAt);
  assert.equal(isDateInMonthKey(getRouteReferenceDate(canceled), "2026-10"), true);
  assert.equal(getRouteReferenceDate({ ...route, status: "em_andamento", endAt: null }), startAt);
  assert.equal(getRouteReferenceDate({ ...canceled, canceledAt: null }), startAt);
});

test("mudanca de loja preserva os custos e distancia nos registros historicos", () => {
  const analytics = buildReportAnalytics({
    monthKey: "2026-10",
    vehicles: [v],
    routes: [route],
    refuels: [
      { id: "f1", vehicleId: v.id, vehiclePlate: v.plate, storeId: "Loja A",
        date: endAt, liters: 10, totalCost: 60 },
      { id: "f2", vehicleId: v.id, vehiclePlate: v.plate, date: endAt, liters: 5, totalCost: 30 },
    ],
    maintenances: [
      { id: "m1", vehicleId: v.id, vehiclePlate: v.plate, storeId: "Loja A",
        date: endAt, status: "concluida", cost: 80 },
    ],
  });
  const lojaA = analytics.storeRows.find((s) => s.storeId === "Loja A");
  const lojaB = analytics.storeRows.find((s) => s.storeId === "Loja B");
  assert.equal(lojaA?.km, 40);
  assert.equal(lojaA?.fuelCost, 60);
  assert.equal(lojaA?.maintenanceCost, 80);
  assert.equal(lojaA?.totalCost, 140);
  assert.equal(lojaB?.km, 0);
  assert.equal(lojaB?.totalCost, 30); // fallback para registro legado sem loja
  assert.equal(analytics.overview.totalCost, 170);
});

test("snapshot de fechamento não muda quando os registros atuais mudam", async () => {
  const { serializeClosingSnapshot, parseClosingSnapshot } = await import("../lib/monthly-closing");
  const analytics = buildReportAnalytics({ monthKey: "2026-10", vehicles: [v], routes: [route], refuels: [], maintenances: [] });
  const snapshot = serializeClosingSnapshot(analytics, "2026-10");
  const changed = buildReportAnalytics({ monthKey: "2026-10", vehicles: [v], routes: [{ ...route, endKm: 200, distanceKm: 100 }], refuels: [], maintenances: [] });
  assert.equal(changed.overview.totalKm, 100);
  assert.equal(parseClosingSnapshot(snapshot, "2026-10").overview.totalKm, 40);
  assert.throws(() => parseClosingSnapshot(snapshot, "2026-11"));
  assert.throws(() => parseClosingSnapshot('{"monthKey":"2026-10","overview":{"totalCost":0}}', "2026-10"));
  assert.throws(() => serializeClosingSnapshot({ ...analytics, filteredRoutes: Array.from({ length: 3000 }, (_, i) => ({...route, id: String(i), vehicleModel: "A".repeat(500)})) }, "2026-10"), /tamanho/);
});

test("relatório mantém totais corretos com milhares de registros históricos", () => {
  const routes = Array.from({ length: 10_000 }, (_, i) => ({ ...route, id: `r${i}`,
    endAt: i < 2_000 ? endAt : "2026-08-15T12:00:00.000Z" }));
  const start = performance.now();
  const analytics = buildReportAnalytics({ monthKey: "2026-10", vehicles: [v], routes, refuels: [], maintenances: [] });
  assert.equal(analytics.overview.totalKm, 80_000);
  assert.equal(analytics.filteredRoutes.length, 2_000);
  console.log(`Cálculo local de 10.000 rotas: ${Math.round(performance.now() - start)} ms (sem rede).`);
});
