import { test } from "node:test";
import assert from "node:assert/strict";
import { buildArchive, verifyArchive, canonicalTyped } from "./migration-contract.mjs";

const map = entries => ({ t: "map", v: entries });
const sample = [
  { path: "vehicles/fixture-v1", fields: map([["km", { t: "integer", v: "9007199254740993" }], ["active", true], ["empty", null]]) },
  { path: "monthlySummaries/fixture-month/versions/fixture-rev", fields: map([["at", { t: "timestamp", v: [100, 123456789] }], ["vehicle", { t: "reference", v: ["demo-only", "(default)", "vehicles/fixture-v1"] }]]) },
  { path: "unknownCollection/absentParent/subrecords/fixture-x", fields: map([["bytes", { t: "bytes", v: "AAE=" }], ["array", { t: "array", v: [false, { t: "number", v: "-0" }, { t: "number", v: "NaN" }] }]]) },
];

test("retains every record, identifier, subcollection, typed value and unclassified root", () => {
  const { rows, manifest } = buildArchive(sample);
  assert.equal(manifest.total, 3);
  assert.deepEqual(manifest.unclassified_collections, ["unknownCollection"]);
  assert.equal(rows[0].parent_document_path, "monthlySummaries/fixture-month");
  assert.equal(rows[1].parent_document_path, "unknownCollection/absentParent");
  assert.equal(rows[2].typed_fields.v.find(([key]) => key === "km")[1].v, "9007199254740993");
  assert.deepEqual(verifyArchive(sample, rows), manifest);
});

test("manifest independent of document or map-field order", () => {
  const reordered = [...sample].reverse().map(row => ({ ...row, fields: map([...row.fields.v].reverse()) }));
  assert.deepEqual(buildArchive(sample).manifest, buildArchive(reordered).manifest);
});

test("recognizes legacy username index without exposing its contents", () => {
  const { rows, manifest } = buildArchive([{ path: "usernames/fixture-login", fields: map([["userId", "fixture-user"], ["email", "fixture@example.invalid"]]) }]);
  assert.equal(manifest.total, 1);
  assert.deepEqual(manifest.unclassified_collections, []);
  assert.equal(rows[0].document_id, "fixture-login");
});

test("detects missing, modified, duplicate or incorrectly linked records", () => {
  const { rows } = buildArchive(sample);
  assert.throws(() => verifyArchive(sample, rows.slice(1)), /ARCHIVE_COUNT_MISMATCH/);
  const changed = structuredClone(rows);
  changed[2].typed_fields.v[0][1] = false;
  assert.throws(() => verifyArchive(sample, changed), /ARCHIVE_CONTENT_MISMATCH/);
  const badLink = structuredClone(rows);
  badLink[0].parent_document_path = null;
  assert.throws(() => verifyArchive(sample, badLink), /ARCHIVE_METADATA_MISMATCH/);
  assert.throws(() => buildArchive([...sample, sample[0]]), /DUPLICATE_DOCUMENT_PATH/);
});

test("fails closed on unsupported values, malformed paths, duplicate keys and integer overflow", () => {
  assert.throws(() => canonicalTyped({ t: "future", v: 1 }), /UNSUPPORTED_SOURCE_TYPE/);
  assert.throws(() => canonicalTyped(map([["x", true], ["x", false]])), /INVALID_MAP_KEY/);
  assert.throws(() => canonicalTyped({ t: "integer", v: "9223372036854775808" }), /INVALID_INTEGER/);
  assert.throws(() => buildArchive([{ path: "vehicles", fields: map([]) }]), /INVALID_PATH/);
});
