import { Check, KeyRound, LockKeyhole } from "lucide-react";

export function UserAccessBadge({
  active,
  pending,
}: {
  active: boolean;
  pending: boolean;
}) {
  const Icon = !active ? LockKeyhole : pending ? KeyRound : Check;
  return (
    <span
      className={`user-status ${!active ? "user-status-blocked" : pending ? "user-status-pending" : "user-status-active"}`}
    >
      <Icon size={12} aria-hidden="true" />
      {!active ? "Bloqueado" : pending ? "Troca de senha" : "Ativo"}
    </span>
  );
}
