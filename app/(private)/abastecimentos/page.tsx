"use client";

import { useEffect, useMemo, useState } from "react";
import { db } from "@/lib/firebase";
import { useOperationLock } from "@/components/fleet/useOperationLock";
import { createFueling, correctFleetRecord, deleteFleetRecord, fleetErrorMessage } from "@/lib/fleet-operations";
import {
  collection,
  getDocs,
  query,
  orderBy,
} from "firebase/firestore";
import { useAuth } from "@/context/AuthContext";
import { useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { FleetEntryForm } from "@/components/fleet/FleetEntryForm";
import { Input } from "@/components/ui/input";
import { useOperationDialogs } from "@/components/ui/operation-dialogs";
import { Card } from "@/components/ui/card";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { MetricCard } from "@/components/layout/MetricCard";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusBanner } from "@/components/layout/StatusBanner";
import { ActionIconButton } from "@/components/ui/action-icon-button";
import {
  getNumberValue,
  getOptionalNumberValue,
  getOptionalStringValue,
  getStringArrayValue,
  getStringValue,
  toFirestoreRecord,
} from "@/lib/firestore-fields";
import {
  getRecordDocsForUserByVehicles,
  getVehicleDocsForUser,
} from "@/lib/firestore-access";
import {
  getCanonicalStoreOptions,
  normalizeStoreKey,
} from "@/lib/store-utils";
import {
  Filter,
  Fuel,
  Gauge,
  MapPin,
  PencilLine,
  ReceiptText,
  Search,
  Trash2,
  User2,
  Wallet,
} from "lucide-react";

interface VehicleOption {
  id: string;
  plate: string;
  model: string;
  storeId: string;
  currentKm?: number;
  status?: "disponivel" | "em_rota" | "manutencao";

  // modelo antigo (um responsável)
  responsibleUserId?: string;
  responsibleUserName?: string;

  // modelo novo (varios responsáveis)
  responsibleUserIds?: string[];
}

interface Fueling {
  id: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleModel: string;
  storeId: string;
  responsibleUserId: string;
  responsibleUserName: string;
  date: string;
  odometerKm: number;
  liters: number;
  pricePerL: number;
  total: number;
  stationName?: string | null;
  updatedAt?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  editReason?: string | null;
}

function parseVehicleOption(id: string, value: unknown): VehicleOption {
  const data = toFirestoreRecord(value);

  return {
    id,
    plate: getStringValue(data.plate),
    model: getStringValue(data.model),
    storeId: getStringValue(data.storeId),
    currentKm: getOptionalNumberValue(data.currentKm) ?? undefined,
    status:
      data.status === "em_rota" || data.status === "manutencao"
        ? data.status
        : "disponivel",
    responsibleUserId: getOptionalStringValue(data.responsibleUserId) ?? undefined,
    responsibleUserName: getOptionalStringValue(data.responsibleUserName) ?? undefined,
    responsibleUserIds: getStringArrayValue(data.responsibleUserIds),
  };
}

function parseFueling(id: string, value: unknown): Fueling {
  const data = toFirestoreRecord(value);

  return {
    id,
    vehicleId: getStringValue(data.vehicleId),
    vehiclePlate: getStringValue(data.vehiclePlate),
    vehicleModel: getStringValue(data.vehicleModel),
    storeId: getStringValue(data.storeId),
    responsibleUserId: getStringValue(data.responsibleUserId),
    responsibleUserName: getStringValue(data.responsibleUserName),
    date: getStringValue(data.date),
    odometerKm: getNumberValue(data.odometerKm),
    liters: getNumberValue(data.liters),
    pricePerL: getNumberValue(data.pricePerL),
    total: getNumberValue(data.total),
    stationName: getOptionalStringValue(data.stationName),
    updatedAt: getOptionalStringValue(data.updatedAt),
    updatedById: getOptionalStringValue(data.updatedById),
    updatedByName: getOptionalStringValue(data.updatedByName),
    editReason: getOptionalStringValue(data.editReason),
  };
}

function getCurrentMonthDateRange() {
  const now = new Date();
  const year = now.getFullYear();
  const month = now.getMonth();

  const toInputDate = (date: Date) => {
    const yyyy = date.getFullYear();
    const mm = String(date.getMonth() + 1).padStart(2, "0");
    const dd = String(date.getDate()).padStart(2, "0");
    return `${yyyy}-${mm}-${dd}`;
  };

  return {
    start: toInputDate(new Date(year, month, 1)),
    end: toInputDate(new Date(year, month + 1, 0)),
  };
}



function canUserUseVehicle(
  user: { id: string; role?: string; storeId?: string | null } | null | undefined,
  vehicle: VehicleOption
) {
  if (!user) return false;
  if (user.role === "admin") return true;

  const singleMatch = vehicle.responsibleUserId === user.id;
  const multiMatch = vehicle.responsibleUserIds?.includes(user.id) ?? false;

  return singleMatch || multiMatch;
}

