"use client";

import { useId, type FormEvent } from "react";
import { ArrowRight, Gauge, Route } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { DialogFooter } from "@/components/ui/dialog";
import { RouteOriginField } from "@/components/ui/route-origin-field";
import { StatusBanner } from "@/components/layout/StatusBanner";

interface RouteVehicle {
  id: string; plate: string; model: string; storeId: string; currentKm?: number;
}
interface RouteDriver { id: string; name: string; storeId: string }

export function RouteStartForm({
  vehicles, drivers, vehicleId, driverId, origin, destination, startKm,
  onVehicleChange, onDriverChange, onOriginChange, onDestinationChange,
  onStartKmChange, onSubmit, onCancel, saving = false, error = "",
}: {
  vehicles: RouteVehicle[];
  drivers: RouteDriver[];
  vehicleId: string; driverId: string; origin: string; destination: string; startKm: string;
  onVehicleChange: (value: string) => void;
  onDriverChange: (value: string) => void;
  onOriginChange: (value: string) => void;
  onDestinationChange: (value: string) => void;
  onStartKmChange: (value: string) => void;
  onSubmit: (event: FormEvent<HTMLFormElement>) => void;
  onCancel: () => void;
  saving?: boolean;
  error?: string;
}) {
  const id = useId();
  const vehicle = vehicles.find((item) => item.id === vehicleId);
  return (
    <form onSubmit={onSubmit} className="fleet-route-form flex min-h-0 flex-1 flex-col" aria-busy={saving}>
      <fieldset disabled={saving} className="contents">
        <div className="fleet-entry-body flex-1 space-y-6 overflow-y-auto px-6 py-5">
        <p className="fleet-field-hint">Os campos com * são obrigatórios.</p>
        <section className="fleet-form-section" aria-labelledby={`${id}-team`}>
          <h3 id={`${id}-team`}><span>01</span>Equipe e veículo</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <div className="fleet-form-field">
              <label htmlFor={`${id}-vehicle`}>Veículo <span aria-hidden="true">*</span></label>
              <select id={`${id}-vehicle`} className="app-select" required value={vehicleId} onChange={(e) => onVehicleChange(e.target.value)}>
                <option value="">Selecione um veículo disponível</option>
                {vehicles.map((item) => <option key={item.id} value={item.id}>{item.plate} · {item.model} ({item.storeId})</option>)}
              </select>
              {vehicles.length === 0 && <p className="fleet-field-hint">Nenhum veículo disponível para iniciar uma rota.</p>}
            </div>
            <div className="fleet-form-field">
              <label htmlFor={`${id}-driver`}>Motorista <span aria-hidden="true">*</span></label>
              <select id={`${id}-driver`} className="app-select" required value={driverId} onChange={(e) => onDriverChange(e.target.value)}>
                <option value="">Selecione um motorista</option>
                {drivers.map((item) => <option key={item.id} value={item.id}>{item.name} ({item.storeId})</option>)}
              </select>
              {vehicle && drivers.length === 0 && <p className="fleet-field-hint">Nenhum motorista disponível nesta loja.</p>}
            </div>
          </div>
        </section>
        <section className="fleet-form-section" aria-labelledby={`${id}-route`}>
          <h3 id={`${id}-route`}><span>02</span>Detalhes da saída</h3>
          <div className="grid gap-4 sm:grid-cols-2">
            <RouteOriginField value={origin} onChange={onOriginChange} required />
            <div className="fleet-form-field">
              <label htmlFor={`${id}-destination`}>Destino <small>Opcional</small></label>
              <Input id={`${id}-destination`} value={destination} onChange={(e) => onDestinationChange(e.target.value)} placeholder="Cliente, endereço ou local" />
            </div>
            <div className="fleet-form-field sm:col-span-2">
              <label htmlFor={`${id}-km`}>Quilometragem de saída</label>
              <Input id={`${id}-km`} inputMode="decimal" value={startKm} onChange={(e) => onStartKmChange(e.target.value)} placeholder={vehicle?.currentKm != null ? `${vehicle.currentKm} km` : "Informe a leitura do hodômetro"} aria-describedby={`${id}-km-hint`} />
              <p id={`${id}-km-hint`} className="fleet-field-hint">Deixe em branco para usar o KM atual do veículo. A leitura não pode ser menor que a registrada.</p>
            </div>
          </div>
        </section>
        <div className="fleet-form-note">
          <Gauge size={20} />
          <div><strong>{vehicle ? `${vehicle.plate} · ${vehicle.model}` : "Pronto para uma nova saída"}</strong>
            <p>{vehicle ? `${vehicle.storeId} · KM atual: ${(vehicle.currentKm ?? 0).toLocaleString("pt-BR")}` : "Selecione a equipe e a finalidade para registrar a rota."}</p>
          </div>
        </div>
        {error && <StatusBanner tone="error">{error}</StatusBanner>}
        </div>
        <DialogFooter className="shrink-0 border-t border-border px-6 py-4">
          <Button type="button" variant="outline" onClick={onCancel}>Cancelar</Button>
          <Button type="submit" disabled={saving || vehicles.length === 0 || drivers.length === 0}>
            <Route size={16} />{saving ? "Iniciando rota..." : "Iniciar rota"}{!saving && <ArrowRight size={16} />}
          </Button>
        </DialogFooter>
      </fieldset>
    </form>
  );
}
