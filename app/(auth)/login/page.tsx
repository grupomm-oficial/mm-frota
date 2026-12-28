"use client";

import { useRouter } from "next/navigation";
import { useState } from "react";
import { FleetLoginError, signInFleetUser } from "@/lib/auth-session";

import { auth, db } from "@/lib/firebase";
import { LoginScreen } from "@/components/layout/LoginScreen";

export default function LoginPage() {
  const router = useRouter();

  const [username, setUsername] = useState("");
  const [senha, setSenha] = useState("");
  const [erro, setErro] = useState("");
  const [showSenha, setShowSenha] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  async function handleLogin(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (submitting) return;
    try {
      setErro("");
      setSubmitting(true);
      const session = await signInFleetUser(auth, db, username, senha);
      router.replace(session.mustChangePassword ? "/nova-senha" : "/rotas");
    } catch (error) {
      setErro(error instanceof FleetLoginError ? error.message : "Usuário ou senha incorretos.");
    } finally {
      setSubmitting(false);
    }
  }

  return <LoginScreen username={username} password={senha} error={erro} busy={submitting}
    showPassword={showSenha} onUsername={setUsername} onPassword={setSenha}
    onTogglePassword={() => setShowSenha((value) => !value)} onSubmit={handleLogin} />;
}
