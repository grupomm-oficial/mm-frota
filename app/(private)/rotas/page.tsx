"use client";

import { useEffect, useMemo, useState, Fragment } from "react";
import { db } from "@/lib/firebase";
import { useOperationLock } from "@/components/fleet/useOperationLock";
import { getMonthKeyFromIso, getRouteReferenceDate } from "@/lib/reporting";
import { startRoute, closeRoute, correctFleetRecord, deleteFleetRecord, updateRouteNotes, fleetErrorMessage } from "@/lib/fleet-operations";
import {
  collection,
  getDocs,
  query,
  where,
  orderBy,
  limit as queryLimit,
} from "firebase/firestore";
import { useAuth } from "@/context/AuthContext";
import { usePathname, useRouter } from "next/navigation";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { FleetEntryForm } from "@/components/fleet/FleetEntryForm";
import { RouteStartForm } from "@/components/fleet/RouteStartForm";
import { RouteClosingReview, formatRouteKm } from "@/components/fleet/RouteClosingReview";
import { buildRouteDistanceReview, parseClosingOdometer, type RouteDistanceReview } from "@/lib/route-closing-review";
import { RouteOriginField } from "@/components/ui/route-origin-field";
import { isRouteOrigin } from "@/lib/route-origins";
import { useOperationDialogs } from "@/components/ui/operation-dialogs";
import { Card } from "@/components/ui/card";
import { PageHeader } from "@/components/layout/PageHeader";
import { StatusBanner } from "@/components/layout/StatusBanner";
import {
  getNumberValue,
  getOptionalNumberValue,
  getOptionalStringValue,
  getStringArrayValue,
  getStringValue,
  toFirestoreRecord,
} from "@/lib/firestore-fields";
import {
  getDriverDocsForUserByStores,
  getRecordDocsForUserByVehicles,
  getVehicleDocsForUser,
} from "@/lib/firestore-access";
import {
  getCanonicalStoreOptions,
  normalizeStoreKey,
} from "@/lib/store-utils";
import {
  Route as RouteIcon,
  Activity,
  MapPin,
  Clock,
  Filter,
  Search,
  Info,
  MoreHorizontal,
  PencilLine,
  CheckCircle2,
  Gauge,
  History,
  XCircle,
} from "lucide-react";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

type RouteStatus = "em_andamento" | "finalizada" | "cancelada";

interface Vehicle {
  id: string;
  plate: string;
  model: string;
  storeId: string;
  currentKm?: number;
  status?: "disponivel" | "em_rota" | "manutencao";

  // modelo antigo
  responsibleUserId?: string;

  // modelo novo: vários responsáveis
  responsibleUserIds?: string[];
}

interface Driver {
  active: boolean;
  activeRouteId: string | null;
  id: string;
  name: string;
  storeId: string;
  responsibleUserId: string;
}

interface MaintenanceLock {
  vehicleId: string;
  status: "em_andamento" | "concluida";
}

interface RouteItem {
  id: string;
  vehicleId: string;
  vehiclePlate: string;
  vehicleModel: string;
  storeId?: string | null;
  driverId: string;
  driverName: string;
  origem?: string | null;
  destino?: string | null;
  startKm: number;
  endKm?: number | null;
  startAt?: string | null;
  endAt?: string | null;
  distanceKm?: number | null;
  status: RouteStatus;
  responsibleUserId: string;
  responsibleUserName?: string | null;
  observacoes?: string | null;

  createdAt?: string | null;
  createdById?: string | null;
  createdByName?: string | null;
  finishedAt?: string | null;
  finishedById?: string | null;
  finishedByName?: string | null;
  canceledAt?: string | null;
  canceledById?: string | null;
  canceledByName?: string | null;
  cancelReason?: string | null;
  updatedAt?: string | null;
  updatedById?: string | null;
  updatedByName?: string | null;
  editReason?: string | null;
}

function parseVehicle(id: string, value: unknown): Vehicle {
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
    responsibleUserIds: getStringArrayValue(data.responsibleUserIds),
  };
}

function parseDriver(id: string, value: unknown): Driver {
  const data = toFirestoreRecord(value);

  return {
    active: data.active === true,
    activeRouteId: getOptionalStringValue(data.activeRouteId),
    id,
    name: getStringValue(data.name),
    storeId: getStringValue(data.storeId),
    responsibleUserId: getStringValue(data.responsibleUserId),
  };
}

function parseRouteItem(id: string, value: unknown): RouteItem {
  const data = toFirestoreRecord(value);
  const rawStatus = getStringValue(data.status);

  return {
    id,
    vehicleId: getStringValue(data.vehicleId),
    vehiclePlate: getStringValue(data.vehiclePlate),
    vehicleModel: getStringValue(data.vehicleModel),
    storeId:
      getOptionalStringValue(data.storeId) ??
      getOptionalStringValue(data.vehicleStoreId),
    driverId: getStringValue(data.driverId),
    driverName: getStringValue(data.driverName),
    origem: getOptionalStringValue(data.origem),
    destino: getOptionalStringValue(data.destino),
    startKm: getNumberValue(data.startKm),
    endKm: getOptionalNumberValue(data.endKm),
    startAt: getOptionalStringValue(data.startAt),
    endAt: getOptionalStringValue(data.endAt),
    distanceKm: getOptionalNumberValue(data.distanceKm),
    status:
      rawStatus === "finalizada" || rawStatus === "cancelada"
        ? rawStatus
        : "em_andamento",
    responsibleUserId: getStringValue(data.responsibleUserId),
    responsibleUserName: getOptionalStringValue(data.responsibleUserName),
    observacoes: getOptionalStringValue(data.observacoes),
    createdAt:
      getOptionalStringValue(data.createdAt) ??
      getOptionalStringValue(data.startAt),
    createdById:
      getOptionalStringValue(data.createdById) ??
      getOptionalStringValue(data.responsibleUserId),
    createdByName:
      getOptionalStringValue(data.createdByName) ??
      getOptionalStringValue(data.responsibleUserName),
    finishedAt:
      getOptionalStringValue(data.finishedAt) ??
      getOptionalStringValue(data.endAt),
    finishedById: getOptionalStringValue(data.finishedById),
    finishedByName: getOptionalStringValue(data.finishedByName),
    canceledAt: getOptionalStringValue(data.canceledAt),
    canceledById: getOptionalStringValue(data.canceledById),
    canceledByName: getOptionalStringValue(data.canceledByName),
    cancelReason: getOptionalStringValue(data.cancelReason),
    updatedAt: getOptionalStringValue(data.updatedAt),
    updatedById: getOptionalStringValue(data.updatedById),
    updatedByName: getOptionalStringValue(data.updatedByName),
    editReason: getOptionalStringValue(data.editReason),
  };
}

function parseMaintenanceLock(value: unknown): MaintenanceLock {
  const data = toFirestoreRecord(value);

  return {
    vehicleId: getStringValue(data.vehicleId),
    status: data.status === "concluida" ? "concluida" : "em_andamento",
  };
}

function getRouteReferenceIso(route: RouteItem): string {
  return getRouteReferenceDate(route) || route.createdAt || "";
}

