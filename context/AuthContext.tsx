"use client";

import { createContext, useContext, useEffect, useState } from "react";
import { auth, db } from "@/lib/firebase";
import { onAuthStateChanged, signOut } from "firebase/auth";
import { doc, onSnapshot } from "firebase/firestore";

interface UserData {
  id: string;
  name: string;
  role: "admin" | "user";
  storeId: string;
  mustChangePassword: boolean;
  active: boolean;
}

interface AuthContextProps {
  user: UserData | null;
  loading: boolean;
}

const AuthContext = createContext<AuthContextProps>({
  user: null,
  loading: true,
});

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [user, setUser] = useState<UserData | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let mounted = true;

    let stopUserListener: (() => void) | undefined;
    const unsub = onAuthStateChanged(auth, (firebaseUser) => {
      stopUserListener?.();
      stopUserListener = undefined;
      setUser(null);
      if (!firebaseUser) {
        setLoading(false);
        return;
      }
      setLoading(true);
      stopUserListener = onSnapshot(doc(db, "users", firebaseUser.uid), (snap) => {
        if (!mounted || auth.currentUser?.uid !== firebaseUser.uid) return;
        const data = snap.data();
        if (!data || data.active === false) {
          setUser(null);
          setLoading(false);
          void signOut(auth);
          return;
        }
        setUser({
          id: firebaseUser.uid,
          name: typeof data.name === "string" ? data.name : "Usuario MM",
          role: data.role === "admin" ? "admin" : "user",
          storeId: typeof data.storeId === "string" ? data.storeId : "",
          mustChangePassword: Boolean(data.mustChangePassword),
          active: true,
        });
        setLoading(false);
      }, (error) => {
        console.error("Erro ao recuperar sessao do usuario:", error);
        if (mounted && auth.currentUser?.uid === firebaseUser.uid) {
          setUser(null);
          setLoading(false);
        }
      });
    });

    return () => {
      mounted = false;
      stopUserListener?.();
      unsub();
    };
  }, []);

  return (
    <AuthContext.Provider value={{ user, loading }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth() {
  return useContext(AuthContext);
}
