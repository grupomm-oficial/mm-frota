import { initializeApp, deleteApp } from "firebase-admin/app";
import { getAuth } from "firebase-admin/auth";
import { getFirestore } from "firebase-admin/firestore";

export const DEMO_PROJECT = "demo-mm-frota";
export const DEMO_PASSWORD = "FrotaDemo2026!";
export const DEMO_USERS = [
  { uid: "homolog-admin", username: "admin.demo", name: "Administrador Demo", role: "admin", storeId: "Loja Demo A", active: true, mustChangePassword: false },
  { uid: "homolog-operador", username: "responsavel.demo", name: "Responsavel Demo", role: "user", storeId: "Loja Demo A", active: true, mustChangePassword: false },
  { uid: "homolog-primeiro", username: "primeiro.demo", name: "Primeiro Acesso Demo", role: "user", storeId: "Loja Demo A", active: true, mustChangePassword: true },
  { uid: "homolog-bloqueado", username: "bloqueado.demo", name: "Bloqueado Demo", role: "user", storeId: "Loja Demo A", active: false, mustChangePassword: false },
  { uid: "homolog-outro", username: "outra.loja.demo", name: "Outra Loja Demo", role: "user", storeId: "Loja Demo B", active: true, mustChangePassword: false },
];

export function assertDemoEnvironment() {
  if (!/^(127\.0\.0\.1|localhost):8085$/.test(process.env.FIRESTORE_EMULATOR_HOST || "") ||
      !/^(127\.0\.0\.1|localhost):9099$/.test(process.env.FIREBASE_AUTH_EMULATOR_HOST || "")) {
    throw new Error("Homologação exige os emuladores locais nas portas 8085 e 9099. Operação cancelada para proteger a produção.");
  }
  if (process.env.GCLOUD_PROJECT && process.env.GCLOUD_PROJECT !== DEMO_PROJECT) {
    throw new Error("Projeto divergente. Use exclusivamente demo-mm-frota.");
  }
}

export async function seedDemoFleet() {
  assertDemoEnvironment();
  const app = initializeApp({ projectId: DEMO_PROJECT }, "demo-fixtures-" + crypto.randomUUID());
  const adminAuth = getAuth(app);
  const db = getFirestore(app);
  try {
    for (const user of DEMO_USERS) {
      const email = user.username + "@example.test";
      const details = { email, password: DEMO_PASSWORD, displayName: user.name, disabled: false };
      try {
        await adminAuth.getUser(user.uid);
        await adminAuth.updateUser(user.uid, details);
      } catch (error) {
        if (error.code !== "auth/user-not-found") throw error;
        await adminAuth.createUser({ uid: user.uid, ...details });
      }
      const { uid, ...profile } = user;
      await db.doc("users/" + uid).set({ ...profile, email, createdAt: new Date() });
      await db.doc("usernames/" + user.username).set({ email, userId: uid });
    }
    await db.doc("vehicles/homolog-v1").set({
      plate: "DEMO001", model: "Veiculo de teste A", storeId: "Loja Demo A", active: true,
      responsibleUserId: "homolog-operador", responsibleUserIds: ["homolog-operador"],
      responsibleUserName: "Responsavel Demo", status: "disponivel", currentKm: 100,
      operationsVersion: 1, activeRouteId: null, activeMaintenanceId: null,
    });
    await db.doc("vehicles/homolog-v2").set({
      plate: "DEMO002", model: "Veiculo de teste B", storeId: "Loja Demo B", active: true,
      responsibleUserId: "homolog-outro", responsibleUserIds: ["homolog-outro"],
      responsibleUserName: "Outra Loja Demo", status: "disponivel", currentKm: 150,
      operationsVersion: 1, activeRouteId: null, activeMaintenanceId: null,
    });
    for (const [id, name, active, storeId, responsibleUserId] of [
      ["homolog-d1", "Motorista Ativo Demo", true, "Loja Demo A", "homolog-operador"],
      ["homolog-d2", "Motorista Inativo Demo", false, "Loja Demo A", "homolog-operador"],
      ["homolog-d3", "Motorista Outra Loja Demo", true, "Loja Demo B", "homolog-outro"],
    ]) {
      await db.doc("drivers/" + id).set({ name, active, storeId, responsibleUserId,
        operationsVersion: 1, activeRouteId: null });
    }
  } finally {
    await db.terminate();
    await deleteApp(app);
  }
}