export default function AbastecimentosPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { confirm, showSuccess, operationDialogs } = useOperationDialogs();

  const [vehicles, setVehicles] = useState<VehicleOption[]>([]);
  const [fuelings, setFuelings] = useState<Fueling[]>([]);
  const [loading, setLoading] = useState(true);

  // Form
  const [formOpen, setFormOpen] = useState(false);
  const { saving, beginSaving, endSaving } = useOperationLock();
  const [vehicleId, setVehicleId] = useState("");
  const [date, setDate] = useState("");
  const [odometerKm, setOdometerKm] = useState("");
  const [totalValue, setTotalValue] = useState(""); // Novo campo
  const [pricePerL, setPricePerL] = useState("");
  const [stationName, setStationName] = useState("");

  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // Edicao (admin)
  const [editingFueling, setEditingFueling] = useState<Fueling | null>(null);
  const [editDate, setEditDate] = useState("");
  const [editOdometerKm, setEditOdometerKm] = useState("");
  const [editTotalValue, setEditTotalValue] = useState("");
  const [editPricePerL, setEditPricePerL] = useState("");
  const [editStationName, setEditStationName] = useState("");
  const [editReason, setEditReason] = useState("");
  const [deletingFueling, setDeletingFueling] = useState<Fueling | null>(null);

  // Filtros de período (data inicial e final)
  const [startFilter, setStartFilter] = useState(() => getCurrentMonthDateRange().start);
  const [endFilter, setEndFilter] = useState(() => getCurrentMonthDateRange().end);
  const [searchFilter, setSearchFilter] = useState("");
  const [vehicleFilter, setVehicleFilter] = useState("todos");
  const [storeFilter, setStoreFilter] = useState("todas");
  const [responsibleFilter, setResponsibleFilter] = useState("todos");

  const isAdmin = user?.role === "admin";

  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
  }, [user, router]);

  function toDateTimeLocalValue(value?: string | null) {
    const source = value ? new Date(value) : new Date();
    if (Number.isNaN(source.getTime())) return "";

    const offset = source.getTimezoneOffset() * 60000;
    return new Date(source.getTime() - offset).toISOString().slice(0, 16);
  }

  useEffect(() => {
    async function loadData() {
      if (!user) return;
      try {
        setLoading(true);
        setErrorMsg("");

        const vehicleDocs = await getVehicleDocsForUser(db, user);
        const vListAll = vehicleDocs.map((snapshot) =>
          parseVehicleOption(snapshot.id, snapshot.data())
        );

        let vList = vListAll;
        if (!isAdmin) {
          vList = vListAll.filter((v) => canUserUseVehicle(user, v));
        }
        setVehicles(vList);

        const fuelingDocs = isAdmin
          ? (
              await getDocs(
                query(collection(db, "fuelings"), orderBy("date", "desc"))
              )
            ).docs
          : await getRecordDocsForUserByVehicles(
              db,
              "fuelings",
              user,
              vList.map((vehicle) => vehicle.id)
            );

        let fList = fuelingDocs.map((snapshot) =>
          parseFueling(snapshot.id, snapshot.data())
        );

        if (!isAdmin) {
          const allowedVehicleIds = new Set(vList.map((v) => v.id));

          fList = fList.filter(
            (f) =>
              f.responsibleUserId === user.id ||
              allowedVehicleIds.has(f.vehicleId)
          );
        }

        setFuelings(fList.sort((a, b) => (b.date || "").localeCompare(a.date || "")));
      } catch (error) {
        console.error("Erro ao carregar abastecimentos:", error);
        setErrorMsg("Erro ao carregar dados. Tente novamente.");
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [user, isAdmin]);

  function resetForm() {
    setVehicleId("");
    setDate(toDateTimeLocalValue());

    setOdometerKm("");
    setTotalValue("");
    setPricePerL("");
    setStationName("");
    setErrorMsg("");
    setSuccessMsg("");
  }

  function openEditFueling(fueling: Fueling) {
    setFormOpen(false);
    setDeletingFueling(null);
    setEditingFueling(fueling);
    setEditDate(toDateTimeLocalValue(fueling.date));
    setEditOdometerKm(String(fueling.odometerKm ?? ""));
    setEditTotalValue(String(fueling.total ?? ""));
    setEditPricePerL(String(fueling.pricePerL ?? ""));
    setEditStationName(fueling.stationName ?? "");
    setEditReason("");
    setErrorMsg("");
    setSuccessMsg("");
  }

  function closeEditFueling() {
    setEditingFueling(null);
    setEditDate("");
    setEditOdometerKm("");
    setEditTotalValue("");
    setEditPricePerL("");
    setEditStationName("");
    setEditReason("");
    setErrorMsg("");
  }

  function closeNewFuelingDialog() {
    setFormOpen(false);
    resetForm();
  }

  function openDeleteFueling(fueling: Fueling) {
    setFormOpen(false);
    setEditingFueling(null);
    setDeletingFueling(fueling);
    setErrorMsg("");
    setSuccessMsg("");
  }

  function closeDeleteFueling() {
    setDeletingFueling(null);
    setErrorMsg("");
  }

  // Quando escolhe veículo, se tiver KM atual salvo, já sugere no hodômetro:
  function handleChangeVehicle(id: string) {
    setVehicleId(id);
    const v = vehicles.find((veh) => veh.id === id);
    if (v && v.currentKm != null) {
      setOdometerKm(String(v.currentKm));
    } else {
      setOdometerKm("");
    }
  }

  async function handleSalvarAbastecimento(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      if (!vehicleId || !odometerKm || !totalValue || !pricePerL) {
        setErrorMsg("Selecione veículo e preencha km, valor total e valor por litro.");
        return;
      }

      const vehicle = vehicles.find((v) => v.id === vehicleId);
      if (!vehicle) {
        setErrorMsg("Veículo inválido.");
        return;
      }

      if (!vehicle.storeId) {
        setErrorMsg("Este veiculo nao possui loja vinculada. Ajuste o cadastro antes de abastecer.");
        return;
      }

      // Permissão: precisa ser admin ou responsável pelo veículo
      if (!canUserUseVehicle(user, vehicle)) {
        setErrorMsg(
          "Você não tem permissão para registrar abastecimento para este veículo."
        );
        return;
      }

      if (vehicle.status === "manutencao") {
        setErrorMsg(
          "Este veiculo esta em manutencao. Conclua a manutencao antes de registrar abastecimento."
        );
        return;
      }

      const odom = Number(odometerKm.replace(",", "."));
      const total = Number(totalValue.replace(",", "."));
      const price = Number(pricePerL.replace(",", "."));

      if (vehicle.currentKm != null && odom < vehicle.currentKm) {
        setErrorMsg(
          `O KM informado nao pode ser menor que ${vehicle.currentKm} km.`
        );
        return;
      }

      if (isNaN(odom) || odom <= 0) {
        setErrorMsg("KM inválido.");
        return;
      }
      if (isNaN(total) || total <= 0) {
        setErrorMsg("Valor total inválido.");
        return;
      }
      if (isNaN(price) || price <= 0) {
        setErrorMsg("Valor por litro inválido.");
        return;
      }

      // Calcula os litros a partir do total e preço
      const lit = Number((total / price).toFixed(2));

      if (!user) {
        setErrorMsg("Sessão expirada. Faça login novamente.");
        router.replace("/login");
        return;
      }

      const nowISO = date || new Date().toISOString();
      const nextStationName = stationName.trim() || null;

      const fuelingId = await createFueling(db, user, {
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        vehicleModel: vehicle.model,
        storeId: vehicle.storeId,
        responsibleUserId: user.id,
        responsibleUserName: user.name,
        date: nowISO,
        odometerKm: odom,
        liters: lit,
        pricePerL: price,
        total,
        stationName: nextStationName,
      });

      // Atualiza listas locais
      setFuelings((prev) => [
        {
          id: fuelingId,
          vehicleId: vehicle.id,
          vehiclePlate: vehicle.plate,
          vehicleModel: vehicle.model,
          storeId: vehicle.storeId,
          responsibleUserId: user.id,
          responsibleUserName: user.name,
          date: nowISO,
          odometerKm: odom,
          liters: lit,
          pricePerL: price,
          total,
          stationName: nextStationName,
        },
        ...prev,
      ]);

      setVehicles((prev) =>
        prev.map((v) =>
          v.id === vehicle.id ? { ...v, currentKm: odom } : v
        )
      );

      setFormOpen(false);
      resetForm();
      setSuccessMsg("Abastecimento registrado com sucesso.");
      showSuccess({ title: "Abastecimento registrado!", description: "O lançamento foi salvo e a quilometragem do veículo foi atualizada.", details: [
        { label: "Veículo", value: vehicle.plate + " · " + vehicle.model },
        { label: "Valor total", value: total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) },
        { label: "Combustível", value: lit.toLocaleString("pt-BR") + " L" },
        { label: "Hodômetro", value: odom.toLocaleString("pt-BR") + " km" },
      ] });
    } catch (error) {
      console.error("Erro ao registrar abastecimento:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao registrar abastecimento. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  async function confirmDeleteFueling() {
    if (saving) return;
    if (!isAdmin || !deletingFueling) return;

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      await deleteFleetRecord(db, user!, "fuelings", deletingFueling.id);
      setFuelings((prev) =>
        prev.filter((item) => item.id !== deletingFueling.id)
      );
      closeDeleteFueling();
      setSuccessMsg("Abastecimento excluido com sucesso.");
    } catch (error) {
      console.error("Erro ao excluir abastecimento:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao excluir abastecimento. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  async function handleSalvarEdicaoAbastecimento(
    e: React.FormEvent<HTMLFormElement>
  ) {
    e.preventDefault();
    if (saving) return;
    if (!editingFueling || !user || !isAdmin) return;

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      if (!editOdometerKm || !editTotalValue || !editPricePerL) {
        setErrorMsg("Preencha km, valor total e valor por litro para salvar a edicao.");
        return;
      }

      const vehicle = vehicles.find((item) => item.id === editingFueling.vehicleId);
      if (!vehicle) {
        setErrorMsg("Veiculo vinculado ao abastecimento nao foi encontrado.");
        return;
      }

      const nextDate = editDate || toDateTimeLocalValue(editingFueling.date);
      const nextOdometer = Number(editOdometerKm.replace(",", "."));
      const nextTotal = Number(editTotalValue.replace(",", "."));
      const nextPrice = Number(editPricePerL.replace(",", "."));
      const nextStationName = editStationName.trim() || null;
      const nextEditReason = editReason.trim();

      if (Number.isNaN(nextOdometer) || nextOdometer <= 0) {
        setErrorMsg("KM invalido.");
        return;
      }
      if (Number.isNaN(nextTotal) || nextTotal <= 0) {
        setErrorMsg("Valor total invalido.");
        return;
      }
      if (Number.isNaN(nextPrice) || nextPrice <= 0) {
        setErrorMsg("Valor por litro invalido.");
        return;
      }

      const nextLiters = Number((nextTotal / nextPrice).toFixed(2));
      const hasChanges =
        nextDate !== (editingFueling.date || "") ||
        nextOdometer !== editingFueling.odometerKm ||
        nextTotal !== editingFueling.total ||
        nextPrice !== editingFueling.pricePerL ||
        nextStationName !== (editingFueling.stationName ?? null);

      if (!hasChanges) {
        setErrorMsg("Faça alguma alteracao antes de salvar a edicao.");
        return;
      }

      if (!nextEditReason) {
        setErrorMsg("Informe o motivo da alteracao para manter a auditoria do abastecimento.");
        return;
      }

      const confirmed = await confirm({
        title: "Salvar ajustes do abastecimento?", confirmLabel: "Confirmar ajustes",
        description: "Revise a leitura e os valores. O motivo ficará registrado na auditoria.",
        details: [
          { label: "Veículo", value: editingFueling.vehiclePlate },
          { label: "Quilometragem", value: editingFueling.odometerKm + " → " + nextOdometer + " km" },
          { label: "Valor total", value: nextTotal.toLocaleString("pt-BR", { style: "currency", currency: "BRL" }) },
          { label: "Motivo do ajuste", value: nextEditReason },
        ],
      });

      if (!confirmed) {
        return;
      }

      const updatedAt = new Date().toISOString();
      const syncedVehicleKm = await correctFleetRecord(db, user, "fuelings", editingFueling.id,
        { ...editingFueling }, {
          date: nextDate, odometerKm: nextOdometer, liters: nextLiters,
          pricePerL: nextPrice, total: nextTotal, stationName: nextStationName,
          updatedAt, updatedById: user.id, updatedByName: user.name, editReason: nextEditReason,
        });
      const shouldSyncVehicleKm = true;

      setFuelings((prev) =>
        prev
          .map((item) =>
            item.id === editingFueling.id
              ? {
                  ...item,
                  date: nextDate,
                  odometerKm: nextOdometer,
                  liters: nextLiters,
                  pricePerL: nextPrice,
                  total: nextTotal,
                  stationName: nextStationName,
                  updatedAt,
                  updatedById: user.id,
                  updatedByName: user.name,
                  editReason: nextEditReason,
                }
              : item
          )
          .sort(
            (a, b) =>
              new Date(b.date || 0).getTime() - new Date(a.date || 0).getTime()
          )
      );

      if (shouldSyncVehicleKm) {
        setVehicles((prev) =>
          prev.map((item) =>
            item.id === vehicle.id ? { ...item, currentKm: syncedVehicleKm } : item
          )
        );
      }

      closeEditFueling();
      setSuccessMsg("Abastecimento atualizado com sucesso.");
    } catch (error) {
      console.error("Erro ao atualizar abastecimento:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao atualizar abastecimento. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  // ====== FILTRO POR PERÃODO (datas locais, sem bug de fuso) ======
  const vehicleFilterOptions = useMemo(
    () =>
      vehicles
        .map((vehicle) => ({
          id: vehicle.id,
          label: `${vehicle.plate} · ${vehicle.model}`,
        }))
        .sort((a, b) => a.label.localeCompare(b.label)),
    [vehicles]
  );

  const storeFilterOptions = useMemo(() => {
    return getCanonicalStoreOptions(fuelings.map((fueling) => fueling.storeId));
  }, [fuelings]);

  const responsibleFilterOptions = useMemo(() => {
    const map = new Map<string, string>();
    fuelings.forEach((fueling) => {
      if (fueling.responsibleUserId) {
        map.set(fueling.responsibleUserId, fueling.responsibleUserName);
      }
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [fuelings]);

  const filteredFuelings = useMemo(() => {
    const parseLocalDate = (value: string) => {
      const [yyyy, mm, dd] = value.split("-").map(Number);
      return new Date(yyyy, (mm || 1) - 1, dd || 1);
    };

    const query = searchFilter.trim().toLowerCase();

    return fuelings.filter((f) => {
      if (!f.date) return false;

      const d = new Date(f.date);

      if (startFilter) {
        const start = parseLocalDate(startFilter);
        if (d < start) return false;
      }

      if (endFilter) {
        const end = parseLocalDate(endFilter);
        end.setHours(23, 59, 59, 999);
        if (d > end) return false;
      }

      if (vehicleFilter !== "todos" && f.vehicleId !== vehicleFilter) {
        return false;
      }

      if (
        storeFilter !== "todas" &&
        normalizeStoreKey(f.storeId) !== storeFilter
      ) {
        return false;
      }

      if (
        responsibleFilter !== "todos" &&
        (f.responsibleUserId || "") !== responsibleFilter
      ) {
        return false;
      }

      if (query) {
        const haystack = [
          f.vehiclePlate,
          f.vehicleModel,
          f.storeId,
          f.responsibleUserName,
          f.stationName || "",
        ]
          .join(" ")
          .toLowerCase();

        if (!haystack.includes(query)) return false;
      }

      return true;
    });
  }, [
    fuelings,
    startFilter,
    endFilter,
    vehicleFilter,
    storeFilter,
    responsibleFilter,
    searchFilter,
  ]);

  // Somatórios e métricas baseados no filtro
  const totalGasto = useMemo(
    () => filteredFuelings.reduce((acc, f) => acc + (f.total || 0), 0),
    [filteredFuelings]
  );
  const totalLitros = useMemo(
    () => filteredFuelings.reduce((acc, f) => acc + (f.liters || 0), 0),
    [filteredFuelings]
  );
  const mediaPreco = totalLitros > 0 ? totalGasto / totalLitros : 0;

  // Preview dos litros no formulário (agora inverteu a lógica)
  const previewLiters = (() => {
    const tot = Number(totalValue.replace(",", "."));
    const price = Number(pricePerL.replace(",", "."));
    if (!tot || !price || isNaN(tot) || isNaN(price)) return null;
    return Number((tot / price).toFixed(2));
  })();

  const editPreviewLiters = (() => {
    const tot = Number(editTotalValue.replace(",", "."));
    const price = Number(editPricePerL.replace(",", "."));
    if (!tot || !price || isNaN(tot) || isNaN(price)) return null;
    return Number((tot / price).toFixed(2));
  })();

  const selectedVehicle = useMemo(
    () => vehicles.find((vehicle) => vehicle.id === vehicleId) ?? null,
    [vehicles, vehicleId]
  );

  const editingVehicle = useMemo(
    () =>
      editingFueling
        ? vehicles.find((vehicle) => vehicle.id === editingFueling.vehicleId) ?? null
        : null,
    [vehicles, editingFueling]
  );

  const defaultDateRange = getCurrentMonthDateRange();
  const hasActiveFilters =
    searchFilter.trim().length > 0 ||
    vehicleFilter !== "todos" ||
    storeFilter !== "todas" ||
    responsibleFilter !== "todos" ||
    startFilter !== defaultDateRange.start ||
    endFilter !== defaultDateRange.end;

  const currentScopeLabel =
    filteredFuelings.length === fuelings.length
      ? `${fuelings.length} abastecimento(s) no recorte padrao`
      : `${filteredFuelings.length} de ${fuelings.length} abastecimento(s) visiveis`;

  function handleClearFilter() {
    const { start, end } = getCurrentMonthDateRange();
    setStartFilter(start);
    setEndFilter(end);
    setSearchFilter("");
    setVehicleFilter("todos");
    setStoreFilter("todas");
    setResponsibleFilter("todos");
  }

  // helper pra exibir período bonito
  function formatFilterDateLabel(dateStr: string) {
    if (!dateStr) return "";
    const [yyyy, mm, dd] = dateStr.split("-").map(Number);
    const d = new Date(yyyy, (mm || 1) - 1, dd || 1);
    return d.toLocaleDateString("pt-BR");
  }

  return (
    <div className="app-page">
      {operationDialogs}
      {/* Cabeçalho */}
      <PageHeader
        eyebrow="Operacao e custos"
        title="Abastecimentos"
        description="Registre abastecimentos com leitura rapida de periodo, custo total e comportamento da frota por veiculo."
        icon={Fuel}
        badges={
          <>
            <span className="app-chip">
              <span className="h-2 w-2 rounded-full bg-yellow-300" />
              {filteredFuelings.length} registros
            </span>
            <span className="app-chip border-sky-300/20 bg-sky-400/10 text-sky-100">
              <span className="h-2 w-2 rounded-full bg-sky-300" />
              {totalLitros.toFixed(1)} L no periodo
            </span>
          </>
        }
        actions={
          <Button
            onClick={() => {
              closeEditFueling();
              closeDeleteFueling();
              resetForm();
              setFormOpen(true);
            }}
          >
            + Novo abastecimento
          </Button>
        }
      />

      <div className="hidden items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-yellow-400">
            Abastecimentos
          </h1>
          <p className="text-sm text-gray-400">
            Registre abastecimentos e acompanhe os gastos por veículo e por
            responsável.
          </p>
        </div>

        <Button
          className="bg-yellow-500 hover:bg-yellow-400 text-black font-semibold"
          onClick={() => {
            resetForm();
            setFormOpen(true);
          }}
        >
          + Novo abastecimento
        </Button>
      </div>

      {/* Resumo rápido (já com filtro aplicado) */}
      {errorMsg ? <StatusBanner tone="error">{errorMsg}</StatusBanner> : null}
      {successMsg ? <StatusBanner tone="success">{successMsg}</StatusBanner> : null}

      <div className="grid gap-4 md:grid-cols-2 2xl:grid-cols-4">
        <MetricCard
          label="Registros"
          value={String(filteredFuelings.length)}
          helper="Lancamentos no periodo selecionado."
          icon={ReceiptText}
        />
        <MetricCard
          label="Litros"
          value={`${totalLitros.toFixed(1)} L`}
          helper="Volume abastecido no periodo."
          icon={Fuel}
          accent="blue"
        />
        <MetricCard
          label="Total"
          value={`R$ ${totalGasto.toFixed(2)}`}
          helper="Custo total em combustivel."
          icon={Wallet}
        />
        <MetricCard
          label="Media R$/L"
          value={`R$ ${mediaPreco.toFixed(3)}`}
          helper="Preco medio calculado pelo periodo."
          icon={Gauge}
          accent="green"
        />
      </div>

      <Card className="app-panel gap-0 overflow-hidden py-0">
        <div className="border-b border-border px-5 py-5">
          <div className="flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-yellow-400/15 dark:bg-yellow-300/10">
                <Filter className="h-5 w-5 text-yellow-600 dark:text-yellow-200" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Filtros e leitura rapida
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Busque abastecimentos por veiculo, loja, responsavel, posto e periodo.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <span className="app-chip">
                <span className="h-2 w-2 rounded-full bg-slate-300" />
                {currentScopeLabel}
              </span>
              <span className="app-chip">
                <span className="h-2 w-2 rounded-full bg-yellow-300" />
                {filteredFuelings.length} exibidos
              </span>
              <span className="app-chip border-sky-300/20 bg-sky-400/10 text-sky-100">
                <span className="h-2 w-2 rounded-full bg-sky-300" />
                R$ {totalGasto.toFixed(2)}
              </span>
            </div>
          </div>
        </div>

        <div className="space-y-4 p-4 md:p-5">
          <div className="grid gap-3 2xl:grid-cols-5">
            <div className="relative 2xl:col-span-2">
              <Input
                value={searchFilter}
                onChange={(e) => setSearchFilter(e.target.value)}
                placeholder="Buscar por placa, modelo, posto ou responsavel"
                className="pr-9"
              />
              <Search className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>

            <select
              className="app-select"
              value={vehicleFilter}
              onChange={(e) => setVehicleFilter(e.target.value)}
            >
              <option value="todos">Todos os veiculos</option>
              {vehicleFilterOptions.map((vehicle) => (
                <option key={vehicle.id} value={vehicle.id}>
                  {vehicle.label}
                </option>
              ))}
            </select>

            <select
              className="app-select"
              value={storeFilter}
              onChange={(e) => setStoreFilter(e.target.value)}
            >
              <option value="todas">Todas as lojas</option>
              {storeFilterOptions.map((store) => (
                <option key={store.key} value={store.key}>
                  {store.label}
                </option>
              ))}
            </select>

            <select
              className="app-select"
              value={responsibleFilter}
              onChange={(e) => setResponsibleFilter(e.target.value)}
            >
              <option value="todos">Todos os responsaveis</option>
              {responsibleFilterOptions.map(([id, name]) => (
                <option key={id} value={id}>
                  {name}
                </option>
              ))}
            </select>
          </div>

          <div className="grid gap-3 md:grid-cols-3">
            <div>
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                De
              </label>
              <Input
                type="date"
                value={startFilter}
                onChange={(e) => setStartFilter(e.target.value)}
              />
            </div>

            <div>
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Ate
              </label>
              <Input
                type="date"
                value={endFilter}
                onChange={(e) => setEndFilter(e.target.value)}
              />
            </div>

            <div className="flex items-end">
              {hasActiveFilters ? (
                <Button type="button" variant="outline" onClick={handleClearFilter}>
                  Limpar filtros
                </Button>
              ) : null}
            </div>
          </div>

          <div className="flex flex-wrap gap-2">
            <span className="rounded-full border border-yellow-300/30 bg-yellow-400/10 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
              {filteredFuelings.length} lancamentos no recorte atual
            </span>
            <span className="rounded-full border border-blue-300/30 bg-blue-500/10 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
              {totalLitros.toFixed(2)} L abastecidos
            </span>
            <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
              Media R$/L: {mediaPreco.toFixed(3)}
            </span>
            {startFilter ? (
              <span className="rounded-full border border-white/10 bg-white/5 px-3 py-1 text-xs text-slate-700 dark:text-slate-200">
                Periodo: {formatFilterDateLabel(startFilter)}
                {endFilter ? ` ate ${formatFilterDateLabel(endFilter)}` : ""}
              </span>
            ) : null}
          </div>
        </div>
      </Card>



      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) closeNewFuelingDialog();
        }}
      >
        <DialogContent showCloseButton={!saving} className="fleet-record-dialog max-h-[calc(100vh-2rem)] sm:max-w-2xl overflow-hidden border-blue-100 bg-white p-0 dark:border-yellow-400/10 dark:bg-[#08080a]">
          <div className="flex max-h-[calc(100vh-2rem)] flex-col">
            <DialogHeader className="shrink-0 border-b border-border px-6 py-5">
              <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
                <Fuel className="h-5 w-5 text-blue-600 dark:text-yellow-200" />
                Novo abastecimento
              </DialogTitle>
              <DialogDescription>
                Informe os dados do comprovante. Os litros são calculados automaticamente.
              </DialogDescription>
            </DialogHeader>

            <FleetEntryForm
              sections={[
                { title: "Veículo e registro", fields: [
                  { name: "vehicle", label: "Veículo", type: "select", required: true, value: vehicleId, onChange: handleChangeVehicle,
                    placeholder: "Selecione um veículo", options: vehicles.filter((v) => v.status !== "manutencao").map((v) => ({ value: v.id, label: v.plate + " · " + v.model + " (" + v.storeId + ")" })) },
                  { name: "date", label: "Data e hora", type: "datetime-local", required: true, value: date, onChange: setDate },
                  { name: "km", label: "Hodômetro (km)", required: true, value: odometerKm, onChange: setOdometerKm, inputMode: "decimal", placeholder: "Ex.: 45230", hint: "Informe a leitura no momento do abastecimento." },
                ] },
                { title: "Dados do comprovante", fields: [
                  { name: "total", label: "Valor total (R$)", required: true, value: totalValue, onChange: setTotalValue, inputMode: "decimal", placeholder: "Ex.: 250,00" },
                  { name: "price", label: "Preço por litro (R$)", required: true, value: pricePerL, onChange: setPricePerL, inputMode: "decimal", placeholder: "Ex.: 5,29" },
                  { name: "station", label: "Posto / observação", value: stationName, onChange: setStationName, placeholder: "Nome do posto" },
                ] },
              ]}
              summary={[
                { label: "Veículo", value: selectedVehicle ? selectedVehicle.plate + " · " + selectedVehicle.model : "Selecione um veículo" },
                { label: "Litros calculados", value: previewLiters != null ? previewLiters.toLocaleString("pt-BR") + " L" : "Preencha o total e o preço por litro" },
              ]}
              error={errorMsg} saving={saving} submitLabel="Registrar abastecimento"
              onSubmit={handleSalvarAbastecimento} onCancel={closeNewFuelingDialog}
            />
          </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!deletingFueling}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) closeDeleteFueling();
        }}
      >
        <DialogContent showCloseButton={!saving} className="max-w-xl border-blue-100 bg-white dark:border-yellow-400/10 dark:bg-[#08080a]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
              <Trash2 className="h-5 w-5 text-red-500 dark:text-red-300" />
              Excluir abastecimento
            </DialogTitle>
            <DialogDescription>
              Esta acao remove o lancamento do historico de abastecimentos.
            </DialogDescription>
          </DialogHeader>

          {deletingFueling ? (
            <div className="space-y-4">
              <div className="app-panel-muted p-4">
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  {deletingFueling.vehiclePlate} · {deletingFueling.vehicleModel}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {deletingFueling.date
                    ? new Date(deletingFueling.date).toLocaleString("pt-BR")
                    : "-"}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  Total: R$ {deletingFueling.total.toFixed(2)}
                </p>
              </div>

              {errorMsg ? (
                <p className="text-sm font-medium text-red-500 dark:text-red-300">
                  {errorMsg}
                </p>
              ) : null}

              <DialogFooter>
                <Button type="button" variant="outline" onClick={closeDeleteFueling} disabled={saving}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  onClick={confirmDeleteFueling}
                  disabled={saving}
                >
                  {saving ? "Excluindo..." : "Excluir"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      {/* Formulário */}


      <Dialog
        open={!!editingFueling}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) closeEditFueling();
        }}
      >
        <DialogContent showCloseButton={!saving} className="fleet-record-dialog max-h-[calc(100vh-2rem)] sm:max-w-2xl overflow-hidden border-blue-100 bg-white p-0 dark:border-yellow-400/10 dark:bg-[#08080a]">
          <div className="flex max-h-[calc(100vh-2rem)] flex-col">
            <DialogHeader className="shrink-0 border-b border-border px-6 py-5">
              <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
                <PencilLine className="h-5 w-5 text-blue-600 dark:text-yellow-200" />
                Editar abastecimento
              </DialogTitle>
              <DialogDescription>
                Ajuste o lancamento de combustivel sem perder o historico da operacao.
              </DialogDescription>
            </DialogHeader>

            {editingFueling ? (
              <form
                onSubmit={handleSalvarEdicaoAbastecimento}
                className="flex min-h-0 flex-1 flex-col"
              >
                <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Veiculo
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                        {editingFueling.vehiclePlate} · {editingFueling.vehicleModel}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {editingFueling.storeId || "Loja nao informada"}
                      </p>
                    </div>

                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Responsavel
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                        {editingFueling.responsibleUserName || "Nao informado"}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Lancado em{" "}
                        {editingFueling.date
                          ? new Date(editingFueling.date).toLocaleString("pt-BR")
                          : "-"}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Data e hora
                      </label>
                      <Input
                        type="datetime-local"
                        value={editDate}
                        onChange={(e) => setEditDate(e.target.value)}
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        KM do hodometro
                      </label>
                      <Input
                        value={editOdometerKm}
                        onChange={(e) => setEditOdometerKm(e.target.value)}
                        placeholder="Ex: 45230"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Valor total (R$)
                      </label>
                      <Input
                        value={editTotalValue}
                        onChange={(e) => setEditTotalValue(e.target.value)}
                        placeholder="Ex: 250,00"
                      />
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Valor por litro (R$)
                      </label>
                      <Input
                        value={editPricePerL}
                        onChange={(e) => setEditPricePerL(e.target.value)}
                        placeholder="Ex: 5,29"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Posto / observacao
                      </label>
                      <Input
                        value={editStationName}
                        onChange={(e) => setEditStationName(e.target.value)}
                        placeholder="Nome do posto ou observacao"
                      />
                    </div>

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Motivo da alteracao
                      </label>
                      <textarea
                        value={editReason}
                        onChange={(e) => setEditReason(e.target.value)}
                        placeholder="Explique o motivo da alteracao para manter a auditoria do lancamento."
                        className="app-textarea min-h-[90px]"
                      />
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Esse motivo passa a ser obrigatorio quando um abastecimento e ajustado.
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Litros recalculados
                      </p>
                      <p className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
                        {editPreviewLiters != null ? `${editPreviewLiters.toFixed(2)} L` : "-"}
                      </p>
                    </div>

                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        KM atual do veiculo
                      </p>
                      <p className="mt-2 text-lg font-semibold text-slate-950 dark:text-white">
                        {editingVehicle?.currentKm != null
                          ? `${editingVehicle.currentKm} km`
                          : "Nao informado"}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        O sistema so avanca o KM do veiculo se o novo valor for maior que o atual.
                      </p>
                    </div>
                  </div>

                  {editingFueling.updatedAt ? (
                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Ultima edicao
                      </p>
                      <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
                        {editingFueling.updatedByName || "Admin"} em{" "}
                        {new Date(editingFueling.updatedAt).toLocaleString("pt-BR")}
                      </p>
                      {editingFueling.editReason ? (
                        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                          Motivo anterior: {editingFueling.editReason}
                        </p>
                      ) : null}
                    </div>
                  ) : null}

                  {errorMsg ? (
                    <p className="text-sm font-medium text-red-500 dark:text-red-300">
                      {errorMsg}
                    </p>
                  ) : null}
                </div>

                <DialogFooter className="shrink-0 border-t border-border bg-white px-6 py-4 dark:bg-[#08080a]">
                  <Button type="button" variant="outline" onClick={closeEditFueling} disabled={saving}>
                    Cancelar
                  </Button>
                  <Button type="submit" disabled={saving}>
                    {saving ? "Salvando..." : "Salvar alteracoes"}
                  </Button>
                </DialogFooter>
              </form>
            ) : null}
          </div>
        </DialogContent>
      </Dialog>

      {/* Lista */}
      <Card className="app-panel gap-0 overflow-hidden py-0">
        <div className="border-b border-border px-5 py-5">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-500/10 dark:bg-blue-500/15">
                <ReceiptText className="h-5 w-5 text-blue-600 dark:text-blue-300" />
              </div>
              <div>
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Lista de abastecimentos
                </h2>
                <p className="text-sm text-slate-500 dark:text-slate-400">
                  Lancamentos filtrados com custo, litros e responsavel.
                </p>
              </div>
            </div>

            <span className="rounded-full border border-yellow-200 bg-yellow-50 px-3 py-1 text-xs font-semibold text-yellow-700 dark:border-yellow-400/20 dark:bg-yellow-400/10 dark:text-yellow-200">
              R$ {totalGasto.toFixed(2)}
            </span>
          </div>
        </div>

        <div className="p-4 md:p-5">
        {loading ? (
          <div className="grid gap-3 md:grid-cols-2 2xl:grid-cols-3">
            {Array.from({ length: 3 }).map((_, index) => (
              <div
                key={index}
                className="app-skeleton-block h-36 rounded-[24px]"
              />
            ))}
          </div>
        ) : filteredFuelings.length === 0 ? (
          <div className="app-empty-state">
            <p className="text-sm font-medium text-slate-700 dark:text-slate-200">
              Nenhum abastecimento encontrado para o periodo selecionado.
            </p>
          </div>
        ) : (
          <>
            <div className="space-y-3 md:hidden">
              {filteredFuelings.map((f) => (
                <div
                  key={f.id}
                  className="app-list-card"
                >
                  <div className="flex items-start justify-between gap-3">
                    <div className="min-w-0">
                      <p className="text-sm font-semibold text-slate-950 dark:text-white">
                        <span className="font-mono">{f.vehiclePlate}</span> · {f.vehicleModel}
                      </p>
                      <div className="mt-2 flex flex-wrap gap-2 text-xs text-slate-500 dark:text-slate-400">
                        <span className="inline-flex items-center gap-1">
                          <MapPin className="h-3.5 w-3.5 text-yellow-500 dark:text-yellow-300" />
                          {f.storeId}
                        </span>
                        <span className="inline-flex items-center gap-1">
                          <User2 className="h-3.5 w-3.5 text-blue-600 dark:text-blue-300" />
                          {f.responsibleUserName}
                        </span>
                      </div>
                    </div>

                    <span className="text-sm font-semibold text-yellow-600 dark:text-yellow-200">
                      R$ {f.total.toFixed(2)}
                    </span>
                  </div>

                  <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                    <div className="app-panel-muted p-3">
                      <p className="text-slate-500 dark:text-slate-400">Data</p>
                      <p className="mt-1 font-medium text-slate-900 dark:text-white">
                        {f.date ? new Date(f.date).toLocaleString("pt-BR") : "-"}
                      </p>
                    </div>
                    <div className="app-panel-muted p-3">
                      <p className="text-slate-500 dark:text-slate-400">KM</p>
                      <p className="mt-1 font-medium text-slate-900 dark:text-white">
                        {f.odometerKm} km
                      </p>
                    </div>
                    <div className="app-panel-muted p-3">
                      <p className="text-slate-500 dark:text-slate-400">Litros</p>
                      <p className="mt-1 font-medium text-slate-900 dark:text-white">
                        {f.liters.toFixed(2)} L
                      </p>
                    </div>
                    <div className="app-panel-muted p-3">
                      <p className="text-slate-500 dark:text-slate-400">R$/L</p>
                      <p className="mt-1 font-medium text-slate-900 dark:text-white">
                        R$ {f.pricePerL.toFixed(2)}
                      </p>
                    </div>
                  </div>

                  <div className="mt-3 rounded-2xl border border-border bg-white/60 px-3 py-2 text-xs text-slate-600 dark:border-white/10 dark:bg-white/[0.03] dark:text-slate-300">
                    {f.stationName ? f.stationName : "Sem posto/observacao informado"}
                  </div>

                  {isAdmin ? (
                    <div className="mt-3 flex flex-wrap gap-2">
                      <ActionIconButton
                        action="edit"
                        onClick={() => openEditFueling(f)}
                      />
                      <ActionIconButton
                        action="delete"
                        onClick={() => openDeleteFueling(f)}
                      />
                    </div>
                  ) : null}
                </div>
              ))}
            </div>

            <div className="app-table-wrap hidden md:block">
            <table className="app-table">
              <thead>
                <tr>
                  <th>Data</th>
                  <th>Veiculo</th>
                  <th>Loja</th>
                  <th>KM</th>
                  <th>Litros</th>
                  <th>R$/L</th>
                  <th>Total</th>
                  <th>Responsavel</th>
                  <th>Posto / Obs.</th>
                  {isAdmin && (
                    <th className="text-right">Acoes</th>
                  )}
                </tr>
              </thead>
              <tbody>
                {filteredFuelings.map((f) => (
                  <tr key={f.id}>
                    <td>
                      {f.date
                        ? new Date(f.date).toLocaleString("pt-BR")
                        : "-"}
                    </td>
                    <td className="font-mono font-semibold text-slate-900 dark:text-white">
                      {f.vehiclePlate} · {f.vehicleModel}
                    </td>
                    <td>{f.storeId}</td>
                    <td>
                      {f.odometerKm} km
                    </td>
                    <td>
                      {f.liters.toFixed(2)} L
                    </td>
                    <td>
                      R$ {f.pricePerL.toFixed(2)}
                    </td>
                    <td className="font-semibold text-yellow-700 dark:text-yellow-200">
                      R$ {f.total.toFixed(2)}
                    </td>
                    <td>
                      {f.responsibleUserName}
                    </td>
                    <td>
                      {f.stationName ? f.stationName : "-"}
                    </td>
                    {isAdmin && (
                      <td>
                        <div className="flex flex-wrap justify-end gap-2">
                          <ActionIconButton
                            action="edit"
                            onClick={() => openEditFueling(f)}
                          />
                          <ActionIconButton
                            action="delete"
                            onClick={() => openDeleteFueling(f)}
                          />
                        </div>
                      </td>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          </>
        )}
        </div>
      </Card>
    </div>
  );
}