function formatRouteDateTime(value?: string | null) {
  if (!value) return "-";

  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "-";

  return date.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getHoursOpen(startAt?: string | null) {
  if (!startAt) return 0;

  const start = new Date(startAt);
  if (Number.isNaN(start.getTime())) return 0;

  return Math.max(0, (Date.now() - start.getTime()) / (1000 * 60 * 60));
}

function formatDurationHours(hours: number) {
  if (!Number.isFinite(hours) || hours <= 0) return "0h";

  if (hours < 1) {
    return `${Math.max(1, Math.round(hours * 60))}min`;
  }

  return `${hours.toFixed(1)}h`;
}

function normalizeScopeValue(value?: string | null) {
  return (value ?? "").trim().toLowerCase();
}

export default function RotasPage() {
  const { user } = useAuth();
  const router = useRouter();
  const { confirm, showSuccess, operationDialogs } = useOperationDialogs();
  const pathname = usePathname();
  const isHistoryPage = pathname.startsWith("/rotas/realizadas");

  const [vehicles, setVehicles] = useState<Vehicle[]>([]);
  const [drivers, setDrivers] = useState<Driver[]>([]);
  const [routes, setRoutes] = useState<RouteItem[]>([]);
  const [maintenanceLocks, setMaintenanceLocks] = useState<MaintenanceLock[]>([]);
  const [loading, setLoading] = useState(true);

  const [formOpen, setFormOpen] = useState(false);
  const { saving, beginSaving, endSaving } = useOperationLock();
  const [errorMsg, setErrorMsg] = useState("");
  const [successMsg, setSuccessMsg] = useState("");

  // form nova rota
  const [selectedVehicleId, setSelectedVehicleId] = useState("");
  const [selectedDriverId, setSelectedDriverId] = useState("");
  const [origem, setOrigem] = useState("");
  const [destino, setDestino] = useState("");
  const [startKmInput, setStartKmInput] = useState("");

  // finalizar rota
  const [finishingRoute, setFinishingRoute] = useState<RouteItem | null>(null);
  const [closingReview, setClosingReview] = useState<RouteDistanceReview | null>(null);
  const [endKmInput, setEndKmInput] = useState("");
  const [endDestinoInput, setEndDestinoInput] = useState("");
  const [obsInput, setObsInput] = useState("");

  // cancelar rota
  const [cancelingRoute, setCancelingRoute] = useState<RouteItem | null>(null);
  const [cancelReasonInput, setCancelReasonInput] = useState("");
  const [deletingRoute, setDeletingRoute] = useState<RouteItem | null>(null);

  // histórico / filtros
  const [historyStatusFilter, setHistoryStatusFilter] = useState<
    "todas" | "finalizada" | "cancelada"
  >("todas");
  const [historySearch, setHistorySearch] = useState("");
  const [historyStoreFilter, setHistoryStoreFilter] = useState("todas");
  const [historyDriverFilter, setHistoryDriverFilter] = useState("todos");
  const [historyMonth, setHistoryMonth] = useState<string>(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}`;
  });

  const [showOnlyMyRoutes, setShowOnlyMyRoutes] = useState(false);

  // edição/visualização de obs
  const [editingObsRouteId, setEditingObsRouteId] = useState<string | null>(null);
  const [obsDraft, setObsDraft] = useState("");

  // edição de rota (admin)
  const [editingRoute, setEditingRoute] = useState<RouteItem | null>(null);
  const [editDriverId, setEditDriverId] = useState("");
  const [editOrigemInput, setEditOrigemInput] = useState("");
  const [editDestinoInput, setEditDestinoInput] = useState("");
  const [editStartKmInput, setEditStartKmInput] = useState("");
  const [editEndKmInput, setEditEndKmInput] = useState("");
  const [editCancelReasonInput, setEditCancelReasonInput] = useState("");
  const [editObsInput, setEditObsInput] = useState("");
  const [editReasonInput, setEditReasonInput] = useState("");

  const isAdmin = user?.role === "admin";
  const userId = user?.id ?? "";

  // ref para área de ação (finalizar/cancelar)
  useEffect(() => {
    if (!user) {
      router.replace("/login");
      return;
    }
  }, [user, router]);

  useEffect(() => {
    async function loadData() {
      if (!user) return;

      try {
        setLoading(true);
        setErrorMsg("");

        const vehicleDocs = await getVehicleDocsForUser(db, user);
        let vList = vehicleDocs.map((snapshot) =>
          parseVehicle(snapshot.id, snapshot.data())
        );

        if (!isAdmin) {
          vList = vList.filter((v) => {
            const singleMatch = v.responsibleUserId === user.id;
            const multiMatch = v.responsibleUserIds?.includes(user.id) ?? false;
            return singleMatch || multiMatch;
          });
        }

        const allowedVehicleIds = new Set(vList.map((vehicle) => vehicle.id));

        const driversRequest = getDriverDocsForUserByStores(
          db,
          user,
          vList.map((vehicle) => vehicle.storeId)
        );

        const routesRequest = isAdmin
          ? isHistoryPage
            ? getDocs(
                query(collection(db, "routes"), orderBy("startAt", "desc"))
              ).then((snapshot) => snapshot.docs)
            : Promise.all([
                getDocs(
                  query(
                    collection(db, "routes"),
                    where("status", "==", "em_andamento")
                  )
                ),
                getDocs(
                  query(
                    collection(db, "routes"),
                    orderBy("startAt", "desc"),
                    queryLimit(100)
                  )
                ),
              ]).then(([activeRoutesSnap, recentRoutesSnap]) => {
                const docsById = new Map<
                  string,
                  (typeof activeRoutesSnap.docs)[number]
                >();

                activeRoutesSnap.docs.forEach((snapshot) => {
                  docsById.set(snapshot.id, snapshot);
                });
                recentRoutesSnap.docs.forEach((snapshot) => {
                  docsById.set(snapshot.id, snapshot);
                });

                return Array.from(docsById.values());
              })
          : getRecordDocsForUserByVehicles(
              db,
              "routes",
              user,
              Array.from(allowedVehicleIds)
            );

        const maintenancesRequest = isAdmin
          ? getDocs(collection(db, "maintenances")).then((snapshot) => snapshot.docs)
          : getRecordDocsForUserByVehicles(
              db,
              "maintenances",
              user,
              Array.from(allowedVehicleIds)
            );

        const [driverDocs, routeDocs, maintenanceDocs] = await Promise.all([
          driversRequest,
          routesRequest,
          maintenancesRequest,
        ]);

        const visibleStoreKeys = new Set(
          vList.map((vehicle) => normalizeScopeValue(vehicle.storeId)).filter(Boolean)
        );
        const dList = driverDocs
          .map((snapshot) => parseDriver(snapshot.id, snapshot.data()))
          .filter((driver) => {
            if (isAdmin) return true;

            const driverStoreKey = normalizeScopeValue(driver.storeId);
            return (
              driver.responsibleUserId === user.id ||
              visibleStoreKeys.has(driverStoreKey)
            );
          });

        let rList = routeDocs
          .map((snapshot) => parseRouteItem(snapshot.id, snapshot.data()))
          .sort((a, b) =>
            getRouteReferenceIso(b).localeCompare(getRouteReferenceIso(a))
          );

        if (!isAdmin) {
          const allowedVehicleIds = new Set(vList.map((v) => v.id));
          rList = rList.filter((r) => r.responsibleUserId === user.id || allowedVehicleIds.has(r.vehicleId));
        }

        let maintenanceList = maintenanceDocs.map((snapshot) =>
          parseMaintenanceLock(snapshot.data())
        );

        if (!isAdmin) {
          const allowedVehicleIds = new Set(vList.map((v) => v.id));
          maintenanceList = maintenanceList.filter((item) =>
            allowedVehicleIds.has(item.vehicleId)
          );
        }

        setVehicles(vList);
        setDrivers(dList);
        setRoutes(rList);
        setMaintenanceLocks(maintenanceList);
      } catch (error) {
        console.error("Erro ao carregar rotas:", error);
        setErrorMsg("Erro ao carregar dados de rotas. Tente novamente.");
      } finally {
        setLoading(false);
      }
    }

    loadData();
  }, [user, isAdmin, isHistoryPage]);

  function resetForm() {
    setSelectedVehicleId("");
    setSelectedDriverId("");
    setOrigem("");
    setDestino("");
    setStartKmInput("");
    setErrorMsg("");
    setSuccessMsg("");
  }

  function selectVehicle(id: string) {
    setSelectedVehicleId(id);
    setSelectedDriverId("");
    const vehicle = vehicles.find((item) => item.id === id);
    setStartKmInput(vehicle?.currentKm != null ? String(vehicle.currentKm) : "");
  }

  const rotasEmAndamento = useMemo(
    () => routes.filter((r) => r.status === "em_andamento"),
    [routes]
  );
  const busyDriverIds = useMemo(() => {
    const ids = new Set<string>();
    rotasEmAndamento.forEach((route) => {
      if (route.driverId) ids.add(route.driverId);
    });
    return ids;
  }, [rotasEmAndamento]);
  const rotasFinalizadas = useMemo(
    () => routes.filter((r) => r.status === "finalizada"),
    [routes]
  );
  const rotasCanceladas = useMemo(
    () => routes.filter((r) => r.status === "cancelada"),
    [routes]
  );
  const rotasLongasEmAndamento = useMemo(
    () => rotasEmAndamento.filter((route) => getHoursOpen(route.startAt) >= 8),
    [rotasEmAndamento]
  );

  const totalRotas = routes.length;
  const taxaCancelamento =
    totalRotas === 0 ? 0 : (rotasCanceladas.length / totalRotas) * 100;

  const totalKmRodado = useMemo(() => {
    return routes.reduce((acc, r) => {
      if (r.status === "cancelada") return acc;
      if (r.distanceKm != null) return acc + r.distanceKm;
      if (r.endKm != null) return acc + (r.endKm - r.startKm);
      return acc;
    }, 0);
  }, [routes]);

  const uniqueVehiclesCount = useMemo(() => {
    const setIds = new Set(
      routes.map((r) => r.vehicleId || `plate:${r.vehiclePlate}`)
    );
    return setIds.size;
  }, [routes]);

  const kmMedioFinalizado = useMemo(() => {
    if (rotasFinalizadas.length === 0) return 0;

    const totalDistance = rotasFinalizadas.reduce((acc, route) => {
      if (route.distanceKm != null) return acc + route.distanceKm;
      if (route.endKm != null) return acc + (route.endKm - route.startKm);
      return acc;
    }, 0);

    return totalDistance / rotasFinalizadas.length;
  }, [rotasFinalizadas]);

  const tempoMedioFinalizacao = useMemo(() => {
    const durations = rotasFinalizadas
      .map((route) => {
        if (!route.startAt || !route.endAt) return null;

        const start = new Date(route.startAt).getTime();
        const end = new Date(route.endAt).getTime();
        if (Number.isNaN(start) || Number.isNaN(end) || end < start) return null;

        return (end - start) / (1000 * 60 * 60);
      })
      .filter((value): value is number => value != null);

    if (durations.length === 0) return 0;

    return durations.reduce((sum, value) => sum + value, 0) / durations.length;
  }, [rotasFinalizadas]);

  const vehicleAvailabilitySummary = useMemo(() => {
    let disponivel = 0;
    let emRota = 0;
    let manutencao = 0;

    vehicles.forEach((v) => {
      if (v.status === "disponivel" || !v.status) disponivel += 1;
      else if (v.status === "em_rota") emRota += 1;
      else if (v.status === "manutencao") manutencao += 1;
    });

    const total = disponivel + emRota + manutencao;
    const ocupados = emRota + manutencao;
    const availablePercent = total ? Math.round((disponivel / total) * 100) : 0;

    return {
      disponivel,
      emRota,
      manutencao,
      ocupados,
      total,
      availablePercent,
    };
  }, [vehicles]);

  const availableVehiclesNow = useMemo(() => {
    return vehicles
      .filter((vehicle) => vehicle.status === "disponivel" || !vehicle.status)
      .sort((a, b) => {
        const storeCompare = (a.storeId || "").localeCompare(b.storeId || "");
        if (storeCompare !== 0) return storeCompare;
        return a.plate.localeCompare(b.plate);
      });
  }, [vehicles]);

  const historyRoutes = useMemo(
    () => routes.filter((r) => r.status !== "em_andamento"),
    [routes]
  );

  const storeOptions = useMemo(() => {
    return getCanonicalStoreOptions(historyRoutes.map((route) => route.storeId));
  }, [historyRoutes]);

  const driverOptions = useMemo(() => {
    const map = new Map<string, string>();
    historyRoutes.forEach((r) => {
      if (r.driverId) map.set(r.driverId, r.driverName);
    });
    return Array.from(map.entries()).sort((a, b) => a[1].localeCompare(b[1]));
  }, [historyRoutes]);

  const isOwner = (route: RouteItem) => route.responsibleUserId === userId;

  const userCanManageRoute = (route: RouteItem) => {
    if (!user) return false;
    if (user.role === "admin") return true;
    const vehicle = vehicles.find((v) => v.id === route.vehicleId);
    if (!vehicle) return false;

    const singleMatch = vehicle.responsibleUserId === user.id;
    const multiMatch = vehicle.responsibleUserIds?.includes(user.id) ?? false;

    return singleMatch || multiMatch;
  };

  const filteredActiveRoutes = rotasEmAndamento;

  const filteredHistoryRoutes = useMemo(() => {
    return historyRoutes
      .filter((r) => {
        if (showOnlyMyRoutes && r.responsibleUserId !== userId) {
          return false;
        }

        if (historyStatusFilter !== "todas" && r.status !== historyStatusFilter) {
          return false;
        }

        if (historyMonth) {
          const refDate = getRouteReferenceDate(r);
          const key = getMonthKeyFromIso(refDate);
          if (key !== historyMonth) return false;
        }

        if (
          historyStoreFilter !== "todas" &&
          normalizeStoreKey(r.storeId) !== historyStoreFilter
        ) {
          return false;
        }

        if (historyDriverFilter !== "todos" && r.driverId !== historyDriverFilter) {
          return false;
        }

        if (historySearch.trim()) {
          const term = historySearch.toLowerCase();
          const composed =
            [
              r.vehiclePlate,
              r.vehicleModel,
              r.driverName,
              r.origem || "",
              r.destino || "",
              r.storeId || "",
              r.observacoes || "",
            ]
              .join(" ")
              .toLowerCase() || "";

          if (!composed.includes(term)) return false;
        }

        return true;
      })
      .sort((a, b) =>
        getRouteReferenceIso(b).localeCompare(getRouteReferenceIso(a))
      );
  }, [
    historyRoutes,
    historyStatusFilter,
    historyMonth,
    historyStoreFilter,
    historyDriverFilter,
    historySearch,
    showOnlyMyRoutes,
    userId,
  ]);

  const latestHistoryRoutes = useMemo(() => {
    return [...historyRoutes]
      .sort((a, b) =>
        getRouteReferenceIso(b).localeCompare(getRouteReferenceIso(a))
      )
      .slice(0, 5);
  }, [historyRoutes]);

  const displayedHistoryRoutes = isHistoryPage
    ? filteredHistoryRoutes
    : latestHistoryRoutes;

  const selectedVehicle = useMemo(
    () => vehicles.find((vehicle) => vehicle.id === selectedVehicleId) ?? null,
    [vehicles, selectedVehicleId]
  );

  const availableVehiclesForRoute = useMemo(
    () =>
      vehicles.filter(
        (vehicle) =>
          vehicle.status !== "em_rota" &&
          vehicle.status !== "manutencao" &&
          !maintenanceLocks.some(
            (maintenance) =>
              maintenance.vehicleId === vehicle.id &&
              maintenance.status === "em_andamento"
          )
      ).sort((a, b) => {
        const storeCompare = (a.storeId || "").localeCompare(b.storeId || "");
        if (storeCompare !== 0) return storeCompare;
        return a.plate.localeCompare(b.plate);
      }),
    [maintenanceLocks, vehicles]
  );

  const availableDriversForRoute = useMemo(
    () =>
      drivers
        .filter((driver) => driver.active && !driver.activeRouteId && !busyDriverIds.has(driver.id))
        .filter((driver) =>
          selectedVehicle?.storeId
            ? normalizeScopeValue(driver.storeId) === normalizeScopeValue(selectedVehicle.storeId)
            : true
        )
        .sort((a, b) => a.name.localeCompare(b.name, "pt-BR")),
    [busyDriverIds, drivers, selectedVehicle]
  );

  const availableDriversForEditing = useMemo(() => {
    if (!editingRoute) return drivers;

    const sameStoreDrivers = drivers.filter(
      (driver) =>
        driver.id === editingRoute.driverId || !editingRoute.storeId ||
        normalizeScopeValue(driver.storeId) === normalizeScopeValue(editingRoute.storeId)
    );

    const candidates = editingRoute.status === "em_andamento"
      ? sameStoreDrivers.filter((driver) => driver.id === editingRoute.driverId || (driver.active && !driver.activeRouteId && !busyDriverIds.has(driver.id)))
      : sameStoreDrivers;
    return candidates;
  }, [drivers, editingRoute, busyDriverIds]);

  if (!user) return null;

  async function handleCriarRota(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!user) return;

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      if (!selectedVehicleId || !selectedDriverId) {
        setErrorMsg("Selecione veículo e motorista.");
        return;
      }

      const vehicle = vehicles.find((v) => v.id === selectedVehicleId);
      if (!vehicle) {
        setErrorMsg("Veículo inválido.");
        return;
      }

      if (!vehicle.storeId) {
        setErrorMsg("Este veiculo nao possui loja vinculada. Ajuste o cadastro antes de iniciar a rota.");
        return;
      }

      const vehicleInOpenMaintenance = maintenanceLocks.some(
        (maintenance) =>
          maintenance.vehicleId === vehicle.id &&
          maintenance.status === "em_andamento"
      );

      if (
        vehicle.status === "em_rota" ||
        vehicle.status === "manutencao" ||
        vehicleInOpenMaintenance
      ) {
        setErrorMsg(
          "Este veículo está em rota ou manutenção. Escolha outro veículo."
        );
        return;
      }

      const driver = drivers.find((d) => d.id === selectedDriverId);
      if (!driver || !driver.active || driver.activeRouteId) {
        setErrorMsg("Motorista inválido.");
        return;
      }

      if (!driver.storeId) {
        setErrorMsg("Este motorista nao possui loja vinculada. Ajuste o cadastro antes de iniciar a rota.");
        return;
      }

      if (normalizeScopeValue(driver.storeId) !== normalizeScopeValue(vehicle.storeId)) {
        setErrorMsg("Veiculo e motorista precisam pertencer a mesma loja para iniciar a rota.");
        return;
      }

      if (busyDriverIds.has(driver.id)) {
        setErrorMsg("Este motorista já está em rota. Escolha outro motorista.");
        return;
      }

      const startKmNumber = startKmInput.trim()
        ? Number(startKmInput.replace(",", "."))
        : vehicle.currentKm ?? 0;

      if (!Number.isFinite(startKmNumber) || startKmNumber < 0) {
        setErrorMsg("Informe um KM inicial valido.");
        return;
      }

      if (vehicle.currentKm != null && startKmNumber < vehicle.currentKm) {
        setErrorMsg(
          `O KM inicial nao pode ser menor que ${vehicle.currentKm} km.`
        );
        return;
      }

      const nowIso = new Date().toISOString();
      if (!isRouteOrigin(origem)) {
        setErrorMsg("Selecione a origem: Entrega, Cobrança, Venda, Mídia ou Outros.");
        return;
      }
      const nextOrigem = origem;
      const nextDestino = destino.trim() || null;

      const newRouteData = {
        vehicleId: vehicle.id,
        vehiclePlate: vehicle.plate,
        vehicleModel: vehicle.model,
        storeId: vehicle.storeId,
        driverId: driver.id,
        driverName: driver.name,
        origem: nextOrigem,
        destino: nextDestino,
        startKm: startKmNumber,
        startAt: nowIso,
        status: "em_andamento" as RouteStatus,
        responsibleUserId: user.id,
        responsibleUserName: user.name,
        endKm: null as number | null,
        endAt: null as string | null,
        distanceKm: null as number | null,
        observacoes: null as string | null,
        createdAt: nowIso,
        createdById: user.id,
        createdByName: user.name,
      };

      const created = await startRoute(db, user, newRouteData);

      const routeForState = parseRouteItem(created.id, created);

      setRoutes((prev) => [routeForState, ...prev]);
      setDrivers((prev) => prev.map((d) => d.id === routeForState.driverId ? { ...d, activeRouteId: routeForState.id } : d));

      setVehicles((prev) =>
        prev.map((v) =>
          v.id === vehicle.id
            ? { ...v, status: "em_rota", currentKm: startKmNumber }
            : v
        )
      );

      resetForm();
      setFormOpen(false);
      setSuccessMsg("Rota iniciada com sucesso.");
      showSuccess({ title: "Rota iniciada!", description: "A saída foi registrada e o veículo está em rota.", details: [
        { label: "Veículo", value: vehicle.plate + " · " + vehicle.model },
        { label: "Motorista", value: driver.name }, { label: "Origem", value: nextOrigem },
        { label: "Destino", value: nextDestino || "Não informado" },
        { label: "KM inicial", value: startKmNumber.toLocaleString("pt-BR") + " km" },
      ] });
    } catch (error) {
      console.error("Erro ao iniciar rota:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao iniciar rota. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  function abrirFinalizarRota(route: RouteItem) {
    setFormOpen(false);
    fecharEdicaoRota();
    setClosingReview(null);
    setFinishingRoute(route);
    setCancelingRoute(null);
    setEndKmInput(route.endKm != null ? String(route.endKm) : "");
    setEndDestinoInput(route.destino ?? "");
    setObsInput(route.observacoes ?? "");
    setErrorMsg("");
    setSuccessMsg("");
  }

  function handleFinalizarRota(e: React.FormEvent) {
    e.preventDefault();
    if (saving || !finishingRoute || !user) return;
    setErrorMsg("");
    setSuccessMsg("");
    if (!userCanManageRoute(finishingRoute)) {
      setErrorMsg("Você não tem permissão para finalizar esta rota.");
      return;
    }
    const endKmNumber = parseClosingOdometer(endKmInput);
    if (endKmNumber === null) {
      setErrorMsg("Informe o KM final sem separador de milhares. Ex.: 45230 ou 45230,5.");
      return;
    }
    try {
      setClosingReview(buildRouteDistanceReview(finishingRoute, routes, endKmNumber, endDestinoInput.trim() || null, obsInput.trim() || null));
    } catch (error) {
      setErrorMsg(error instanceof Error ? error.message : "Confira a quilometragem.");
    }
  }

  async function confirmarFinalizacaoRota() {
    if (saving || !finishingRoute || !closingReview || !user || closingReview.routeId !== finishingRoute.id) return;
    if (!userCanManageRoute(finishingRoute)) {
      setErrorMsg("Você não tem permissão para finalizar esta rota.");
      return;
    }
    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      const { endKm: endKmNumber, distanceKm: distance, destination: nextDestino, notes: nextObs } = closingReview;
      const nowIso = new Date().toISOString();
      await closeRoute(db, user, finishingRoute.id, {
        status: "finalizada", endKm: endKmNumber, destino: nextDestino, observacoes: nextObs,
        reviewedRoute: { startKm: closingReview.startKm, vehicleId: finishingRoute.vehicleId, driverId: finishingRoute.driverId, origem: finishingRoute.origem ?? null },
      });
      setDrivers((prev) => prev.map((d) => d.activeRouteId === finishingRoute.id ? { ...d, activeRouteId: null } : d));

      if (finishingRoute.vehicleId) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === finishingRoute.vehicleId
              ? { ...v, currentKm: endKmNumber, status: "disponivel" }
              : v
          )
        );
      }

      setRoutes((prev) =>
        prev.map((r) =>
          r.id === finishingRoute.id
            ? {
                ...r,
                endKm: endKmNumber,
                endAt: nowIso,
                distanceKm: distance,
                status: "finalizada",
                destino: nextDestino,
                observacoes: nextObs,
                finishedAt: nowIso,
                finishedById: user.id,
                finishedByName: user.name,
              }
            : r
        )
      );

      setSuccessMsg("Rota finalizada com sucesso!");
      showSuccess({ title: "Rota concluída!", description: "O veículo está disponível para uma nova saída. A rota já está no histórico.", details: [
        { label: "Veículo", value: finishingRoute.vehiclePlate }, { label: "Motorista", value: finishingRoute.driverName },
        { label: "Distância percorrida", value: distance.toLocaleString("pt-BR") + " km" },
        { label: "KM final", value: endKmNumber.toLocaleString("pt-BR") + " km" },
      ], action: { label: "Ver histórico", onClick: () => router.push("/rotas/realizadas") } });
      setClosingReview(null); setFinishingRoute(null);
      setEndKmInput("");
      setEndDestinoInput("");
      setObsInput("");
    } catch (error) {
      console.error("Erro ao finalizar rota:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao finalizar rota. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  function abrirCancelarRota(route: RouteItem) {
    setFormOpen(false);
    fecharEdicaoRota();
    setCancelingRoute(route);
    setClosingReview(null); setFinishingRoute(null);
    setCancelReasonInput("");
    setErrorMsg("");
    setSuccessMsg("");
  }

  async function handleConfirmarCancelamento(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!cancelingRoute || !user) return;

    if (!userCanManageRoute(cancelingRoute)) {
      setErrorMsg(
        "Apenas responsáveis pelo veículo ou quem iniciou a rota podem cancelá-la."
      );
      return;
    }

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      const nextCancelReason = cancelReasonInput.trim();
      if (!nextCancelReason) {
        setErrorMsg("Informe o motivo do cancelamento para registrar a ocorrencia.");
        return;
      }

      const nowIso = new Date().toISOString();

      const preservedKm = await closeRoute(db, user, cancelingRoute.id, {
        status: "cancelada", cancelReason: nextCancelReason,
      });
      setDrivers((prev) => prev.map((d) => d.activeRouteId === cancelingRoute.id ? { ...d, activeRouteId: null } : d));

      if (cancelingRoute.vehicleId) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === cancelingRoute.vehicleId
              ? { ...v, status: "disponivel", currentKm: preservedKm }
              : v
          )
        );
      }

      setRoutes((prev) =>
        prev.map((r) =>
          r.id === cancelingRoute.id
            ? {
                ...r,
                status: "cancelada",
                canceledAt: nowIso,
                canceledById: user.id,
                canceledByName: user.name,
                cancelReason: nextCancelReason,
              }
            : r
        )
      );

      setSuccessMsg("Rota cancelada com sucesso!");
      showSuccess({ title: "Cancelamento registrado", description: "O motivo foi salvo no histórico e o veículo está disponível.", details: [
        { label: "Veículo", value: cancelingRoute.vehiclePlate }, { label: "Motivo", value: nextCancelReason },
      ] });
      setCancelingRoute(null);
      setCancelReasonInput("");
    } catch (error) {
      console.error("Erro ao cancelar rota:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao cancelar rota. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  function abrirExcluirRota(route: RouteItem) {
    if (!isAdmin) return;
    setDeletingRoute(route);
    setErrorMsg("");
    setSuccessMsg("");
  }

  async function handleExcluirRota() {
    if (!isAdmin || !deletingRoute) return;

    const route = deletingRoute;

    if (!beginSaving()) return;
    try {
      await deleteFleetRecord(db, user!, "routes", route.id);
      setRoutes((prev) => prev.filter((r) => r.id !== route.id));
      setDrivers((prev) => prev.map((d) => d.activeRouteId === route.id ? { ...d, activeRouteId: null } : d));

      if (route.status === "em_andamento" && route.vehicleId) {
        setVehicles((prev) =>
          prev.map((v) =>
            v.id === route.vehicleId ? { ...v, status: "disponivel" } : v
          )
        );
      }

      setDeletingRoute(null);
      setSuccessMsg("Rota excluida com sucesso!");
    } catch (error) {
      console.error("Erro ao excluir rota:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao excluir rota. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  function abrirObsRoute(route: RouteItem) {
    setEditingObsRouteId(route.id);
    setObsDraft(route.observacoes ?? "");
    setErrorMsg("");
    setSuccessMsg("");
  }

  function fecharObsRoute() {
    setEditingObsRouteId(null);
    setObsDraft("");
  }

  async function handleSalvarObs(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!editingObsRouteId || !user) return;

    const route = routes.find((r) => r.id === editingObsRouteId);
    if (!route) return;

    if (!userCanManageRoute(route)) {
      fecharObsRoute();
      return;
    }

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      const nowIso = new Date().toISOString();

      await updateRouteNotes(db, user, route.id, route.observacoes ?? null, {
        observacoes: obsDraft || null,
        updatedObsAt: nowIso,
        updatedObsById: user.id,
        updatedObsByName: user.name,
      });

      setRoutes((prev) =>
        prev.map((r) =>
          r.id === route.id ? { ...r, observacoes: obsDraft || null } : r
        )
      );

      setSuccessMsg("Observações atualizadas com sucesso!");
      fecharObsRoute();
    } catch (error) {
      console.error("Erro ao salvar observações:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao salvar observações. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  async function handleApagarObs(route: RouteItem) {
    if (saving) return;
    if (!user || !userCanManageRoute(route)) return;

    const confirmed = await confirm({
      title: "Apagar observações?", tone: "danger", confirmLabel: "Apagar observações",
      description: "O texto das observações será removido. Os outros dados da rota serão preservados.",
      details: [{ label: "Veículo", value: route.vehiclePlate }, { label: "Motorista", value: route.driverName }],
    });
    if (!confirmed) return;

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      const nowIso = new Date().toISOString();

      await updateRouteNotes(db, user, route.id, route.observacoes ?? null, {
        observacoes: null,
        updatedObsAt: nowIso,
        updatedObsById: user.id,
        updatedObsByName: user.name,
      });

      setRoutes((prev) =>
        prev.map((item) =>
          item.id === route.id ? { ...item, observacoes: null } : item
        )
      );

      if (editingObsRouteId === route.id) {
        fecharObsRoute();
      }

      setSuccessMsg("Observacoes apagadas com sucesso!");
    } catch (error) {
      console.error("Erro ao apagar observacoes:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao apagar observacoes. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  function fecharEdicaoRota() {
    setEditingRoute(null);
    setEditDriverId("");
    setEditOrigemInput("");
    setEditDestinoInput("");
    setEditStartKmInput("");
    setEditEndKmInput("");
    setEditCancelReasonInput("");
    setEditObsInput("");
    setEditReasonInput("");
  }

  function abrirEditarRota(route: RouteItem) {
    if (!isAdmin) return;

    setFormOpen(false);
    setClosingReview(null); setFinishingRoute(null);
    setCancelingRoute(null);
    fecharObsRoute();
    setErrorMsg("");
    setSuccessMsg("");
    setEditingRoute(route);
    setEditDriverId(route.driverId);
    setEditOrigemInput(route.origem ?? "");
    setEditDestinoInput(route.destino ?? "");
    setEditStartKmInput(String(route.startKm ?? ""));
    setEditEndKmInput(route.endKm != null ? String(route.endKm) : "");
    setEditCancelReasonInput(route.cancelReason ?? "");
    setEditObsInput(route.observacoes ?? "");
    setEditReasonInput("");
  }

  function renderHistoryRouteActions(route: RouteItem, canEditObs: boolean) {
    if (!isAdmin && !canEditObs) return null;

    return (
      <DropdownMenu>
        <DropdownMenuTrigger asChild>
          <Button
            type="button"
            size="icon"
            variant="outline"
            className="h-9 w-9 rounded-xl"
            aria-label={`Acoes da rota ${route.vehiclePlate}`}
          >
            <MoreHorizontal className="h-4 w-4" />
          </Button>
        </DropdownMenuTrigger>
        <DropdownMenuContent align="end" className="w-56 rounded-2xl">
          {isAdmin ? (
            <DropdownMenuItem onSelect={() => abrirEditarRota(route)}>
              <PencilLine className="h-4 w-4" />
              Editar informacoes
            </DropdownMenuItem>
          ) : null}

          {canEditObs ? (
            <DropdownMenuItem onSelect={() => abrirObsRoute(route)}>
              <Info className="h-4 w-4" />
              Editar observacoes
            </DropdownMenuItem>
          ) : null}

          {canEditObs && route.observacoes ? (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => handleApagarObs(route)}
            >
              <XCircle className="h-4 w-4" />
              Apagar observacoes
            </DropdownMenuItem>
          ) : null}

          {isAdmin ? (
            <DropdownMenuItem
              variant="destructive"
              onSelect={() => abrirExcluirRota(route)}
            >
              <XCircle className="h-4 w-4" />
              Excluir rota
            </DropdownMenuItem>
          ) : null}
        </DropdownMenuContent>
      </DropdownMenu>
    );
  }

  async function handleSalvarEdicaoRota(e: React.FormEvent) {
    e.preventDefault();
    if (saving) return;
    if (!editingRoute || !user || !isAdmin) return;

    if (!beginSaving()) return;
    try {
      setErrorMsg("");
      setSuccessMsg("");

      const selectedDriver = drivers.find((driver) => driver.id === editDriverId);
      if (!selectedDriver) {
        setErrorMsg("Selecione um motorista valido para a rota.");
        return;
      }

      const routeVehicle = vehicles.find((vehicle) => vehicle.id === editingRoute.vehicleId);
      const referenceStoreId = editingRoute.status === "em_andamento"
        ? routeVehicle?.storeId || editingRoute.storeId || ""
        : editingRoute.storeId || routeVehicle?.storeId || "";

      if (!referenceStoreId) {
        setErrorMsg("A rota nao possui uma loja operacional definida para validacao.");
        return;
      }

      if (!selectedDriver.storeId) {
        setErrorMsg("O motorista selecionado nao possui loja vinculada.");
        return;
      }

      if ((editingRoute.status === "em_andamento" || selectedDriver.id !== editingRoute.driverId) && normalizeScopeValue(selectedDriver.storeId) !== normalizeScopeValue(referenceStoreId)) {
        setErrorMsg("O motorista precisa pertencer a mesma loja do veiculo da rota.");
        return;
      }

      const driverBusyInAnotherRoute = routes.some(
        (route) =>
          route.id !== editingRoute.id &&
          route.status === "em_andamento" &&
          route.driverId === selectedDriver.id
      );

      if (editingRoute.status === "em_andamento" && driverBusyInAnotherRoute) {
        setErrorMsg("Esse motorista ja esta em outra rota em andamento.");
        return;
      }

      const startKmNumber = Number(editStartKmInput.replace(",", "."));
      if (!Number.isFinite(startKmNumber) || startKmNumber < 0) {
        setErrorMsg("Informe um KM inicial valido.");
        return;
      }

      let endKmNumber: number | null = editingRoute.endKm ?? null;
      if (editingRoute.status === "finalizada") {
        if (!editEndKmInput.trim()) {
          setErrorMsg("Informe o KM final da rota finalizada.");
          return;
        }

        endKmNumber = Number(editEndKmInput.replace(",", "."));
        if (!Number.isFinite(endKmNumber)) {
          setErrorMsg("Informe um KM final valido.");
          return;
        }

        if (endKmNumber < startKmNumber) {
          setErrorMsg("O KM final nao pode ser menor que o KM inicial.");
          return;
        }
      } else if (editingRoute.status === "cancelada" && !editCancelReasonInput.trim()) {
        setErrorMsg("Informe o motivo do cancelamento para manter a rota auditavel.");
        return;
      }

      const nextOrigem = editOrigemInput.trim() || null;
      const nextDestino = editDestinoInput.trim() || null;
      const nextCancelReason =
        editingRoute.status === "cancelada"
          ? editCancelReasonInput.trim() || null
          : editingRoute.cancelReason ?? null;
      const nextObs = editObsInput.trim() || null;
      const nextEditReason = editReasonInput.trim() || null;

      if (!nextEditReason) {
        setErrorMsg("Informe o motivo da alteracao para manter a auditoria da rota.");
        return;
      }

      const nextDistance =
        editingRoute.status === "finalizada" && endKmNumber != null
          ? endKmNumber - startKmNumber
          : editingRoute.distanceKm ?? null;

      const hasChanges =
        selectedDriver.id !== editingRoute.driverId ||
        nextOrigem !== (editingRoute.origem ?? null) ||
        nextDestino !== (editingRoute.destino ?? null) ||
        startKmNumber !== editingRoute.startKm ||
        endKmNumber !== (editingRoute.endKm ?? null) ||
        nextCancelReason !== (editingRoute.cancelReason ?? null) ||
        nextObs !== (editingRoute.observacoes ?? null);

      if (!hasChanges) {
        setErrorMsg("Faça alguma alteracao antes de salvar a rota.");
        return;
      }

      const confirmed = await confirm({
        title: "Salvar ajustes da rota?", confirmLabel: "Confirmar ajustes",
        description: "Confira as alterações. O motivo ficará registrado no histórico de auditoria.",
        details: [
          { label: "Veículo", value: editingRoute.vehiclePlate },
          { label: "Motorista", value: selectedDriver.name },
          { label: "Origem", value: nextOrigem || "Não informada" },
          { label: "Motivo do ajuste", value: nextEditReason },
        ],
      });

      if (!confirmed) {
        return;
      }

      const nowIso = new Date().toISOString();
      const nextVehicleKm = await correctFleetRecord(db, user, "routes", editingRoute.id,
        { ...editingRoute }, {
          driverId: selectedDriver.id, driverName: selectedDriver.name,
          origem: nextOrigem, destino: nextDestino, startKm: startKmNumber,
          endKm: endKmNumber, distanceKm: nextDistance, cancelReason: nextCancelReason,
          observacoes: nextObs, updatedAt: nowIso, updatedById: user.id,
          updatedByName: user.name, editReason: nextEditReason,
        });
      if (editingRoute.status === "em_andamento" && editingRoute.driverId !== selectedDriver.id) {
        setDrivers((prev) => prev.map((d) => d.id === selectedDriver.id
          ? { ...d, activeRouteId: editingRoute.id }
          : d.activeRouteId === editingRoute.id ? { ...d, activeRouteId: null } : d));
      }
      const shouldSyncVehicleKm = true;

      setRoutes((prev) =>
        prev.map((route) =>
          route.id === editingRoute.id
            ? {
                ...route,
                driverId: selectedDriver.id,
                driverName: selectedDriver.name,
                origem: nextOrigem,
                destino: nextDestino,
                startKm: startKmNumber,
                endKm: endKmNumber,
                distanceKm: nextDistance,
                cancelReason: nextCancelReason,
                observacoes: nextObs,
                updatedAt: nowIso,
                updatedById: user.id,
                updatedByName: user.name,
                editReason: editReasonInput.trim() || null,
              }
            : route
        )
      );

      if (shouldSyncVehicleKm && nextVehicleKm != null && editingRoute.vehicleId) {
        setVehicles((prev) =>
          prev.map((vehicle) =>
            vehicle.id === editingRoute.vehicleId
              ? { ...vehicle, currentKm: nextVehicleKm }
              : vehicle
          )
        );
      }

      fecharEdicaoRota();
      setSuccessMsg("Rota atualizada com sucesso.");
    } catch (error) {
      console.error("Erro ao editar rota:", error);
      setErrorMsg(fleetErrorMessage(error, "Erro ao atualizar rota. Tente novamente."));
    } finally {
      endSaving();
    }
  }

  const fechamentoHistoricoPanel = (
    <Card className="app-panel min-w-0 gap-0 overflow-hidden py-0">
      <div className="border-b border-border px-5 py-5">
        <div className="flex items-center gap-3">
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-yellow-400/15 dark:bg-yellow-300/10">
            <History className="h-5 w-5 text-yellow-600 dark:text-yellow-200" />
          </div>
          <div className="min-w-0">
            <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
              Fechamento e historico
            </h2>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              Indicadores de volume e encerramento da operacao.
            </p>
          </div>
        </div>
      </div>

      <div className="space-y-4 p-4 md:p-5">
        <div className="grid gap-3 sm:grid-cols-2 2xl:grid-cols-4">
          <div className="app-panel-muted p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              KM rodado
            </p>
            <p className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
              {totalKmRodado.toFixed(1)} km
            </p>
          </div>
          <div className="app-panel-muted p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              Tempo medio
            </p>
            <p className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
              {formatDurationHours(tempoMedioFinalizacao)}
            </p>
          </div>
          <div className="app-panel-muted p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              Finalizadas
            </p>
            <p className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
              {rotasFinalizadas.length}
            </p>
          </div>
          <div className="app-panel-muted p-4">
            <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
              Veiculos que rodaram
            </p>
            <p className="mt-2 text-xl font-semibold text-slate-950 dark:text-white">
              {uniqueVehiclesCount}
            </p>
          </div>
        </div>

        {rotasLongasEmAndamento.length > 0 ? (
          <div className="rounded-2xl border border-yellow-300/60 bg-yellow-400/10 p-4 dark:border-yellow-300/20 dark:bg-yellow-300/10">
            <div className="flex items-center gap-2">
              <CheckCircle2 className="h-4 w-4 text-yellow-700 dark:text-yellow-200" />
              <p className="text-sm font-semibold text-slate-950 dark:text-white">
                Pontos que pedem atencao
              </p>
            </div>
            <div className="mt-3 grid gap-2 md:grid-cols-3">
              {rotasLongasEmAndamento.slice(0, 3).map((route) => (
                <div
                  key={route.id}
                  className="min-w-0 break-words rounded-xl border border-yellow-300/40 bg-white/70 px-3 py-2 text-sm text-slate-700 dark:border-yellow-300/15 dark:bg-black/30 dark:text-slate-200"
                >
                  <span className="font-mono">{route.vehiclePlate}</span> ·{" "}
                  {route.driverName} · {formatDurationHours(getHoursOpen(route.startAt))}
                </div>
              ))}
            </div>
          </div>
        ) : (
          <div className="app-panel-muted rounded-2xl p-4 text-sm text-slate-500 dark:text-slate-400">
            Nenhuma rota longa no momento. A operacao esta dentro do esperado.
          </div>
        )}
      </div>
    </Card>
  );

  const fleetAvailabilityPanel = (
    <Card className="app-panel gap-0 overflow-hidden py-0">
      <div className="border-b border-border px-5 py-5">
        <div className="flex items-center justify-between gap-3">
          <div className="flex min-w-0 items-center gap-3">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-emerald-500/10 dark:bg-emerald-400/10">
              <Gauge className="h-5 w-5 text-emerald-600 dark:text-emerald-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                Disponibilidade da frota
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                A barra reduz conforme os veiculos entram em uso.
              </p>
            </div>
          </div>

          <span className="shrink-0 rounded-full border border-emerald-200 bg-emerald-50 px-3 py-1 text-[11px] font-semibold text-emerald-700 dark:border-emerald-400/20 dark:bg-emerald-500/10 dark:text-emerald-200">
            {vehicleAvailabilitySummary.availablePercent}% disponivel
          </span>
        </div>
      </div>

      <div className="space-y-5 p-4 md:p-5">
        {vehicleAvailabilitySummary.total === 0 ? (
          <div className="app-panel-muted rounded-2xl p-4 text-sm text-slate-500 dark:text-slate-400">
            Nenhum veiculo cadastrado para calcular a disponibilidade.
          </div>
        ) : (
          <>
            <div className="space-y-2">
              <div className="flex items-end justify-between gap-3">
                <div>
                  <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                    Frota disponivel
                  </p>
                  <p className="mt-1 text-2xl font-semibold tracking-tight text-slate-950 dark:text-white">
                    {vehicleAvailabilitySummary.disponivel} de{" "}
                    {vehicleAvailabilitySummary.total}
                  </p>
                </div>
                <p className="text-right text-xs text-slate-500 dark:text-slate-400">
                  {vehicleAvailabilitySummary.ocupados} em uso
                </p>
              </div>

              <div
                className="relative h-5 overflow-hidden rounded-full border border-slate-200 bg-slate-100 dark:border-white/10 dark:bg-white/[0.06]"
                aria-label={`Disponibilidade da frota ${vehicleAvailabilitySummary.availablePercent}%`}
              >
                <div
                  className="relative h-full overflow-hidden rounded-full bg-[linear-gradient(90deg,#22c55e,#84cc16,#facc15)] shadow-[0_0_24px_rgba(34,197,94,0.24)] transition-[width] duration-700 ease-out"
                  style={{
                    width: `${vehicleAvailabilitySummary.availablePercent}%`,
                  }}
                >
                  <div className="fleet-progress-shine pointer-events-none absolute inset-y-0 -left-1/2 w-1/2 bg-[linear-gradient(90deg,transparent,rgba(255,255,255,0.42),transparent)] opacity-70" />
                </div>
              </div>
            </div>

            <div className="grid gap-3 sm:grid-cols-3">
              <div className="app-panel-muted p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                  Livres
                </p>
                <p className="mt-1 text-lg font-semibold text-emerald-700 dark:text-emerald-200">
                  {vehicleAvailabilitySummary.disponivel}
                </p>
              </div>
              <div className="app-panel-muted p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                  Em rota
                </p>
                <p className="mt-1 text-lg font-semibold text-blue-700 dark:text-blue-200">
                  {vehicleAvailabilitySummary.emRota}
                </p>
              </div>
              <div className="app-panel-muted p-3">
                <p className="text-[10px] font-semibold uppercase tracking-[0.16em] text-slate-500 dark:text-slate-400">
                  Manutencao
                </p>
                <p className="mt-1 text-lg font-semibold text-yellow-700 dark:text-yellow-200">
                  {vehicleAvailabilitySummary.manutencao}
                </p>
              </div>
            </div>
          </>
        )}
      </div>
    </Card>
  );

  return (
    <div className="app-page">
      {operationDialogs}
      {/* Cabeçalho */}
      <PageHeader
        eyebrow={isHistoryPage ? "Histórico operacional" : "Operação em campo"}
        title={isHistoryPage ? "Histórico de rotas" : "Rotas da frota"}
        description={
          isHistoryPage
            ? "Consulte rotas finalizadas, canceladas e editadas com filtros dedicados para auditoria e acompanhamento."
            : "Inicie uma saída, acompanhe as rotas em andamento e registre o retorno."
        }
        icon={RouteIcon}
        badges={
          <>
            <span className="app-chip">
              <span className="h-2 w-2 rounded-full bg-yellow-300" />
              {isHistoryPage
                ? `${totalRotas} rotas no historico`
                : `${latestHistoryRoutes.length} recentes`}
            </span>
            <span className="app-chip border-blue-300/20 bg-blue-400/10 text-blue-700 dark:text-blue-100">
              <span className="h-2 w-2 rounded-full bg-blue-300" />
              {rotasEmAndamento.length} em andamento
            </span>
            <span className="app-chip">
              <span className="h-2 w-2 rounded-full bg-red-400" />
              {rotasLongasEmAndamento.length} longa(s)
            </span>
          </>
        }
        actions={
          isHistoryPage ? (
            <Button variant="outline" onClick={() => router.push("/rotas")}>
              Abrir operacao
            </Button>
          ) : (
            <>
              <Button
                onClick={() => {
                  resetForm();
                  setClosingReview(null); setFinishingRoute(null);
                  setCancelingRoute(null);
                  fecharEdicaoRota();
                  setFormOpen(true);
                }}
              >
                + Nova rota
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={() => router.push("/rotas/realizadas")}
              >
                Ver todas as rotas
              </Button>
            </>
          )
        }
      />

      {/* Resumo + Formulário */}
      {errorMsg ? <StatusBanner tone="error">{errorMsg}</StatusBanner> : null}
      {successMsg ? <StatusBanner tone="success">{successMsg}</StatusBanner> : null}

      {!isHistoryPage ? fleetAvailabilityPanel : null}

      {isHistoryPage ? fechamentoHistoricoPanel : null}

      {!isHistoryPage ? (
        <>
      <div className="hidden grid grid-cols-1 gap-4">
        {/* Resumo em cards */}
        <div className="hidden space-y-4">
          <Card className="app-panel gap-0 overflow-hidden py-0">
            <div className="border-b border-border px-5 py-5">
              <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-700 dark:text-yellow-200">
                Resumo operacional
              </p>
              <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                Indicadores principais da operacao
              </h2>
              <p className="mt-1 text-sm text-slate-500 dark:text-slate-400">
                Leitura mais executiva para saber volume, ritmo de fechamento e pontos de atencao.
              </p>
            </div>

            <div className="grid grid-cols-1 gap-3 p-4 md:grid-cols-2 2xl:grid-cols-4 md:p-5">
              <div className="app-panel-muted p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                    Em andamento
                  </p>
                  <Activity className="h-4 w-4 text-blue-600 dark:text-blue-300" />
                </div>
                <p className="mt-3 text-2xl font-semibold text-slate-950 dark:text-white">
                  {rotasEmAndamento.length}
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {rotasEmAndamento.length} rota(s) em acompanhamento agora.
                </p>
              </div>

              <div className="app-panel-muted p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                    Rotas longas
                  </p>
                  <Clock className="h-4 w-4 text-yellow-600 dark:text-yellow-300" />
                </div>
                <p className="mt-3 text-2xl font-semibold text-slate-950 dark:text-white">
                  {rotasLongasEmAndamento.length}
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Abertas ha mais de 8 horas.
                </p>
              </div>

              <div className="app-panel-muted p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                    KM medio
                  </p>
                  <Gauge className="h-4 w-4 text-blue-600 dark:text-blue-300" />
                </div>
                <p className="mt-3 text-2xl font-semibold text-slate-950 dark:text-white">
                  {kmMedioFinalizado.toFixed(1)} km
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  Media por rota finalizada no historico atual.
                </p>
              </div>

              <div className="app-panel-muted p-4">
                <div className="flex items-center justify-between gap-3">
                  <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                    Taxa cancelamento
                  </p>
                  <XCircle className="h-4 w-4 text-red-500 dark:text-red-300" />
                </div>
                <p className="mt-3 text-2xl font-semibold text-slate-950 dark:text-white">
                  {taxaCancelamento.toFixed(1)}%
                </p>
                <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                  {rotasCanceladas.length} cancelada(s) em {totalRotas} rotas.
                </p>
              </div>
            </div>
          </Card>

          <Card className="hidden">
            <div className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-4 gap-3">
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  Total de rotas
                </p>
                <p className="text-2xl font-bold text-yellow-400">{totalRotas}</p>
              </div>
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  Em andamento
                </p>
                <p className="text-2xl font-bold text-sky-400">
                  {rotasEmAndamento.length}
                </p>
              </div>
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  Finalizadas
                </p>
                <p className="text-2xl font-bold text-green-400">
                  {rotasFinalizadas.length}
                </p>
              </div>
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  Canceladas
                </p>
                <p className="text-2xl font-bold text-red-400">
                  {rotasCanceladas.length}
                </p>
              </div>
            </div>

            <div className="grid grid-cols-1 md:grid-cols-2 gap-3 mt-3">
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  KM rodado (somado)
                </p>
                <p className="text-2xl font-bold text-amber-700 dark:text-yellow-300">
                  {totalKmRodado.toFixed(1)} km
                </p>
              </div>
              <div className="rounded-lg bg-neutral-900 border border-neutral-700 p-3">
                <p className="text-[11px] text-gray-400 uppercase tracking-wide">
                  Veículos que rodaram
                </p>
                <p className="text-2xl font-bold text-gray-100">
                  {uniqueVehiclesCount}
                </p>
              </div>
            </div>
          </Card>
        </div>

        {/* Formulário de nova rota no topo direito */}
        <div className="space-y-4">
          {formOpen && !finishingRoute && !cancelingRoute && (
            <Card className="app-panel gap-0 overflow-hidden py-0">
              <div className="flex items-center justify-between border-b border-border px-5 py-5">
                <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                  Nova rota
                </h2>
                <span className="text-[11px] text-slate-500 dark:text-slate-400">
                  Preencha os dados e inicie a rota
                </span>
              </div>

              <RouteStartForm
            vehicles={availableVehiclesForRoute} drivers={availableDriversForRoute}
            vehicleId={selectedVehicleId} driverId={selectedDriverId}
            origin={origem} destination={destino} startKm={startKmInput}
            onVehicleChange={selectVehicle} onDriverChange={setSelectedDriverId}
            onOriginChange={setOrigem} onDestinationChange={setDestino}
            onStartKmChange={setStartKmInput} onSubmit={handleCriarRota}
            onCancel={() => { setFormOpen(false); resetForm(); setErrorMsg(""); }}
            saving={saving} error={errorMsg}
          />
            </Card>
          )}

          {!formOpen && !finishingRoute && !cancelingRoute && (
            <Card className="app-panel gap-0 overflow-hidden py-0">
              <div className="border-b border-border px-5 py-5">
                <p className="text-[11px] font-semibold uppercase tracking-[0.18em] text-blue-700 dark:text-yellow-200">
                  Acesso rapido
                </p>
                <h2 className="mt-1 text-lg font-semibold text-slate-950 dark:text-white">
                  Abra o formulario apenas quando precisar registrar uma nova saida
                </h2>
              </div>

              <div className="space-y-4 p-4 md:p-5">
                <div className="app-panel-muted p-4">
                  <p className="text-sm text-slate-600 dark:text-slate-300">
                    Use esta lateral como area de acao principal. O restante da tela fica dedicado ao acompanhamento das rotas ativas e ao historico.
                  </p>
                </div>

                <Button
                  onClick={() => {
                    resetForm();
                    setClosingReview(null); setFinishingRoute(null);
                    setCancelingRoute(null);
                    fecharEdicaoRota();
                    setFormOpen(true);
                  }}
                >
                  Abrir formulario de rota
                </Button>
              </div>
            </Card>
          )}
        </div>
      </div>

      {/* Rotas em andamento + Gráfico de status */}
      <div className="grid grid-cols-1 gap-4 2xl:grid-cols-[minmax(0,1.4fr)_minmax(0,1.2fr)]">
        {/* Esquerda: rotas em andamento */}
        <div className="space-y-4">
          <Card className="app-panel p-4 md:p-5">
            <div className="mb-4 flex items-center justify-between">
              <div className="flex items-center gap-2">
                <div className="rounded-full bg-yellow-500/10 p-2">
                  <Activity className="h-4 w-4 text-yellow-500 dark:text-yellow-300" />
                </div>
                <p className="text-sm font-semibold text-slate-950 dark:text-white">
                  Rotas em andamento
                </p>
              </div>
              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                {filteredActiveRoutes.length} rota(s)
              </span>
            </div>

            {loading ? (
              <div className="space-y-3">
                {Array.from({ length: 3 }).map((_, index) => (
                  <div
                    key={index}
                    className="app-skeleton-block h-[132px] rounded-[24px]"
                  />
                ))}
              </div>
            ) : filteredActiveRoutes.length === 0 ? (
              <p className="text-sm text-slate-500 dark:text-slate-400">
                Nenhuma rota em andamento no momento.
              </p>
            ) : (
              <div className="space-y-3">
                {filteredActiveRoutes.map((r) => {
                  const owner = isOwner(r);
                  const canManage = userCanManageRoute(r);
                  const canUseMenu = canManage || isAdmin;

                  return (
                    <div
                      key={r.id}
                      className="grid gap-4 rounded-[24px] border border-slate-200 bg-white/86 p-4 shadow-[0_12px_28px_rgba(15,23,42,0.04)] transition hover:border-blue-200 hover:bg-blue-50/35 dark:border-white/10 dark:bg-white/[0.04] dark:hover:border-yellow-400/20 dark:hover:bg-yellow-400/[0.03] 2xl:grid-cols-[minmax(0,1fr)_176px]"
                    >
                      <div className="min-w-0 space-y-3">
                        <div className="flex flex-col gap-2 sm:flex-row sm:items-start sm:justify-between">
                          <div className="min-w-0">
                            <p className="truncate text-sm font-semibold text-slate-950 dark:text-white">
                              <span className="font-mono">{r.vehiclePlate}</span> ·{" "}
                              {r.vehicleModel}
                            </p>
                            <p className="mt-1 truncate text-xs text-slate-500 dark:text-slate-400">
                              Motorista:{" "}
                              <span className="font-medium text-slate-700 dark:text-slate-200">
                                {r.driverName || "-"}
                              </span>
                            </p>
                          </div>

                          <div className="flex shrink-0 flex-wrap gap-2">
                            {owner ? (
                              <span className="rounded-full border border-yellow-300/70 bg-yellow-400/15 px-2.5 py-1 text-[11px] font-semibold text-yellow-700 dark:border-yellow-300/20 dark:bg-yellow-300/10 dark:text-yellow-200">
                                Minha rota
                              </span>
                            ) : null}
                            {r.storeId ? (
                              <span className="rounded-full border border-blue-200 bg-blue-50 px-2.5 py-1 text-[11px] font-medium text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200">
                                {r.storeId}
                              </span>
                            ) : null}
                          </div>
                        </div>

                        <div className="grid gap-2 text-xs text-slate-500 dark:text-slate-400 sm:grid-cols-3">
                          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-white/10 dark:bg-black/10">
                            <span className="flex items-center gap-1.5">
                              <Clock className="h-3.5 w-3.5 text-blue-600 dark:text-blue-300" />
                              {r.startAt
                                ? new Date(r.startAt).toLocaleTimeString("pt-BR", {
                                    hour: "2-digit",
                                    minute: "2-digit",
                                  })
                                : "-"}
                            </span>
                          </div>
                          <div className="rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-white/10 dark:bg-black/10">
                            <span className="font-mono text-slate-700 dark:text-slate-200">
                              {r.startKm} km
                            </span>
                          </div>
                          <div className="min-w-0 rounded-2xl border border-slate-200 bg-slate-50/80 px-3 py-2 dark:border-white/10 dark:bg-black/10">
                            <span className="flex min-w-0 items-center gap-1.5">
                              <MapPin className="h-3.5 w-3.5 shrink-0 text-yellow-600 dark:text-yellow-300" />
                              <span className="truncate">
                                {(r.origem || "-") + " -> " + (r.destino || "-")}
                              </span>
                            </span>
                          </div>
                        </div>
                      </div>

                      <div className="flex h-full flex-row items-stretch gap-2 2xl:flex-col 2xl:justify-center">
                        <Button
                          type="button"
                          size="sm"
                          disabled={!canManage}
                          className="h-10 flex-1 bg-emerald-600 text-white hover:bg-emerald-500 lg:flex-none"
                          onClick={() => abrirFinalizarRota(r)}
                        >
                          Finalizar
                        </Button>

                        <DropdownMenu>
                          <DropdownMenuTrigger asChild>
                            <Button
                              type="button"
                              size="icon"
                              variant="outline"
                              disabled={!canUseMenu}
                              className="h-10 w-12 shrink-0 border-slate-200 bg-white text-slate-700 hover:bg-blue-50 dark:border-white/10 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:bg-yellow-400/10 2xl:w-full"
                              aria-label={`Mais acoes da rota ${r.vehiclePlate}`}
                            >
                              <MoreHorizontal className="h-4 w-4" />
                            </Button>
                          </DropdownMenuTrigger>
                          <DropdownMenuContent align="end" className="w-44 rounded-2xl">
                            {isAdmin ? (
                              <DropdownMenuItem onSelect={() => abrirEditarRota(r)}>
                                <PencilLine className="h-4 w-4" />
                                Editar
                              </DropdownMenuItem>
                            ) : null}
                            {canManage ? (
                              <DropdownMenuItem
                                variant="destructive"
                                onSelect={() => abrirCancelarRota(r)}
                              >
                                <XCircle className="h-4 w-4" />
                                Cancelar
                              </DropdownMenuItem>
                            ) : null}
                          </DropdownMenuContent>
                        </DropdownMenu>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </Card>

        </div>

        {/* Direita: veiculos disponiveis */}
        <div className="space-y-4">
          <div className="space-y-4">
          <Card className="app-panel gap-0 overflow-hidden py-0">
            <div className="border-b border-border px-5 py-5">
              <div className="flex items-center justify-between gap-3">
                <div className="flex items-center gap-3">
                  <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-blue-500/10 dark:bg-blue-500/15">
                    <Gauge className="h-5 w-5 text-blue-600 dark:text-blue-300" />
                  </div>
                  <div>
                    <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                      Veiculos disponiveis agora
                    </h2>
                    <p className="text-sm text-slate-500 dark:text-slate-400">
                      Leitura rapida dos veiculos prontos para nova saida.
                    </p>
                  </div>
                </div>

                <span className="rounded-full border border-blue-200 bg-blue-50 px-3 py-1 text-[11px] font-medium text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200">
                  {availableVehiclesNow.length} livre(s)
                </span>
              </div>
            </div>

            <div className="space-y-4 p-4 md:p-5">
              {availableVehiclesNow.length === 0 ? (
                <div className="app-panel-muted rounded-2xl p-4 text-sm text-slate-500 dark:text-slate-400">
                  Nenhum veiculo disponivel no momento. Todos estao em rota ou em manutencao.
                </div>
              ) : (
                <>
                  <div className="space-y-3">
                    {availableVehiclesNow.slice(0, 5).map((vehicle) => (
                      <div
                        key={vehicle.id}
                        className="rounded-2xl border border-border bg-white/80 px-4 py-3 dark:border-white/10 dark:bg-white/[0.04]"
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0">
                            <p className="text-sm font-semibold text-slate-950 dark:text-white">
                              <span className="font-mono">{vehicle.plate}</span> · {vehicle.model}
                            </p>
                            <div className="mt-2 flex flex-wrap items-center gap-3 text-xs text-slate-500 dark:text-slate-400">
                              <span className="inline-flex items-center gap-1">
                                <MapPin className="h-3.5 w-3.5 text-yellow-500 dark:text-yellow-300" />
                                {vehicle.storeId || "Loja nao informada"}
                              </span>
                              <span className="inline-flex items-center gap-1">
                                <Gauge className="h-3.5 w-3.5 text-blue-600 dark:text-blue-300" />
                                {vehicle.currentKm != null ? `${vehicle.currentKm} km` : "KM nao informado"}
                              </span>
                            </div>
                          </div>

                          <span className="shrink-0 rounded-full border border-yellow-300/70 bg-yellow-400/15 px-2.5 py-1 text-[11px] font-medium text-yellow-700 dark:border-yellow-300/20 dark:bg-yellow-300/10 dark:text-yellow-200">
                            Pronto para saida
                          </span>
                        </div>
                      </div>
                    ))}
                  </div>

                  {availableVehiclesNow.length > 5 ? (
                    <div className="app-panel-muted rounded-2xl px-4 py-3 text-xs text-slate-500 dark:text-slate-400">
                      Mostrando 5 de {availableVehiclesNow.length} veiculos disponiveis no momento.
                    </div>
                  ) : null}
                </>
              )}
            </div>
          </Card>

          </div>
        </div>
      </div>

      {/* ÁREA DESTACADA PARA FINALIZAR / CANCELAR ROTA */}

        </>
      ) : null}

      <Dialog
        open={formOpen}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) {
            setFormOpen(false);
            resetForm();
            setErrorMsg("");
          }
        }}
      >
        <DialogContent showCloseButton={!saving} className="fleet-record-dialog overflow-hidden p-0 sm:max-w-2xl">
          <div className="flex max-h-[90dvh] flex-col">
          <DialogHeader className="shrink-0 border-b border-border px-6 py-5">
            <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
              <RouteIcon className="h-5 w-5 text-blue-600 dark:text-yellow-200" />
              Nova rota
            </DialogTitle>
            <DialogDescription>
              Selecione o veículo, o motorista e a finalidade da saída.
            </DialogDescription>
          </DialogHeader>

          <RouteStartForm
            vehicles={availableVehiclesForRoute} drivers={availableDriversForRoute}
            vehicleId={selectedVehicleId} driverId={selectedDriverId}
            origin={origem} destination={destino} startKm={startKmInput}
            onVehicleChange={selectVehicle} onDriverChange={setSelectedDriverId}
            onOriginChange={setOrigem} onDestinationChange={setDestino}
            onStartKmChange={setStartKmInput} onSubmit={handleCriarRota}
            onCancel={() => { setFormOpen(false); resetForm(); setErrorMsg(""); }}
            saving={saving} error={errorMsg}
          />
                  </div>
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!finishingRoute}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) {
            setClosingReview(null); setFinishingRoute(null);
            setEndKmInput("");
            setEndDestinoInput("");
            setObsInput("");
            setErrorMsg("");
          }
        }}
      >
        <DialogContent showCloseButton={!saving} className="fleet-close-dialog sm:max-w-xl">
          {closingReview && finishingRoute ? (
            <RouteClosingReview review={closingReview} vehicle={finishingRoute.vehiclePlate + " · " + finishingRoute.vehicleModel} driver={finishingRoute.driverName} origin={finishingRoute.origem} saving={saving} error={errorMsg} onBack={() => { setErrorMsg(""); setClosingReview(null); }} onConfirm={confirmarFinalizacaoRota} />
          ) : <>
          <DialogHeader>
            <p className="fleet-review-step"><span>1 de 2</span> Dados do retorno</p>
            <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
              <CheckCircle2 className="h-5 w-5 text-yellow-600 dark:text-yellow-200" />
              Finalizar rota
            </DialogTitle>
            <DialogDescription>
              Informe o KM final e o destino. Você poderá revisar os valores antes de salvar.
            </DialogDescription>
          </DialogHeader>

          {finishingRoute ? (
            <FleetEntryForm padded={false}
              sections={[{ title: "Encerramento da rota", fields: [
                { name: "endKm", label: "KM final", required: true, inputMode: "decimal", value: endKmInput, onChange: setEndKmInput, placeholder: "Informe a leitura do hodômetro", hint: "Digite sem pontos de milhar. Ex.: 45230 ou 45230,5." },
                { name: "destination", label: "Destino final", value: endDestinoInput, onChange: setEndDestinoInput, placeholder: "Local de chegada" },
                { name: "notes", label: "Observações", type: "textarea", value: obsInput, onChange: setObsInput, placeholder: "Ocorrências e detalhes do retorno" },
              ] }]}
              summary={[
                { label: "Veículo", value: finishingRoute.vehiclePlate + " · " + finishingRoute.vehicleModel },
                { label: "Motorista", value: finishingRoute.driverName },
                { label: "KM inicial", value: finishingRoute.startKm.toLocaleString("pt-BR") + " km" },
                { label: "Distância calculada", value: parseClosingOdometer(endKmInput) !== null && parseClosingOdometer(endKmInput)! >= finishingRoute.startKm ? formatRouteKm(parseClosingOdometer(endKmInput)! - finishingRoute.startKm) : "Informe um KM final válido" },
              ]}
              note="Ao concluir, a rota vai para o histórico e o veículo fica disponível para uma nova saída."
              error={errorMsg} saving={saving} submitLabel="Revisar finalização" cancelLabel="Voltar"
              onSubmit={handleFinalizarRota} onCancel={() => { setClosingReview(null); setFinishingRoute(null); setEndKmInput(""); setEndDestinoInput(""); setObsInput(""); setErrorMsg(""); }}
            />
          ) : null}
          </>}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!cancelingRoute}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) {
            setCancelingRoute(null);
            setCancelReasonInput("");
            setErrorMsg("");
          }
        }}
      >
        <DialogContent showCloseButton={!saving} className="max-w-xl border-blue-100 bg-white dark:border-yellow-400/10 dark:bg-[#08080a]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
              <XCircle className="h-5 w-5 text-red-500 dark:text-red-300" />
              Cancelar rota
            </DialogTitle>
            <DialogDescription>
              Use o cancelamento apenas quando a rota nao deve entrar como concluida no historico.
            </DialogDescription>
          </DialogHeader>

          {cancelingRoute ? (
            <FleetEntryForm padded={false}
              sections={[{ title: "Cancelamento da rota", fields: [
                { name: "reason", label: "Motivo do cancelamento", type: "textarea", required: true, value: cancelReasonInput, onChange: setCancelReasonInput, placeholder: "Descreva por que a saída será cancelada", hint: "O motivo ficará registrado no histórico da rota." },
              ] }]}
              summary={[
                { label: "Veículo", value: cancelingRoute.vehiclePlate + " · " + cancelingRoute.vehicleModel },
                { label: "Motorista", value: cancelingRoute.driverName },
                { label: "Saída registrada", value: formatRouteDateTime(cancelingRoute.startAt) },
              ]}
              error={errorMsg} saving={saving} submitLabel="Confirmar cancelamento" submitVariant="destructive" cancelLabel="Voltar"
              onSubmit={handleConfirmarCancelamento} onCancel={() => { setCancelingRoute(null); setCancelReasonInput(""); setErrorMsg(""); }}
            />
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!deletingRoute}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) {
            setDeletingRoute(null);
            setErrorMsg("");
          }
        }}
      >
        <DialogContent showCloseButton={!saving} className="max-w-lg border-blue-100 bg-white dark:border-yellow-400/10 dark:bg-[#08080a]">
          <DialogHeader>
            <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
              <XCircle className="h-5 w-5 text-red-500 dark:text-red-300" />
              Excluir rota
            </DialogTitle>
            <DialogDescription>
              Esta acao remove a rota do historico. Use apenas quando o registro estiver incorreto.
            </DialogDescription>
          </DialogHeader>

          {deletingRoute ? (
            <div className="space-y-4">
              <div className="app-panel-muted p-4">
                <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                  Rota selecionada
                </p>
                <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                  {deletingRoute.vehiclePlate} · {deletingRoute.vehicleModel}
                </p>
                <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                  {deletingRoute.driverName || "Motorista nao informado"} · {formatRouteDateTime(deletingRoute.startAt)}
                </p>
              </div>

              <DialogFooter>
                <Button type="button" variant="outline" onClick={() => setDeletingRoute(null)} disabled={saving}>
                  Cancelar
                </Button>
                <Button
                  type="button"
                  variant="destructive"
                  disabled={saving}
                  onClick={handleExcluirRota}
                >
                  {saving ? "Excluindo..." : "Excluir"}
                </Button>
              </DialogFooter>
            </div>
          ) : null}
        </DialogContent>
      </Dialog>

      <Dialog
        open={!!editingRoute}
        onOpenChange={(open) => {
          if (saving) return;
          if (!open) fecharEdicaoRota();
        }}
      >
        <DialogContent showCloseButton={!saving} className="fleet-record-dialog max-h-[calc(100vh-2rem)] sm:max-w-2xl overflow-hidden border-blue-100 bg-white p-0 dark:border-yellow-400/10 dark:bg-[#08080a]">
          <div className="flex max-h-[calc(100vh-2rem)] flex-col">
            <DialogHeader className="shrink-0 border-b border-border px-6 py-5">
              <DialogTitle className="flex items-center gap-2 text-slate-950 dark:text-white">
                <PencilLine className="h-5 w-5 text-blue-600 dark:text-yellow-200" />
                Editar rota
              </DialogTitle>
              <DialogDescription>
                Ajuste dados da rota para correção operacional sem alterar o fluxo de encerramento.
              </DialogDescription>
            </DialogHeader>

            {editingRoute ? (
              <form onSubmit={handleSalvarEdicaoRota} className="flex min-h-0 flex-1 flex-col">
                <div className="flex-1 space-y-4 overflow-y-auto px-6 py-5">
                  <div className="grid gap-3 md:grid-cols-2">
                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Veiculo
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                        {editingRoute.vehiclePlate} · {editingRoute.vehicleModel}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        {editingRoute.storeId || "Loja nao informada"}
                      </p>
                    </div>

                    <div className="app-panel-muted p-4">
                      <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                        Status
                      </p>
                      <p className="mt-2 text-sm font-semibold text-slate-950 dark:text-white">
                        {editingRoute.status === "em_andamento"
                          ? "Em andamento"
                          : editingRoute.status === "cancelada"
                            ? "Cancelada"
                            : "Finalizada"}
                      </p>
                      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                        Inicio: {formatRouteDateTime(editingRoute.startAt)}
                      </p>
                    </div>
                  </div>

                  <div className="grid gap-3 md:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Motorista
                      </label>
                      <select
                        className="app-select"
                        value={editDriverId}
                        onChange={(e) => setEditDriverId(e.target.value)}
                      >
                        <option value="">Selecione um motorista...</option>
                        {availableDriversForEditing.map((driver) => (
                          <option key={driver.id} value={driver.id}>
                            {driver.name} ({driver.storeId})
                          </option>
                        ))}
                      </select>
                    </div>

                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        KM inicial
                      </label>
                      <Input
                        value={editStartKmInput}
                        onChange={(e) => setEditStartKmInput(e.target.value)}
                        placeholder="KM inicial"
                      />
                    </div>

                    <RouteOriginField value={editOrigemInput} onChange={setEditOrigemInput} />

                    <div>
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Destino
                      </label>
                      <Input
                        value={editDestinoInput}
                        onChange={(e) => setEditDestinoInput(e.target.value)}
                        placeholder="Destino da rota"
                      />
                    </div>

                    {editingRoute.status === "finalizada" ? (
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                          KM final
                        </label>
                        <Input
                          value={editEndKmInput}
                          onChange={(e) => setEditEndKmInput(e.target.value)}
                          placeholder="KM final"
                        />
                        <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                          Distancia recalculada automaticamente ao salvar.
                        </p>
                      </div>
                    ) : null}

                    {editingRoute.status === "cancelada" ? (
                      <div className="md:col-span-2">
                        <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                          Motivo do cancelamento
                        </label>
                        <textarea
                          value={editCancelReasonInput}
                          onChange={(e) => setEditCancelReasonInput(e.target.value)}
                          placeholder="Explique por que esta rota foi cancelada."
                          className="app-textarea min-h-[90px]"
                        />
                      </div>
                    ) : null}

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Motivo da alteracao
                      </label>
                      <textarea
                        value={editReasonInput}
                        onChange={(e) => setEditReasonInput(e.target.value)}
                        placeholder="Explique por que este ajuste administrativo esta sendo feito."
                        className="app-textarea min-h-[90px]"
                      />
                      <p className="mt-2 text-xs text-slate-500 dark:text-slate-400">
                        Este motivo sera salvo junto com a auditoria da edicao.
                      </p>
                    </div>

                    {editingRoute.status === "finalizada" ? (
                      <div className="md:col-span-2">
                        <div className="app-panel-muted p-4">
                          <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                            Distancia final
                          </p>
                          <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
                            Distancia recalculada automaticamente ao salvar.
                          </p>
                        </div>
                      </div>
                    ) : null}

                    <div className="md:col-span-2">
                      <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                        Observacoes
                      </label>
                      <textarea
                        value={editObsInput}
                        onChange={(e) => setEditObsInput(e.target.value)}
                        placeholder="Registre ajustes, ocorrencias ou detalhes importantes da rota."
                        className="app-textarea min-h-[110px]"
                      />
                    </div>

                    {editingRoute.updatedAt ? (
                      <div className="md:col-span-2 app-panel-muted p-4">
                        <p className="text-[11px] uppercase tracking-[0.18em] text-slate-500 dark:text-slate-400">
                          Ultima alteracao
                        </p>
                        <p className="mt-2 text-sm text-slate-700 dark:text-slate-200">
                          {editingRoute.updatedByName || "Admin"} em {formatRouteDateTime(editingRoute.updatedAt)}
                        </p>
                        {editingRoute.editReason ? (
                          <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
                            Motivo anterior: {editingRoute.editReason}
                          </p>
                        ) : null}
                      </div>
                    ) : null}
                  </div>
                </div>

                <DialogFooter className="shrink-0 border-t border-border bg-white px-6 py-4 dark:bg-[#08080a]">
                  <Button type="button" variant="outline" onClick={fecharEdicaoRota} disabled={saving}>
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

      {/* Histórico de rotas */}
      <Card className="app-panel min-w-0 gap-0 overflow-hidden py-0">
        <div className="border-b border-border px-5 py-5">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-yellow-400/15 dark:bg-yellow-300/10">
              <History className="h-5 w-5 text-yellow-600 dark:text-yellow-200" />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-slate-950 dark:text-white">
                {isHistoryPage ? "Historico de rotas" : "Ultimas 5 rotas"}
              </h2>
              <p className="text-sm text-slate-500 dark:text-slate-400">
                {isHistoryPage
                  ? "Consulte encerramentos, cancelamentos e ajustes administrativos."
                  : "A tela de operacao mostra apenas os registros mais recentes."}
              </p>
            </div>
          </div>
        </div>

        <div className="min-w-0 space-y-4 p-4 md:p-5">
        <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
          <div className="min-w-0">
            <h3 className="text-base font-semibold text-slate-950 dark:text-white">
              {isHistoryPage ? "Historico de rotas" : "Rotas recentes"}
            </h3>
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isHistoryPage
                ? "Veja o historico completo com filtros por mes, status e motorista."
                : "Apenas as ultimas 5 rotas encerradas ou canceladas ficam aqui."}
            </p>
          </div>

          <Button
            type="button"
            variant="outline"
            className="w-full md:w-auto"
            onClick={() => router.push(isHistoryPage ? "/rotas" : "/rotas/realizadas")}
          >
            {isHistoryPage ? "Voltar para rotas" : "Ver todas as rotas"}
          </Button>
        </div>

        {isHistoryPage && (
        <div className="grid min-w-0 gap-3 sm:grid-cols-2 lg:grid-cols-4 2xl:grid-cols-6">
          <div className="min-w-0 sm:col-span-2 lg:col-span-4 2xl:col-span-2">
            <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
              Buscar por veículo, motorista, origem, destino, loja ou observações
            </label>
            <div className="relative">
              <Input
                placeholder="Ex: ABC1D23, João, Cedral, Destack..."
                value={historySearch}
                onChange={(e) => setHistorySearch(e.target.value)}
                className="app-field pr-9 text-sm"
              />
              <Search className="absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-slate-400" />
            </div>
          </div>

          <div className="contents">
            <div className="min-w-0">
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Mês de referência
              </label>
              <Input
                type="month"
                value={historyMonth}
                onChange={(e) => setHistoryMonth(e.target.value)}
                className="app-field text-xs"
              />
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Status
              </label>
              <div className="relative">
                <Filter className="pointer-events-none absolute left-3 top-1/2 hidden h-4 w-4 -translate-y-1/2 text-slate-400 md:block" />
                <select
                  className="app-select text-xs md:pl-9"
                  value={historyStatusFilter}
                  onChange={(e) =>
                    setHistoryStatusFilter(
                      e.target.value as "todas" | "finalizada" | "cancelada"
                    )
                  }
                >
                  <option value="todas">Todas</option>
                  <option value="finalizada">Finalizadas</option>
                  <option value="cancelada">Canceladas</option>
                </select>
              </div>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Loja
              </label>
              <select
                className="app-select text-xs"
                value={historyStoreFilter}
                onChange={(e) => setHistoryStoreFilter(e.target.value)}
              >
                <option value="todas">Todas</option>
                {storeOptions.map((store) => (
                  <option key={store.key} value={store.key}>
                    {store.label}
                  </option>
                ))}
              </select>
            </div>

            <div className="min-w-0">
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Motorista
              </label>
              <select
                className="app-select text-xs"
                value={historyDriverFilter}
                onChange={(e) => setHistoryDriverFilter(e.target.value)}
              >
                <option value="todos">Todos</option>
                {driverOptions.map(([id, name]) => (
                  <option key={id} value={id}>
                    {name}
                  </option>
                ))}
              </select>
            </div>

            {/* Filtro Minhas rotas */}
            <div className="min-w-0 sm:col-span-2 lg:col-span-4 2xl:col-span-2">
              <label className="mb-1 block text-xs text-slate-500 dark:text-slate-400">
                Responsável
              </label>
              <button
                type="button"
                onClick={() => setShowOnlyMyRoutes((prev) => !prev)}
                className={`min-h-11 w-full rounded-2xl border px-3 py-2.5 text-xs font-medium transition ${
                  showOnlyMyRoutes
                    ? "border-yellow-300 bg-yellow-400 text-black"
                    : "border-border bg-white text-slate-700 hover:bg-blue-50 dark:bg-slate-950/60 dark:text-slate-100 dark:hover:bg-yellow-400/10"
                }`}
              >
                {showOnlyMyRoutes ? "Mostrando só minhas rotas" : "Ver todas as rotas"}
              </button>
            </div>
          </div>
        </div>
        )}

        <div className="mt-2 min-w-0">
          <h2 className="mb-2 flex items-center gap-2 text-sm font-semibold text-slate-950 dark:text-white">
            {isHistoryPage ? "Historico filtrado" : "Ultimas rotas realizadas"}
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              ({displayedHistoryRoutes.length} registro(s))
            </span>
          </h2>

        {loading ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">Carregando rotas...</p>
          ) : displayedHistoryRoutes.length === 0 ? (
            <p className="text-sm text-slate-500 dark:text-slate-400">
              {isHistoryPage
                ? "Nenhuma rota encontrada com os filtros atuais."
                : "Nenhuma rota recente registrada."}
            </p>
          ) : (
            <>
            <div className="space-y-3 xl:hidden">
              {displayedHistoryRoutes.map((r) => {
                const distancia =
                  r.status === "cancelada"
                    ? null
                    : r.distanceKm != null
                    ? r.distanceKm
                    : r.endKm != null
                    ? r.endKm - r.startKm
                    : null;

                const isObsEditing = editingObsRouteId === r.id;
                const canEditObs = userCanManageRoute(r);

                return (
                  <div
                    key={`${r.id}-mobile`}
                    className="min-w-0 rounded-2xl border border-slate-200 bg-white/80 p-4 shadow-sm shadow-slate-200/50 dark:border-white/10 dark:bg-[#050505]"
                  >
                    <div className="flex items-start justify-between gap-3">
                      <div className="min-w-0">
                        <p className="break-words text-sm font-semibold text-slate-950 dark:text-white">
                          <span className="font-mono">{r.vehiclePlate}</span> · {r.vehicleModel}
                        </p>
                        <p className="mt-1 break-words text-xs text-slate-500 dark:text-slate-400">
                          {formatRouteDateTime(r.startAt)} · {r.driverName}
                        </p>
                      </div>

                      <div className="shrink-0">
                        {r.status === "finalizada" ? (
                          <span className="inline-flex min-w-max items-center justify-center whitespace-nowrap rounded-full border border-green-500/40 bg-green-500/10 px-2.5 py-1 text-[11px] font-semibold text-green-600 dark:text-green-300">
                            Finalizada
                          </span>
                        ) : (
                          <span className="inline-flex min-w-max items-center justify-center whitespace-nowrap rounded-full border border-red-500/40 bg-red-500/10 px-2.5 py-1 text-[11px] font-semibold text-red-600 dark:text-red-300">
                            Cancelada
                          </span>
                        )}
                      </div>
                    </div>

                    <div className="mt-3 space-y-2 text-sm text-slate-600 dark:text-slate-300">
                      <p className="break-words">
                        <span className="font-medium text-slate-950 dark:text-white">Trajeto:</span>{" "}
                        {(r.origem || "-") + " -> " + (r.destino || "-")}
                      </p>
                      <p className="break-words">
                        <span className="font-medium text-slate-950 dark:text-white">KM:</span>{" "}
                        <span className="font-mono">
                          {r.startKm} km{r.endKm != null ? ` / ${r.endKm} km` : ""}
                        </span>
                      </p>
                      <p className="break-words">
                        <span className="font-medium text-slate-950 dark:text-white">Distancia:</span>{" "}
                        {distancia != null ? `${distancia.toFixed(1)} km` : "-"}
                      </p>

                      {r.cancelReason ? (
                        <p className="break-words text-red-600 dark:text-red-300">
                          Motivo: {r.cancelReason}
                        </p>
                      ) : null}

                      {r.updatedAt ? (
                        <div className="rounded-xl border border-blue-200/70 bg-blue-50/60 px-3 py-2 text-xs text-blue-700 dark:border-blue-400/20 dark:bg-blue-500/10 dark:text-blue-200">
                          Editada por {r.updatedByName || "Admin"} em {formatRouteDateTime(r.updatedAt)}
                          {r.editReason ? ` · ${r.editReason}` : ""}
                        </div>
                      ) : null}

                      {r.observacoes ? (
                        <p className="break-words text-xs text-slate-500 dark:text-slate-400">
                          Obs: {r.observacoes}
                        </p>
                      ) : null}
                    </div>

                    <div className="mt-4 flex justify-end">
                      {renderHistoryRouteActions(r, canEditObs)}
                    </div>

                    {isObsEditing ? (
                      <form onSubmit={handleSalvarObs} className="mt-4 space-y-2 rounded-xl border border-slate-200 bg-slate-50/80 p-3 dark:border-white/10 dark:bg-black/30">
                        <textarea
                          value={obsDraft}
                          onChange={(e) => setObsDraft(e.target.value)}
                          readOnly={!canEditObs}
                          placeholder={
                            canEditObs
                              ? "Digite ou ajuste as observacoes da rota..."
                              : "Observacoes registradas pelo responsavel pela rota."
                          }
                          className="app-textarea min-h-[90px]"
                        />
                        <div className="flex flex-wrap justify-end gap-2">
                          {canEditObs ? (
                            <Button type="submit" disabled={saving}>
                              {saving ? "Salvando..." : "Salvar observacoes"}
                            </Button>
                          ) : null}
                          <Button type="button" variant="outline" onClick={fecharObsRoute} disabled={saving}>
                            Cancelar
                          </Button>
                        </div>
                      </form>
                    ) : null}
                  </div>
                );
              })}
            </div>

            <div className="app-table-wrap hidden max-w-full xl:block">
              <table className="app-table w-full table-fixed">
                <thead>
                  <tr className="border-b border-border text-left text-slate-500 dark:text-slate-400">
                    <th className="w-[13%] lg:w-[11%] xl:w-[10%]">Data</th>
                    <th className="w-[24%] lg:w-[19%] xl:w-[17%] 2xl:w-[15%]">Veículo</th>
                    <th className="hidden w-[18%] lg:w-[15%] xl:w-[13%] 2xl:w-[12%] md:table-cell">Motorista</th>
                    <th className="w-[26%] lg:w-[22%] xl:w-[20%] 2xl:w-[18%]">Origem → Destino</th>
                    <th className="hidden lg:w-[13%] xl:w-[12%] 2xl:w-[11%] lg:table-cell">
                      KM (início / fim)
                    </th>
                    <th className="hidden xl:w-[9%] 2xl:w-[8%] xl:table-cell">Distância</th>
                    <th className="hidden 2xl:w-[13%] 2xl:table-cell">
                      Observações
                    </th>
                    <th className="w-[12%] lg:w-[10%] xl:w-[8%]">Status</th>
                    <th className="w-[7%] text-right lg:w-[6%] xl:w-[5%]">Ações</th>
                  </tr>
                </thead>
                <tbody>
                  {displayedHistoryRoutes.map((r) => {
                    const distancia =
                      r.status === "cancelada"
                        ? null
                        : r.distanceKm != null
                        ? r.distanceKm
                        : r.endKm != null
                        ? r.endKm - r.startKm
                        : null;

                    const isObsEditing = editingObsRouteId === r.id;
                    const userIsOwner = isOwner(r);
                    const canEditObs = userCanManageRoute(r);

                    const obsResumo = (r.observacoes || "").trim();
                    const obsTexto =
                      obsResumo.length > 80
                        ? obsResumo.slice(0, 80) + "..."
                        : obsResumo;

                    return (
                      <Fragment key={r.id}>
                        <tr className="border-b border-border text-slate-700 hover:bg-blue-50/50 dark:text-slate-200 dark:hover:bg-white/[0.04]">
                          <td className="text-slate-500 dark:text-slate-400">
                            {r.startAt
                              ? new Date(r.startAt).toLocaleString("pt-BR", {
                                  day: "2-digit",
                                  month: "2-digit",
                                  hour: "2-digit",
                                  minute: "2-digit",
                                })
                              : "-"}
                          </td>
                          <td className="min-w-0">
                            <div className="truncate font-medium text-slate-950 dark:text-white">
                              <span className="font-mono">{r.vehiclePlate}</span>{" "}
                              · {r.vehicleModel}
                            </div>
                            {r.storeId && (
                              <span className="text-[11px] text-slate-500 dark:text-slate-400">
                                ({r.storeId})
                              </span>
                            )}
                            {r.updatedAt && (
                              <div className="mt-1 text-[11px] text-blue-600 dark:text-blue-200">
                                Editada por {r.updatedByName || "Admin"} em {formatRouteDateTime(r.updatedAt)}
                              </div>
                            )}
                            {r.editReason && (
                              <div className="mt-0.5 text-[11px] text-slate-500 dark:text-slate-400">
                                Motivo da alteracao: {r.editReason}
                              </div>
                            )}
                          </td>
                          <td className="hidden min-w-0 md:table-cell">
                            <div className="truncate">{r.driverName}</div>
                          </td>
                          <td className="min-w-0">
                            <div className="truncate">
                              {(r.origem || "-") + " → " + (r.destino || "-")}
                            </div>
                            {r.status === "cancelada" && r.cancelReason && (
                              <div className="mt-0.5 flex min-w-0 items-center gap-1 text-[11px] text-red-600 dark:text-red-300">
                                <Info className="h-3 w-3 shrink-0" />
                                <span className="truncate">Motivo: {r.cancelReason}</span>
                              </div>
                            )}
                          </td>
                          <td className="hidden lg:table-cell">
                            <span className="font-mono">
                              {r.startKm} km
                              {r.endKm != null ? ` / ${r.endKm} km` : ""}
                            </span>
                          </td>
                          <td className="hidden xl:table-cell">
                            {distancia != null
                              ? `${distancia.toFixed(1)} km`
                              : r.status === "cancelada"
                              ? "-"
                              : "-"}
                          </td>
                          <td className="hidden min-w-0 2xl:table-cell">
                            <div className="truncate">{obsResumo ? obsTexto : "-"}</div>
                          </td>
                          <td className="whitespace-nowrap">
                            {r.status === "finalizada" && (
                              <span className="inline-flex min-w-max items-center justify-center whitespace-nowrap rounded-full border border-green-500/40 bg-green-500/10 px-2 py-1 text-[11px] font-semibold text-green-700 dark:text-green-300">
                                Finalizada
                              </span>
                            )}
                            {r.status === "cancelada" && (
                              <span className="inline-flex min-w-max items-center justify-center whitespace-nowrap rounded-full border border-red-500/40 bg-red-500/10 px-2 py-1 text-[11px] font-semibold text-red-700 dark:text-red-300">
                                Cancelada
                              </span>
                            )}
                          </td>
                          <td className="text-right">
                            <div className="flex justify-end">
                              {renderHistoryRouteActions(r, canEditObs)}
                            </div>
                          </td>
                        </tr>

                        {isObsEditing && (
                          <tr className="border-b border-border">
                            <td colSpan={9} className="bg-slate-50/80 px-3 py-3 dark:bg-white/[0.03]">
                              <form
                                onSubmit={handleSalvarObs}
                                className="space-y-2"
                              >
                                <div className="flex items-center justify-between mb-1">
                                  <span className="flex items-center gap-1 text-xs text-slate-600 dark:text-slate-300">
                                    <Info className="h-3 w-3 text-yellow-500 dark:text-yellow-300" />
                                    Observações da rota
                                    {isAdmin && !userIsOwner && !canEditObs && (
                                      <span className="text-[10px] text-slate-500 dark:text-slate-400">
                                        (visualização somente)
                                      </span>
                                    )}
                                  </span>
                                </div>
                                <textarea
                                  value={obsDraft}
                                  onChange={(e) =>
                                    setObsDraft(e.target.value)
                                  }
                                  readOnly={!canEditObs}
                                  placeholder={
                                    canEditObs
                                      ? "Digite ou ajuste as observações da rota..."
                                      : "Observações registradas pelo responsável pela rota."
                                  }
                                  className="app-textarea min-h-[80px]"
                                />
                                <div className="flex flex-wrap gap-2 justify-end pt-1">
                                  {canEditObs && (
                                    <Button
                                      type="submit"
                                      disabled={saving}
                                      className="bg-yellow-500 hover:bg-yellow-400 text-black text-xs"
                                    >
                                      {saving
                                        ? "Salvando..."
                                        : "Salvar observações"}
                                    </Button>
                                  )}
                                  <Button
                                    type="button"
                                    variant="outline"
                                    className="text-xs"
                                    onClick={fecharObsRoute}
                                   disabled={saving}>
                                    Fechar
                                  </Button>
                                </div>
                              </form>
                            </td>
                          </tr>
                        )}
                      </Fragment>
                    );
                  })}
                </tbody>
              </table>
            </div>
            </>
          )}
        </div>
        </div>
      </Card>
    </div>
  );
}


