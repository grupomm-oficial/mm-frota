"use client";

import { ManagementContent } from "@/components/fleet/ManagementContent";
import { useAuth } from "@/context/AuthContext";

export default function GerenciamentoPage() {
  const { user } = useAuth();
  return <ManagementContent isAdmin={user?.role === "admin"} />;
}
