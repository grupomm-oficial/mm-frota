import { test } from "node:test";
import assert from "node:assert/strict";
import { createOperationGate } from "../lib/operation-gate";
import { fleetErrorMessage } from "../lib/fleet-operations";

test("bloqueia cliques repetidos antes de renderizar e libera após a operação", () => {
  const gate = createOperationGate();
  assert.equal(gate.acquire(), true);
  assert.equal(gate.acquire(), false);
  gate.release();
  assert.equal(gate.acquire(), true);
  gate.release();
});

test("falhas de rede orientam consultar histórico antes de reenviar", () => {
  for (const code of ["unavailable", "deadline-exceeded"]) {
    assert.match(fleetErrorMessage({ code }, "Erro"), /consulte o histórico/);
  }
  assert.match(fleetErrorMessage({ code: "permission-denied" }, "Erro"), /permissoes/);
});
