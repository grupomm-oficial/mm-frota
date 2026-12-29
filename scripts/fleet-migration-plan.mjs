// Funcao pura, compartilhada pela preparacao e pelos testes. Nunca acessa a rede.
export function planFleetMigration({ vehicles, drivers, routes, maintenances, fuelings }) {
  const changes = [];
  const conflicts = [];
  const warnings = [];
  const vehicleById = new Map(vehicles.map((row) => [row.id, row]));
  const driverById = new Map(drivers.map((row) => [row.id, row]));
  const vehicleRoutes = new Map();
  const driverRoutes = new Map();
  const vehicleMaintenances = new Map();
  const highestKm = new Map();
  function reserve(map, key, id, label) {
    if (map.has(key)) conflicts.push(`${label} ${key}: operacoes simultaneas ${map.get(key)} e ${id}.`);
    map.set(key, id);
  }
  for (const route of routes) {
    if (route.status !== "em_andamento") continue;
    const vehicle = vehicleById.get(route.vehicleId);
    const driver = driverById.get(route.driverId);
    if (!vehicle || !driver) {
      conflicts.push(`Rota ${route.id}: veiculo ou motorista inexistente.`);
      continue;
    }
    // A legacy route already exists. Reserve its actual driver without changing
    // either user's store/active status. New route starts remain strictly checked.
    if (vehicle.storeId !== driver.storeId || driver.active === false)
      warnings.push(`Rota ${route.id}: motorista inativo ou loja divergente; preservar e encerrar normalmente.`);
    if (typeof route.storeId !== "string" || !route.storeId.trim())
      conflicts.push(`Rota ${route.id}: loja historica ausente; requer revisao.`);
    else if (route.storeId !== vehicle.storeId)
      warnings.push(`Rota ${route.id}: loja historica divergente; encerramento somente pelo administrador.`);
    reserve(vehicleRoutes, route.vehicleId, route.id, "Veiculo");
    reserve(driverRoutes, route.driverId, route.id, "Motorista");
  }
  for (const maintenance of maintenances) {
    if (maintenance.status !== "em_andamento") continue;
    if (!vehicleById.has(maintenance.vehicleId)) conflicts.push(`Manutencao ${maintenance.id}: veiculo inexistente.`);
    if (vehicleRoutes.has(maintenance.vehicleId)) conflicts.push(`Veiculo ${maintenance.vehicleId}: rota e manutencao abertas.`);
    reserve(vehicleMaintenances, maintenance.vehicleId, maintenance.id, "Veiculo em manutencao");
  }
  for (const record of [...routes, ...maintenances, ...fuelings]) {
    for (const field of ["startKm", "endKm", "odometerKm"]) {
      const km = record[field];
      if (typeof km === "number" && Number.isFinite(km) && km >= 0)
        highestKm.set(record.vehicleId, Math.max(highestKm.get(record.vehicleId) ?? 0, km));
    }
  }
  function add(collection, row, patch) {
    if (Object.entries(patch).some(([key, value]) => row[key] !== value))
      changes.push({ collection, id: row.id, patch });
  }
  for (const vehicle of vehicles) {
    if (typeof vehicle.currentKm === "number" && (!Number.isFinite(vehicle.currentKm) || vehicle.currentKm < 0))
      conflicts.push(`Veiculo ${vehicle.id}: quilometragem invalida.`);
    const km = Math.max(vehicle.currentKm ?? 0, highestKm.get(vehicle.id) ?? 0);
    add("vehicles", vehicle, {
      operationsVersion: 1,
      activeRouteId: vehicleRoutes.get(vehicle.id) ?? null,
      activeMaintenanceId: vehicleMaintenances.get(vehicle.id) ?? null,
      status: vehicleRoutes.has(vehicle.id) ? "em_rota" : vehicleMaintenances.has(vehicle.id) ? "manutencao" : "disponivel",
      currentKm: km,
    });
  }
  for (const driver of drivers) add("drivers", driver, {
    operationsVersion: 1, activeRouteId: driverRoutes.get(driver.id) ?? null, active: driver.active !== false,
  });
  return { changes, conflicts, warnings };
}
