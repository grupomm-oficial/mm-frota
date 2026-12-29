import { createHash } from "node:crypto";

// Pure conversion of already-decoded, typed source documents. No network,
// credentials, database writes or access to local backup files.
const knownRoots = new Set(["users", "usernames", "vehicles", "drivers", "routes", "fuelings", "maintenances", "monthlySummaries", "auditLogs", "stores"]);
const compare = (a, b) => a < b ? -1 : a > b ? 1 : 0;
const sha256 = value => createHash("sha256").update(JSON.stringify(value)).digest("hex");

function fail(code) { throw new Error(code); }

function documentPath(path) {
  if (typeof path !== "string") fail("INVALID_PATH");
  const parts = path.split("/");
  if (parts.length < 2 || parts.length % 2 !== 0 || parts.some(p => !p || p === "." || p === ".." || p.includes("\0"))) fail("INVALID_PATH");
  return parts;
}

// The tags preserve the source type, including integers beyond JS double
// precision, explicit null, subcollections, references and special doubles.
export function canonicalTyped(value) {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (!value || typeof value !== "object" || Array.isArray(value) || Object.keys(value).sort().join(",") !== "t,v") fail("INVALID_TYPED_VALUE");
  const { t, v } = value;
  switch (t) {
    case "map": {
      if (!Array.isArray(v)) fail("INVALID_MAP");
      const keys = new Set();
      const entries = v.map(pair => {
        if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || keys.has(pair[0])) fail("INVALID_MAP_KEY");
        keys.add(pair[0]);
        return [pair[0], canonicalTyped(pair[1])];
      });
      return { t, v: entries.sort(([a], [b]) => compare(a, b)) };
    }
    case "array":
    case "vector":
      if (!Array.isArray(v)) fail("INVALID_ARRAY");
      return { t, v: v.map(canonicalTyped) };
    case "integer":
      if (typeof v !== "string" || !/^-?\d+$/.test(v) || BigInt(v) < -9223372036854775808n || BigInt(v) > 9223372036854775807n) fail("INVALID_INTEGER");
      return { t, v };
    case "number":
      if (typeof v !== "string" || !(v === "NaN" || v === "Infinity" || v === "-Infinity" || (v.trim() !== "" && Number.isFinite(Number(v))))) fail("INVALID_NUMBER");
      return { t, v };
    case "timestamp":
      if (!Array.isArray(v) || v.length !== 2 || !Number.isSafeInteger(v[0]) || !Number.isInteger(v[1]) || v[1] < 0 || v[1] >= 1000000000) fail("INVALID_TIMESTAMP");
      return { t, v };
    case "geo":
      if (!Array.isArray(v) || v.length !== 2 || !v.every(Number.isFinite) || Math.abs(v[0]) > 90 || Math.abs(v[1]) > 180) fail("INVALID_GEO");
      return { t, v };
    case "bytes":
      if (typeof v !== "string" || Buffer.from(v, "base64").toString("base64") !== v) fail("INVALID_BYTES");
      return { t, v };
    case "reference":
      if (!Array.isArray(v) || v.length !== 3 || !v.every(x => typeof x === "string" && x.length > 0)) fail("INVALID_REFERENCE");
      documentPath(v[2]);
      return { t, v };
    default: fail("UNSUPPORTED_SOURCE_TYPE");
  }
}

export function buildArchive(documents) {
  if (!Array.isArray(documents)) fail("INVALID_DOCUMENT_LIST");
  const seen = new Set();
  const rows = documents.map(doc => {
    const path = doc?.path;
    const parts = documentPath(path);
    if (seen.has(path)) fail("DUPLICATE_DOCUMENT_PATH");
    seen.add(path);
    const fields = canonicalTyped(doc.fields);
    if (fields?.t !== "map") fail("EXPECTED_DOCUMENT_MAP");
    return {
      source_path: path,
      root_collection: parts[0],
      document_id: parts.at(-1),
      parent_document_path: parts.length === 2 ? null : parts.slice(0, -2).join("/"),
      typed_fields: fields,
      sha256: sha256([path, fields]),
    };
  }).sort((a, b) => compare(a.source_path, b.source_path));
  const counts = new Map();
  for (const row of rows) counts.set(row.root_collection, (counts.get(row.root_collection) ?? 0) + 1);
  return {
    rows,
    manifest: {
      total: rows.length,
      source_sha256: sha256(rows.map(row => [row.source_path, row.sha256])),
      collection_counts: Object.fromEntries([...counts].sort(([a], [b]) => compare(a, b))),
      unclassified_collections: [...counts.keys()].filter(k => !knownRoots.has(k)).sort(compare),
    },
  };
}

export function verifyArchive(documents, importedRows) {
  const expected = buildArchive(documents);
  if (!Array.isArray(importedRows) || importedRows.length !== expected.rows.length) fail("ARCHIVE_COUNT_MISMATCH");
  const actual = buildArchive(importedRows.map(row => ({ path: row.source_path, fields: row.typed_fields })));
  if (actual.manifest.source_sha256 !== expected.manifest.source_sha256) fail("ARCHIVE_CONTENT_MISMATCH");
  const originals = new Map(expected.rows.map(row => [row.source_path, row]));
  for (const row of importedRows) {
    const expectedRow = originals.get(row.source_path);
    if (!expectedRow || ["root_collection", "document_id", "parent_document_path", "sha256"].some(key => row[key] !== expectedRow[key])) fail("ARCHIVE_METADATA_MISMATCH");
  }
  return expected.manifest;
}
