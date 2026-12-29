// Shared by the login screen and isolated integration tests.
import { signInWithEmailAndPassword, signOut, updatePassword, type Auth } from "@/lib/auth-guard";
import { doc, getDocFromServer, serverTimestamp, updateDoc, type Firestore } from "@/lib/firestore-guard";

import { isReadOnlyPreview } from "./read-only-preview";

export class FleetLoginError extends Error {}

export async function signInFleetUser(auth: Auth, db: Firestore, username: string, password: string) {
  if (!username.trim() || !password.trim()) throw new FleetLoginError("Preencha usuário e senha para entrar.");
  const trimmed = username.trim();
  const candidates = [...new Set([trimmed, trimmed.toLowerCase()])];
  let email = "";
  for (const candidate of candidates) {
    const snap = await getDocFromServer(doc(db, "usernames", candidate));
    if (snap.exists()) {
      const value = snap.data().email;
      if (typeof value === "string") email = value;
      break;
    }
  }
  if (!email) throw new FleetLoginError("Usuário ou senha incorretos.");
  const credential = await signInWithEmailAndPassword(auth, email, password);
  try {
    const ref = doc(db, "users", credential.user.uid);
    const snap = await getDocFromServer(ref);
    if (!snap.exists()) throw new FleetLoginError("Conta configurada incorretamente. Contate o administrador.");
    const user = snap.data();
    if (user.active === false) throw new FleetLoginError("Seu acesso está inativo. Procure a administração.");
    if (!isReadOnlyPreview) await updateDoc(ref, { lastLoginAt: serverTimestamp() }).catch((error) => {
      console.warn("Não foi possível registrar o horário de acesso:", error);
    });
    return { uid: credential.user.uid, role: user.role === "admin" ? "admin" as const : "user" as const,
      mustChangePassword: Boolean(user.mustChangePassword) };
  } catch (error) {
    await signOut(auth).catch(() => undefined);
    throw error;
  }
}

export async function changeFleetPassword(auth: Auth, db: Firestore, userId: string, password: string) {
  if (password.length < 8) throw new FleetLoginError("Use uma senha com pelo menos 8 caracteres.");
  if (!auth.currentUser || auth.currentUser.uid !== userId) {
    throw new FleetLoginError("Sessão expirada. Faça login novamente.");
  }
  await updatePassword(auth.currentUser, password);
  await updateDoc(doc(db, "users", userId), { mustChangePassword: false });
}
