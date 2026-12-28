import { initializeApp, applicationDefault } from "firebase-admin/app";
import { getFirestore } from "firebase-admin/firestore";
import { writeFile } from "node:fs/promises";
import { planFleetMigration } from "./fleet-migration-plan.mjs";

const args = process.argv.slice(2);
const projectId = args.find((arg) => arg.startsWith("--project="))?.slice(10);
if (!projectId) throw new Error("Informe explicitamente --project=ID_DO_PROJETO. O padrao e somente simulacao.");
initializeApp({ projectId, ...(process.env.FIRESTORE_EMULATOR_HOST ? {} : { credential: applicationDefault() }) });
const db = getFirestore();
const names = ["vehicles", "drivers", "routes", "maintenances", "fuelings"];
const snapshots = await Promise.all(names.map((name) => db.collection(name).get()));
const data = Object.fromEntries(names.map((name, index) => [name,
  snapshots[index].docs.map((snap) => ({ ...snap.data(), id: snap.id }))]));
const plan = planFleetMigration(data);
console.log(JSON.stringify({ projectId, mode: args.includes("--apply") ? "apply" : "dry-run", ...plan }, null, 2));
if (plan.conflicts.length) throw new Error("Preparacao interrompida: resolva os conflitos antes de aplicar.");
if (args.includes("--apply") && plan.changes.length) {
  // Exige uma unica transacao: evita preparar metade da frota em caso de conflito.
  if (plan.changes.length > 450) throw new Error("Mais de 450 cadastros: planeje uma migracao em janela de manutencao com processamento por lotes.");
  const backup = `fleet-backup-${projectId}-${Date.now()}.json`;
  await writeFile(backup, JSON.stringify(data, null, 2), { flag: "wx" });
  console.log(`Copia dos dados originais salva em ${backup}.`);
  await db.runTransaction(async (tx) => {
    const current = await Promise.all(names.map((name) => tx.get(db.collection(name))));
    for (let index = 0; index < snapshots.length; index++) {
      const original = snapshots[index];
      const latest = current[index];
      if (original.size !== latest.size || original.docs.some((row, position) =>
        row.id !== latest.docs[position].id || !row.updateTime.isEqual(latest.docs[position].updateTime)))
        throw new Error("A frota mudou depois da simulacao. Execute a preparacao novamente.");
    }
    for (const change of plan.changes) tx.update(db.collection(change.collection).doc(change.id), change.patch);
  });
  console.log("Preparacao concluida. Nenhum historico foi excluido.");
}
await db.terminate();
