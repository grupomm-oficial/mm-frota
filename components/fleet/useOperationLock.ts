"use client";

import { useState } from "react";
import { createOperationGate } from "@/lib/operation-gate";

export function useOperationLock() {
  const [gate] = useState(createOperationGate);
  const [saving, setSaving] = useState(false);
  function beginSaving() {
    if (!gate.acquire()) return false;
    setSaving(true);
    return true;
  }
  function endSaving() {
    gate.release();
    setSaving(false);
  }
  return { saving, beginSaving, endSaving };
}
