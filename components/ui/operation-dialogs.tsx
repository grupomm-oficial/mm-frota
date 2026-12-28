"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { ArrowRight, Check, CheckCircle2, ShieldCheck, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from "@/components/ui/dialog";

export interface OperationDetails {
  label: string;
  value: string;
}

interface ConfirmationRequest {
  title: string;
  description: string;
  confirmLabel: string;
  details?: OperationDetails[];
  tone?: "default" | "danger";
}

interface SuccessReceipt {
  title: string;
  description: string;
  details: OperationDetails[];
  action?: { label: string; onClick: () => void };
}

export function OperationSummary({ details }: { details: OperationDetails[] }) {
  return (
    <dl className="fleet-record-summary">
      {details.map(({ label, value }) => (
        <div key={label}><dt>{label}</dt><dd>{value || "Não informado"}</dd></div>
      ))}
    </dl>
  );
}

export function useOperationDialogs() {
  const [request, setRequest] = useState<ConfirmationRequest | null>(null);
  const [receipt, setReceipt] = useState<SuccessReceipt | null>(null);
  const resolver = useRef<((confirmed: boolean) => void) | null>(null);

  useEffect(() => () => {
    resolver.current?.(false);
    resolver.current = null;
  }, []);

  const confirm = useCallback((next: ConfirmationRequest): Promise<boolean> => {
    if (resolver.current) return Promise.resolve(false);
    return new Promise((resolve) => {
      resolver.current = resolve;
      setRequest(next);
    });
  }, []);

  const respond = useCallback((confirmed: boolean) => {
    const resolve = resolver.current;
    resolver.current = null;
    setRequest(null);
    resolve?.(confirmed);
  }, []);

  const showSuccess = useCallback((next: SuccessReceipt) => setReceipt(next), []);
  const danger = request?.tone === "danger";
  const Icon = danger ? TriangleAlert : ShieldCheck;

  const operationDialogs = (
    <>
      <Dialog open={!!request} onOpenChange={(open) => { if (!open) respond(false); }}>
        <DialogContent className="fleet-operation-dialog" role="alertdialog">
          <DialogHeader>
            <span className={`fleet-dialog-symbol ${danger ? "is-danger" : "is-review"}`}><Icon size={26} /></span>
            <span className="fleet-form-eyebrow">Revise antes de confirmar</span>
            <DialogTitle>{request?.title}</DialogTitle>
            <DialogDescription>{request?.description}</DialogDescription>
          </DialogHeader>
          {request?.details && <OperationSummary details={request.details} />}
          <DialogFooter>
            <Button type="button" variant="outline" onClick={() => respond(false)} autoFocus>Voltar</Button>
            <Button type="button" variant={danger ? "destructive" : "default"} onClick={() => respond(true)}>
              <Check size={16} />{request?.confirmLabel}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
      <Dialog open={!!receipt} onOpenChange={(open) => { if (!open) setReceipt(null); }}>
        <DialogContent className="fleet-operation-dialog">
          <DialogHeader>
            <span className="fleet-dialog-symbol is-success"><CheckCircle2 size={30} /></span>
            <span className="fleet-form-eyebrow">Tudo certo</span>
            <DialogTitle>{receipt?.title}</DialogTitle>
            <DialogDescription>{receipt?.description}</DialogDescription>
          </DialogHeader>
          {receipt && <OperationSummary details={receipt.details} />}
          <DialogFooter>
            <Button type="button" variant={receipt?.action ? "outline" : "default"} onClick={() => setReceipt(null)}>Concluir</Button>
            {receipt?.action && <Button type="button" onClick={() => {
              const action = receipt.action;
              setReceipt(null);
              action?.onClick();
            }}>{receipt.action.label}<ArrowRight size={16} /></Button>}
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </>
  );
  return { confirm, showSuccess, operationDialogs };
}
