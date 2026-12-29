import { z } from "zod";
import {
  collection,
  doc,
  runTransaction,
  serverTimestamp,
  type DocumentData,
  type Firestore,
  type Transaction,
} from "@/lib/firestore-guard";

export type AccessRole = "admin" | "user";
export type AccessActor = { id: string; name: string };
export type ManagedUser = {
  id: string;
  name: string;
  email: string;
  username: string;
  storeId: string;
  role: AccessRole;
  active: boolean;
  mustChangePassword: boolean;
  createdAt: string | null;
  updatedAt: string | null;
  lastLoginAt: string | null;
  lastAuditId: string | null;
};

export const userInputSchema = z.object({
  name: z
    .string()
    .trim()
    .min(3, "Informe um nome com pelo menos 3 caracteres.")
    .max(100),
  email: z
    .string()
    .trim()
    .toLowerCase()
    .pipe(z.email("Informe um e-mail válido.")),
  username: z
    .string()
    .trim()
    .toLowerCase()
    .min(3, "Use pelo menos 3 caracteres no usuário.")
    .max(40)
    .regex(
      /^[a-z0-9][a-z0-9._-]*$/,
      "Use letras sem acento, números, ponto, hífen ou sublinhado.",
    ),
  storeId: z.string().trim().min(1, "Informe a unidade.").max(100),
  role: z.enum(["admin", "user"]),
  mustChangePassword: z.boolean(),
});
export type UserInput = z.infer<typeof userInputSchema>;

export class UserManagementError extends Error {}
function ensure(condition: unknown, message: string): asserts condition {
  if (!condition) throw new UserManagementError(message);
}

function dateValue(value: unknown): string | null {
  if (
    value &&
    typeof value === "object" &&
    "toDate" in value &&
    typeof value.toDate === "function"
  )
    return value.toDate().toISOString();
  return typeof value === "string" && !Number.isNaN(Date.parse(value))
    ? value
    : null;
}

export function parseManagedUser(id: string, data: DocumentData): ManagedUser {
  return {
    id,
    name: typeof data.name === "string" ? data.name : "Usuário sem nome",
    email: typeof data.email === "string" ? data.email : "",
    username: typeof data.username === "string" ? data.username : "",
    storeId: typeof data.storeId === "string" ? data.storeId : "",
    role: data.role === "admin" ? "admin" : "user",
    active: data.active !== false,
    mustChangePassword: Boolean(data.mustChangePassword),
    createdAt: dateValue(data.createdAt),
    updatedAt: dateValue(data.updatedAt),
    lastLoginAt: dateValue(data.lastLoginAt),
    lastAuditId: data.lastAuditId ?? null,
  };
}

export function generateAccessPassword() {
  const bytes = crypto.getRandomValues(new Uint8Array(18));
  return `Mm!${Array.from(bytes, (value) => value.toString(16).padStart(2, "0")).join("")}`;
}

async function verifyAdmin(db: Firestore, tx: Transaction, actor: AccessActor) {
  const snap = await tx.get(doc(db, "users", actor.id));
  ensure(
    snap.exists() &&
      snap.data().role === "admin" &&
      snap.data().active !== false,
    "Seu acesso administrativo foi alterado. Entre novamente para continuar.",
  );
}

function writeUserAudit(
  db: Firestore,
  tx: Transaction,
  actor: AccessActor,
  id: string,
  action: string,
  before: DocumentData | null,
  data: DocumentData,
) {
  const eventRef = doc(collection(db, "auditLogs"));
  const after = {
    ...data,
    lastAuditId: eventRef.id,
    updatedAt: serverTimestamp(),
    updatedById: actor.id,
    updatedByName: actor.name,
  };
  tx.set(doc(db, "users", id), after);
  tx.set(eventRef, {
    targetCollection: "users",
    targetId: id,
    action,
    before,
    after,
    actorId: actor.id,
    actorName: actor.name,
    occurredAt: serverTimestamp(),
  });
}

