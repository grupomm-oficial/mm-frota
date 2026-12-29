"use client";

import { useEffect, useRef } from "react";
import { ArrowLeft, ArrowRight, CheckCircle2, Gauge, MapPin, TriangleAlert } from "lucide-react";
import { Button } from "@/components/ui/button";
import { DialogDescription, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { StatusBanner } from "@/components/layout/StatusBanner";
import type { RouteDistanceReview } from "@/lib/route-closing-review";

export function formatRouteKm(value: number) {
  return value.toLocaleString("pt-BR", { maximumFractionDigits: 2 }) + " km";
}

export function RouteClosingReview({ review, vehicle, driver, origin, saving, error, onBack, onConfirm }: {
  review: RouteDistanceReview; vehicle: string; driver: string; origin?: string | null;
  saving: boolean; error?: string; onBack: () => void; onConfirm: () => void;
}) {
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => { heading.current?.focus(); }, []);
  const comparison = review.aboveAveragePercent;
  const scale = Math.max(review.distanceKm, review.averageKm ?? 0, 1);

  return (
    <div className="fleet-closing-review">
      <DialogHeader>
        <p className="fleet-review-step"><span>2 de 2</span> Conferência dos dados</p>
        <DialogTitle ref={heading} tabIndex={-1}>Tem certeza que deseja finalizar?</DialogTitle>
        <DialogDescription>Confira o hodômetro, o destino e a distância. A rota só será encerrada depois da confirmação.</DialogDescription>
      </DialogHeader>

      <div className="fleet-review-distance" data-warning={Boolean(review.warning)}>
        <div><p><Gauge size={17} /> Distância calculada</p><strong>{formatRouteKm(review.distanceKm)}</strong><span>KM final − KM inicial</span></div>
        <div className="fleet-review-odo" aria-label="Quilometragem inicial e final">
          <div><small>KM inicial</small><b>{formatRouteKm(review.startKm)}</b></div>
          <ArrowRight aria-hidden="true" size={19} />
          <div><small>KM final</small><b>{formatRouteKm(review.endKm)}</b></div>
        </div>
      </div>

      {review.averageKm !== null ? (
        <div className="fleet-review-comparison">
          <div className="fleet-review-comparison-heading"><strong>Média histórica: {formatRouteKm(review.averageKm)}</strong>{comparison !== null && comparison > 0 && <span>{Math.round(comparison)}% acima da média</span>}</div>
          <p>{review.reference} · {review.sampleCount} rotas concluídas</p>
          <div className="fleet-review-bar" aria-label="Comparação visual com a média histórica"><span>Média</span><div><i style={{ width: `${review.averageKm / scale * 100}%` }} /></div></div>
          <div className="fleet-review-bar is-current"><span>Esta rota</span><div><i style={{ width: `${review.distanceKm / scale * 100}%` }} /></div></div>
        </div>
      ) : <p className="fleet-review-no-history">Ainda não há pelo menos 3 rotas comparáveis para calcular uma média confiável.</p>}

      <div className="fleet-review-trip">
        <MapPin aria-hidden="true" size={21} />
        <div><small>Destino final</small><strong>{review.destination || "Não informado"}</strong><p>Origem: {origin || "Não informada"}</p></div>
      </div>
      <dl className="fleet-review-meta"><div><dt>Veículo</dt><dd>{vehicle}</dd></div><div><dt>Motorista</dt><dd>{driver}</dd></div>{review.notes && <div><dt>Observações</dt><dd>{review.notes}</dd></div>}</dl>

      {review.warning && <div className="fleet-review-warning" role="alert"><TriangleAlert aria-hidden="true" size={22} /><div><strong>Atenção à quilometragem</strong><p>{review.warning}</p></div></div>}
      {error && <StatusBanner tone="error">{error}</StatusBanner>}
      <DialogFooter className="fleet-review-actions">
        <Button type="button" variant="outline" disabled={saving} onClick={onBack}><ArrowLeft size={16} /> Corrigir dados</Button>
        <Button type="button" disabled={saving} onClick={onConfirm}><CheckCircle2 size={17} />{saving ? "Finalizando..." : "Sim, finalizar rota"}</Button>
      </DialogFooter>
    </div>
  );
}
