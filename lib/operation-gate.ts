/** Bloqueia chamadas repetidas imediatamente, antes de uma nova renderização. */
export function createOperationGate() {
  let busy = false;
  return {
    acquire() {
      if (busy) return false;
      busy = true;
      return true;
    },
    release() { busy = false; },
  };
}
