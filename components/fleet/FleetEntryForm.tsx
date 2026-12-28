"use client";

import { useId, type FormEvent, type HTMLInputTypeAttribute } from "react";
import { ArrowRight } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DialogFooter } from "@/components/ui/dialog";
import { OperationSummary, type OperationDetails } from "@/components/ui/operation-dialogs";
import { StatusBanner } from "@/components/layout/StatusBanner";

interface EntryField {
  name: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  type?: HTMLInputTypeAttribute | "textarea" | "select";
  inputMode?: "text" | "decimal" | "numeric";
  required?: boolean;
  placeholder?: string;
  hint?: string;
  minLength?: number;
  options?: { value: string; label: string }[];
}

export function FleetEntryForm({ sections, summary, note, error, saving, submitLabel, onSubmit, onCancel, padded = true, submitVariant = "default", cancelLabel = "Cancelar" }: {
  sections: { title: string; fields: EntryField[] }[];
  summary: OperationDetails[];
  note?: string;
  error: string;
  saving: boolean;
  submitLabel: string;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  padded?: boolean;
  submitVariant?: "default" | "destructive";
  cancelLabel?: string;
}) {
  const id = useId();
  return (
    <form onSubmit={onSubmit} className="flex min-h-0 flex-1 flex-col" aria-busy={saving}>
      <fieldset disabled={saving} className="contents">
        <div className={`fleet-entry-body flex-1 space-y-6 overflow-y-auto ${padded ? "px-6 py-5" : ""}`}>
          <p className="fleet-field-hint">Os campos com * são obrigatórios.</p>
          {sections.map((section, index) => (
            <section className="fleet-form-section" key={section.title} aria-labelledby={`${id}-section-${index}`}>
              <h3 id={`${id}-section-${index}`}><span>{String(index + 1).padStart(2, "0")}</span>{section.title}</h3>
              <div className="grid gap-4 sm:grid-cols-2">
                {section.fields.map((field) => {
                  const fieldId = `${id}-${field.name}`;
                  const props = {
                    id: fieldId, value: field.value, required: field.required,
                    onChange: (event: { target: { value: string } }) => field.onChange(event.target.value),
                    "aria-describedby": field.hint ? `${fieldId}-hint` : undefined,
                  };
                  return (
                    <div className={`fleet-form-field ${field.type === "textarea" ? "sm:col-span-2" : ""}`} key={field.name}>
                      <label htmlFor={fieldId}>{field.label}{field.required ? <span aria-hidden="true">*</span> : <small>Opcional</small>}</label>
                      {field.type === "select" ? <select {...props} className="app-select">
                        <option value="">{field.placeholder || "Selecione uma opção"}</option>
                        {field.options?.map((option) => <option key={option.value} value={option.value}>{option.label}</option>)}
                      </select> : field.type === "textarea" ? <textarea {...props} className="app-textarea min-h-24" placeholder={field.placeholder} minLength={field.minLength} /> :
                        <Input {...props} type={field.type || "text"} inputMode={field.inputMode} placeholder={field.placeholder} minLength={field.minLength} />}
                      {field.hint && <p id={`${fieldId}-hint`} className="fleet-field-hint">{field.hint}</p>}
                    </div>
                  );
                })}
              </div>
            </section>
          ))}
          <OperationSummary details={summary} />
          {note && <p className="fleet-form-note text-sm">{note}</p>}
          {error && <StatusBanner tone="error">{error}</StatusBanner>}
        </div>
        <DialogFooter className={`shrink-0 border-t border-border ${padded ? "px-6 py-4" : "mt-4 pt-4"}`}>
          <Button type="button" variant="outline" onClick={onCancel}>{cancelLabel}</Button>
          <Button type="submit" variant={submitVariant} disabled={saving}>{saving ? "Salvando..." : submitLabel}{!saving && <ArrowRight size={16} />}</Button>
        </DialogFooter>
      </fieldset>
    </form>
  );
}