export async function registerUserProfile(
  db: Firestore,
  actor: AccessActor,
  id: string,
  raw: UserInput,
) {
  const data = userInputSchema.parse(raw);
  return runTransaction(db, async (tx) => {
    await verifyAdmin(db, tx, actor);
    const userRef = doc(db, "users", id);
    const usernameRef = doc(db, "usernames", data.username);
    const [existingUser, existingName] = await Promise.all([
      tx.get(userRef),
      tx.get(usernameRef),
    ]);
    ensure(!existingUser.exists(), "Este acesso já está cadastrado.");
    ensure(!existingName.exists(), "Este nome de usuário já está em uso.");
    writeUserAudit(db, tx, actor, id, "user.create", null, {
      ...data,
      active: true,
      mustChangePassword: true,
      createdAt: serverTimestamp(),
      createdById: actor.id,
      createdByName: actor.name,
    });
    tx.set(usernameRef, { email: data.email, userId: id });
  });
}

export async function updateUserAccount(
  db: Firestore,
  actor: AccessActor,
  original: ManagedUser,
  raw: UserInput,
) {
  const data = userInputSchema.parse(raw);
  ensure(
    original.id !== actor.id || data.role === original.role,
    "Outro administrador deve alterar o perfil da sua conta.",
  );
  return runTransaction(db, async (tx) => {
    await verifyAdmin(db, tx, actor);
    const userRef = doc(db, "users", original.id);
    const snap = await tx.get(userRef);
    ensure(snap.exists(), "Usuário não encontrado.");
    const previous = snap.data();
    ensure(
      (previous.lastAuditId ?? null) === original.lastAuditId &&
        Boolean(previous.mustChangePassword) === original.mustChangePassword,
      "Outro administrador alterou este acesso. Feche o formulário e abra os dados atualizados.",
    );
    ensure(
      data.email === previous.email,
      "O e-mail de autenticação não pode ser alterado por este formulário.",
    );
    const previousUsername =
      typeof previous.username === "string" ? previous.username : "";
    const usernameRef = doc(db, "usernames", data.username);
    const nameRecord = await tx.get(usernameRef);
    ensure(
      !nameRecord.exists() || nameRecord.data().userId === original.id,
      "Este nome de usuário já está em uso.",
    );
    const oldNameRef =
      previousUsername && previousUsername !== data.username
        ? doc(db, "usernames", previousUsername)
        : null;
    const oldName = oldNameRef ? await tx.get(oldNameRef) : null;
    writeUserAudit(db, tx, actor, original.id, "user.update", previous, {
      ...previous,
      ...data,
      active: previous.active !== false,
    });
    tx.set(usernameRef, { email: previous.email, userId: original.id });
    if (
      oldNameRef &&
      oldName?.exists() &&
      oldName.data().userId === original.id
    )
      tx.delete(oldNameRef);
  });
}

export async function changeUserAccess(
  db: Firestore,
  actor: AccessActor,
  original: ManagedUser,
  action: "block" | "activate" | "require-password",
) {
  ensure(
    original.id !== actor.id,
    "Esta ação deve ser realizada por outro administrador.",
  );
  return runTransaction(db, async (tx) => {
    await verifyAdmin(db, tx, actor);
    const snap = await tx.get(doc(db, "users", original.id));
    ensure(snap.exists(), "Usuário não encontrado.");
    const previous = snap.data();
    ensure(
      (previous.lastAuditId ?? null) === original.lastAuditId,
      "Este acesso foi alterado. Revise os dados atualizados antes de confirmar.",
    );
    writeUserAudit(db, tx, actor, original.id, `user.${action}`, previous, {
      ...previous,
      active:
        action === "block"
          ? false
          : action === "activate"
            ? true
            : previous.active !== false,
      mustChangePassword:
        action === "require-password"
          ? true
          : Boolean(previous.mustChangePassword),
    });
  });
}

export function userManagementMessage(error: unknown) {
  if (error instanceof UserManagementError) return error.message;
  if (error instanceof z.ZodError)
    return error.issues[0]?.message ?? "Confira os dados informados.";
  const code = (error as { code?: string } | null)?.code;
  const messages: Record<string, string> = {
    "auth/email-already-in-use": "Este e-mail já tem uma conta cadastrada.",
    "auth/invalid-email": "Confira o endereço de e-mail informado.",
    "auth/too-many-requests":
      "Muitas solicitações em sequência. Aguarde alguns minutos.",
    "auth/network-request-failed":
      "Não foi possível conectar. Confira sua internet e tente novamente.",
    "permission-denied":
      "Seu acesso não permite esta ação. Confira as permissões com a administração.",
    unavailable:
      "O serviço está indisponível no momento. Tente novamente em instantes.",
  };
  return (
    messages[code ?? ""] ?? "Não foi possível concluir a ação. Tente novamente."
  );
}
