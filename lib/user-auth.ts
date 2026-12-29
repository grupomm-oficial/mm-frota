import {
  createUserWithEmailAndPassword,
  deleteUser,
  inMemoryPersistence,
  setPersistence,
  signOut,
  type Auth,
} from "@/lib/auth-guard";
import { doc, getDocFromServer, type Firestore } from "@/lib/firestore-guard";
import {
  generateAccessPassword,
  registerUserProfile,
  userInputSchema,
  UserManagementError,
  type AccessActor,
  type UserInput,
} from "./user-management";

export async function createManagedAccess(
  db: Firestore,
  secondary: Auth,
  actor: AccessActor,
  raw: UserInput,
) {
  const input = userInputSchema.parse(raw);
  const administrator = await getDocFromServer(doc(db, "users", actor.id));
  if (
    !administrator.exists() ||
    administrator.data().role !== "admin" ||
    administrator.data().active === false
  )
    throw new UserManagementError(
      "Seu acesso administrativo foi alterado. Entre novamente para continuar.",
    );
  const existingName = await getDocFromServer(
    doc(db, "usernames", input.username),
  );
  if (existingName.exists())
    throw new UserManagementError("Este nome de usuário já está em uso.");
  await setPersistence(secondary, inMemoryPersistence);
  const password = generateAccessPassword();
  const credential = await createUserWithEmailAndPassword(
    secondary,
    input.email,
    password,
  );
  try {
    await registerUserProfile(db, actor, credential.user.uid, input);
    return { name: input.name, username: input.username, password };
  } catch (error) {
    // Confirma o estado no servidor: uma resposta perdida não pode apagar uma conta já cadastrada.
    let committed;
    try {
      committed = await getDocFromServer(doc(db, "users", credential.user.uid));
    } catch {
      throw new UserManagementError(
        "Não foi possível confirmar o cadastro no servidor. Revise este acesso na administração antes de tentar novamente.",
      );
    }
    if (committed.exists()) {
      const profile = committed.data();
      if (profile.email === input.email && typeof profile.username === "string")
        return {
          name: typeof profile.name === "string" ? profile.name : input.name,
          username: profile.username,
          password,
        };
      throw new UserManagementError(
        "O cadastro precisa ser conferido pela administração antes de continuar.",
      );
    }
    // Remove somente a conta recém-criada cuja ausência de perfil foi confirmada.
    try {
      await deleteUser(credential.user);
    } catch {
      throw new UserManagementError(
        "O cadastro não foi concluído e a conta de autenticação precisa ser revisada pela administração antes de tentar novamente.",
      );
    }
    throw error;
  } finally {
    // Uma falha ao encerrar a sessão auxiliar não desfaz um cadastro confirmado.
    await signOut(secondary).catch(() => undefined);
  }
}
