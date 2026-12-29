import { test } from "node:test";
import assert from "node:assert/strict";
import { buildRouteDistanceReview, parseClosingOdometer, type RouteDistanceRecord } from "../lib/route-closing-review";

const active: RouteDistanceRecord = { id: "active", vehicleId: "vehicle", origem: "Entrega", destino: "São Luís", status: "em_andamento", startKm: 45230 };
function past(id: string, distance: number, overrides: Partial<RouteDistanceRecord> = {}): RouteDistanceRecord {
  return { ...active, id, status: "finalizada", startKm: 100, endKm: 100 + distance, ...overrides };
}

test("hodometro aceita decimais brasileiros e recusa valores ambiguos ou invalidos", () => {
  for (const [input, expected] of [["45230", 45230], ["45230,5", 45230.5], ["45230.25", 45230.25]] as const) assert.equal(parseClosingOdometer(input), expected);
  for (const input of ["", "45.230", "1e5", "Infinity", "-20", "1,234", "1000000001"]) assert.equal(parseClosingOdometer(input), null);
});

test("conferencia usa o mesmo veiculo e trajeto e avisa distancia acima da media", () => {
  const history = [past("1", 30), past("2", 35), past("3", 25), past("other", 900, { vehicleId: "another", destino: "Outro lugar" }), past("bad", 5000, { status: "cancelada" })];
  const review = buildRouteDistanceReview(active, history, 45320, "Sao Luis", null);
  assert.equal(review.distanceKm, 90);
  assert.equal(review.averageKm, 30);
  assert.equal(review.sampleCount, 3);
  assert.equal(review.aboveAveragePercent, 200);
  assert.equal(review.reference, "Mesmo veículo e trajeto");
  assert.ok(review.warning);
  assert.equal(buildRouteDistanceReview(active, history, 45262, "São Luís", null).warning, null);
});

test("sem historico suficiente ainda exige revisar e destaca zero ou distancia extrema", () => {
  const minimal = [past("1", 30), past("1", 30), past("bad", -10)];
  assert.equal(buildRouteDistanceReview(active, minimal, 45260, null, null).averageKm, null);
  assert.ok(buildRouteDistanceReview(active, minimal, 45230, null, null).warning);
  assert.ok(buildRouteDistanceReview(active, minimal, 45730, null, null).warning);
  assert.throws(() => buildRouteDistanceReview(active, minimal, 45229, null, null));
});

test("calcula media com ate 20 registros recentes e prioriza trajeto comparavel", () => {
  const history = Array.from({ length: 21 }, (_, i) => past(String(i), i === 0 ? 1000 : 30, { vehicleId: "other", finishedAt: new Date(Date.UTC(2026, 11, i + 1)).toISOString() }));
  const review = buildRouteDistanceReview(active, history, 45260, "São Luís", "Retorno");
  assert.equal(review.sampleCount, 20);
  assert.equal(review.averageKm, 30);
  assert.equal(review.reference, "Mesmo trajeto");
  assert.equal(review.notes, "Retorno");
});
