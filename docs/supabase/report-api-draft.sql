-- Isolated report API prototype. Expose only mm_frota_api on disposable PostgREST.
-- The archive, login index and base schemas must not be exposed.
begin;
create schema mm_frota_api;
revoke all on schema mm_frota_api from public, anon, authenticated, service_role;
grant usage on schema mm_frota_api to authenticated;

-- A single stable read returns a consistent report snapshot. No user-supplied
-- roles, IDs, filters or elevated privileges: all base table RLS still applies.
create function mm_frota_api.read_report_bundle() returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare payload jsonb;
begin
  if not mm_frota_ops.active_actor() then
    raise exception 'Access denied' using errcode='42501';
  end if;
  select jsonb_build_object(
    'schemaVersion',1,
    'profile',(select jsonb_build_object('id',m.user_id,'role',m.role,'storeId',m.store_id,'active',m.active)
               from mm_frota_ops.memberships m where m.user_id=mm_frota_ops.actor_id()),
    'vehicles', coalesce((select jsonb_agg(to_jsonb(v) order by v.id) from (
      select v.id,v.plate,v.model,v.store_id,v.current_km,
        coalesce((select jsonb_agg(jsonb_build_object('id',r.user_id,'name',u.name) order by r.user_id)
                  from mm_frota_ops.vehicle_responsibles r left join mm_frota_ops.users u on u.id=r.user_id
                  where r.vehicle_id=v.id),'[]'::jsonb) as responsibles
      from mm_frota_ops.vehicles v order by v.id limit 20001) v),'[]'::jsonb),
    'routes', coalesce((select jsonb_agg(to_jsonb(r) order by r.id) from (
      select o.id,coalesce(o.vehicle_id,o.historical_vehicle_id) as vehicle_id,o.vehicle_plate,o.vehicle_model,o.store_id,coalesce(o.driver_id,o.historical_driver_id) as driver_id,o.driver_name,
        coalesce(o.responsible_user_id,o.historical_responsible_user_id) as responsible_user_id,o.responsible_user_name,o.start_km,o.end_km,o.distance_km,o.start_at,o.end_at,o.canceled_at,o.status,o.legacy_cancellation
      from mm_frota_ops.operations o where o.kind='route' order by o.id limit 20001) r),'[]'::jsonb),
    'fuelings', coalesce((select jsonb_agg(to_jsonb(f) order by f.id) from (
      select f.id,coalesce(f.vehicle_id,f.historical_vehicle_id) as vehicle_id,f.vehicle_plate,f.vehicle_model,f.store_id,f.liters,f.total,f.price_per_l,
        f.odometer_km,f.date,f.station_name,coalesce(f.responsible_user_id,f.historical_responsible_user_id) as responsible_user_id,f.responsible_user_name
      from mm_frota_ops.fuelings f order by f.id limit 20001) f),'[]'::jsonb),
    'maintenances', coalesce((select jsonb_agg(to_jsonb(m) order by m.id) from (
      select o.id,coalesce(o.vehicle_id,o.historical_vehicle_id) as vehicle_id,o.vehicle_plate,o.vehicle_model,o.store_id,coalesce(o.responsible_user_id,o.historical_responsible_user_id) as responsible_user_id,o.responsible_user_name,
        o.start_km as odometer_km,o.end_km,o.start_at as date,o.end_at as end_date,o.status, m.cost,m.type
      from mm_frota_ops.operations o left join mm_frota_ops.maintenances m on m.id=o.id
      where o.kind='maintenance' order by o.id limit 20001) m),'[]'::jsonb)
  ) into payload;
  -- Never return a partial report as if it were complete.
  if jsonb_array_length(payload->'vehicles')>20000 or jsonb_array_length(payload->'routes')>20000
      or jsonb_array_length(payload->'fuelings')>20000 or jsonb_array_length(payload->'maintenances')>20000 then
    raise exception 'Report exceeds snapshot capacity' using errcode='54000';
  end if;
  return payload;
end $$;
revoke all on function mm_frota_api.read_report_bundle() from public, anon, authenticated, service_role;
grant execute on function mm_frota_api.read_report_bundle() to authenticated;
commit;
