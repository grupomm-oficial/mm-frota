"use client";

import { useId } from "react";
import { isRouteOrigin, ROUTE_ORIGINS } from "@/lib/route-origins";

export function RouteOriginField({
  value, onChange, required = false, disabled = false,
}: {
  value: string;
  onChange: (value: string) => void;
  required?: boolean;
  disabled?: boolean;
}) {
  const id = useId();
  return (
    <div className="fleet-form-field">
      <label htmlFor={id}>Origem {required && <span aria-hidden="true">*</span>}</label>
      <select
        id={id}
        className="app-select"
        value={value}
        onChange={(event) => onChange(event.target.value)}
        required={required}
        disabled={disabled}
        aria-describedby={`${id}-hint`}
      >
        <option value="">Selecione o motivo da saída</option>
        {value && !isRouteOrigin(value) && <option value={value}>{value} (registro anterior)</option>}
        {ROUTE_ORIGINS.map((origin) => <option key={origin} value={origin}>{origin}</option>)}
      </select>
      <p id={`${id}-hint`} className="fleet-field-hint">Escolha a finalidade desta rota.</p>
    </div>
  );
}
