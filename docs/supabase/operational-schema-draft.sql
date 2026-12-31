-- Draft, isolated fixtures only. No API exposure or client writes.
begin;
create schema mm_frota_ops;
revoke all on schema mm_frota_ops from public, anon, authenticated, service_role;
grant usage on schema mm_frota_ops to authenticated;
set local search_path = mm_frota_ops, pg_catalog;

create table identity_config (issuer text primary key, audience text not null);
create table stores (id text primary key, name text not null, active boolean not null);
create table users (
  id text primary key, name text not null, email text, username text, must_change_password boolean not null default false
);
-- Separate authority from profile to avoid recursive RLS policies.
create table memberships (
  user_id text primary key references users(id) on delete restrict,
  role text not null check (role in ('admin','user')),
  active boolean not null, store_id text references stores(id) on delete restrict
);
create table usernames (
  username text primary key, user_id text not null references users(id) on delete restrict,
  email text not null
);
create table vehicles (
  id text primary key, store_id text not null references stores(id) on delete restrict,
  plate text not null, model text not null, current_km numeric check (current_km between 0 and 1000000000),
  active boolean not null
);
create table vehicle_responsibles (
  vehicle_id text references vehicles(id) on delete restrict,
  user_id text references users(id) on delete restrict, primary key(vehicle_id,user_id)
);
create table drivers (
  id text primary key, name text not null, store_id text references stores(id) on delete restrict,
  active boolean not null, responsible_user_id text references users(id) on delete restrict,
  historical_responsible_user_id text check (historical_responsible_user_id is null or (responsible_user_id is null and length(historical_responsible_user_id)>0))
);

-- One shared reservation space: route and maintenance IDs can coincide.
create table operations (
  kind text not null check (kind in ('route','maintenance')), id text not null,
  vehicle_id text references vehicles(id) on delete restrict,
  driver_id text references drivers(id) on delete restrict,
  store_id text not null references stores(id) on delete restrict,
  responsible_user_id text references users(id) on delete restrict,
  vehicle_plate text, vehicle_model text, driver_name text, responsible_user_name text,
  status text not null, start_km numeric not null check (start_km between 0 and 1000000000),
  end_km numeric check (end_km between start_km and 1000000000),
  start_at timestamptz not null, end_at timestamptz, canceled_at timestamptz, cancel_reason text,
  historical_vehicle_id text, historical_driver_id text, historical_responsible_user_id text,
  legacy_cancellation boolean not null default false,
  distance_km numeric generated always as (case when kind='route' and status='finalizada' then end_km-start_km end) stored,
  primary key(kind,id),
  check ((kind='route' and num_nonnulls(driver_id,historical_driver_id)=1 and status in ('em_andamento','finalizada','cancelada'))
      or (kind='maintenance' and driver_id is null and historical_driver_id is null and status in ('em_andamento','concluida'))),
  check (num_nonnulls(vehicle_id,historical_vehicle_id)=1),
  check (num_nonnulls(responsible_user_id,historical_responsible_user_id)<=1),
  check (status<>'em_andamento' or (historical_vehicle_id is null and historical_driver_id is null and historical_responsible_user_id is null)),
  check (not legacy_cancellation or (kind='route' and status='cancelada' and (canceled_at is null or coalesce(length(btrim(cancel_reason)),0)=0))),
  check ((status='em_andamento' and end_km is null and end_at is null and canceled_at is null and cancel_reason is null)
      or (status in ('finalizada','concluida') and end_km is not null and end_at is not null and end_at>=start_at and canceled_at is null and cancel_reason is null)
      or (status='cancelada' and end_km is null and end_at is null and (canceled_at is null or canceled_at>=start_at) and (legacy_cancellation or (canceled_at is not null and coalesce(length(btrim(cancel_reason)),0)>0))))
);
create unique index one_open_vehicle on operations(vehicle_id) where status='em_andamento';
create unique index one_open_driver on operations(driver_id) where status='em_andamento' and driver_id is not null;
create table routes (
  id text primary key, kind text generated always as ('route'::text) stored,
  origem text, destino text, observacoes text,
  foreign key(kind,id) references operations(kind,id) on delete restrict
);
create table maintenances (
  id text primary key, kind text generated always as ('maintenance'::text) stored,
  type text, workshop_name text, notes text, cost numeric check (cost between 0 and 1000000000000),
  foreign key(kind,id) references operations(kind,id) on delete restrict
);
create table fuelings (
  id text primary key, vehicle_id text references vehicles(id) on delete restrict,
  store_id text not null references stores(id) on delete restrict,
  responsible_user_id text references users(id) on delete restrict,
  vehicle_plate text, vehicle_model text, responsible_user_name text,
  date timestamptz not null, odometer_km numeric not null check (odometer_km between 0 and 1000000000),
  liters numeric not null check (liters>0 and liters<=1000000),
  price_per_l numeric not null check (price_per_l>0 and price_per_l<=1000000),
  total numeric not null check (total>0 and total<=1000000000000), station_name text,
  historical_vehicle_id text, historical_responsible_user_id text,
  check (num_nonnulls(vehicle_id,historical_vehicle_id)=1),
  check (num_nonnulls(responsible_user_id,historical_responsible_user_id)<=1)
);
create table monthly_summaries (
  month_key text primary key check (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  current_revision integer not null check (current_revision>0)
);
create table monthly_versions (
  month_key text references monthly_summaries(month_key) on delete restrict,
  revision integer check (revision>0), id text not null,
  reason text not null check (length(btrim(reason)) between 3 and 300),
  actor_id text references users(id) on delete restrict, actor_name text not null,
  created_at timestamptz not null, analytics_json text not null check (jsonb_typeof(analytics_json::jsonb)='object'),
  primary key(month_key,revision), unique(month_key,id)
);
alter table monthly_summaries add constraint current_version_exists foreign key(month_key,current_revision)
  references monthly_versions(month_key,revision) deferrable initially deferred;
-- Historical summaries predate the versioned format; no invented version.
create table legacy_monthly_summaries (
  month_key text primary key check (month_key ~ '^[0-9]{4}-(0[1-9]|1[0-2])$'),
  total_km numeric, total_liters numeric, fuel_cost numeric, maintenance_cost numeric, total_cost numeric,
  typed_snapshot jsonb not null check (typed_snapshot->>'t'='map')
);
-- Orphaned login indexes are quarantined; no client grants, no authority.
create table legacy_login_indexes (
  username text primary key, source_user_id text, email text not null, reason text not null,
  check ((reason='UID_NOT_RECORDED' and source_user_id is null) or (reason='PROFILE_NOT_FOUND' and source_user_id is not null))
);
create table audit_logs (
  id text primary key, target_collection text not null, target_id text not null, action text not null,
  actor_id text references users(id) on delete restrict, actor_name text,
  occurred_at timestamptz not null, before_data jsonb, after_data jsonb
);
-- All source documents (including unknown fields/orphans) remain in the private archive.
-- Track explicit projection dispositions before any real import is accepted.
create table projection_dispositions (
  batch_id uuid not null, source_path text not null, disposition text not null check (disposition in ('projected','review_required','archive_only')),
  target_table text, target_id text, reason text,
  primary key(batch_id,source_path),
  foreign key(batch_id,source_path) references mm_frota_import.documents(batch_id,source_path) on delete restrict,
  check ((disposition='projected' and target_table is not null and target_id is not null) or (disposition<>'projected' and coalesce(length(btrim(reason)),0)>0))
);
create index vehicles_store on vehicles(store_id);
create index vehicle_responsibles_user on vehicle_responsibles(user_id,vehicle_id);
create index drivers_store on drivers(store_id);
create index operations_vehicle_date on operations(vehicle_id,start_at);
create index operations_store_date on operations(store_id,start_at);
create index operations_responsible on operations(responsible_user_id,start_at);
create index fuelings_vehicle_date on fuelings(vehicle_id,date);
create index fuelings_store_date on fuelings(store_id,date);
create index fuelings_responsible on fuelings(responsible_user_id,date);
create index audit_target on audit_logs(target_collection,target_id,occurred_at);

create function prevent_history_rewrite() returns trigger language plpgsql set search_path='' as $$
begin raise exception 'history is append-only' using errcode='23000'; end;
$$;
create trigger monthly_versions_immutable before update or delete on monthly_versions for each row execute function prevent_history_rewrite();
create trigger legacy_monthly_summaries_immutable before update or delete on legacy_monthly_summaries for each row execute function prevent_history_rewrite();
create trigger legacy_login_indexes_immutable before update or delete on legacy_login_indexes for each row execute function prevent_history_rewrite();
create trigger audit_logs_immutable before update or delete on audit_logs for each row execute function prevent_history_rewrite();

-- Explicitly disable all direct client mutations, including administrators.
do $$ declare t record; begin
  for t in select tablename from pg_tables where schemaname='mm_frota_ops' loop
    execute format('alter table mm_frota_ops.%I enable row level security',t.tablename);
    execute format('alter table mm_frota_ops.%I force row level security',t.tablename);
  end loop;
end $$;
revoke all on all tables in schema mm_frota_ops from public, anon, authenticated, service_role;
grant select on identity_config,stores,users,memberships,vehicles,vehicle_responsibles,drivers,operations,routes,maintenances,fuelings,monthly_summaries,monthly_versions,legacy_monthly_summaries,audit_logs to authenticated;
create policy issuer_read on identity_config for select to authenticated using (true);
-- Empty identity_config denies everyone until a trusted issuer is explicitly configured.
create function actor_id() returns text language sql stable security invoker set search_path='' as $$
  select case when auth.jwt()->>'role'='authenticated' and exists (
    select 1 from mm_frota_ops.identity_config c where c.issuer=auth.jwt()->>'iss' and c.audience=auth.jwt()->>'aud'
  ) then nullif(auth.jwt()->>'sub','') end
$$;
create policy membership_self on memberships for select to authenticated using (user_id=actor_id());
create function active_actor() returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select 1 from mm_frota_ops.memberships m where m.user_id=mm_frota_ops.actor_id() and m.active)
$$;
create function is_admin() returns boolean language sql stable security invoker set search_path='' as $$
  select exists(select 1 from mm_frota_ops.memberships m where m.user_id=mm_frota_ops.actor_id() and m.active and m.role='admin')
$$;
create policy profile_read on users for select to authenticated using (id=actor_id() or is_admin());
create policy stores_read on stores for select to authenticated using (active_actor());
create policy assigned_read on vehicle_responsibles for select to authenticated using (is_admin() or (active_actor() and user_id=actor_id()));
create function can_access_vehicle(v text) returns boolean language sql stable security invoker set search_path='' as $$
  select mm_frota_ops.is_admin() or (mm_frota_ops.active_actor() and exists (
    select 1 from mm_frota_ops.vehicle_responsibles r where r.vehicle_id=v and r.user_id=mm_frota_ops.actor_id()))
$$;
create policy vehicles_read on vehicles for select to authenticated using (can_access_vehicle(id));
create policy drivers_read on drivers for select to authenticated using (active_actor());
create policy operations_read on operations for select to authenticated using (can_access_vehicle(vehicle_id) or (active_actor() and responsible_user_id=actor_id()));
create policy routes_read on routes for select to authenticated using (exists(select 1 from operations o where o.kind='route' and o.id=routes.id));
create policy maintenances_read on maintenances for select to authenticated using (exists(select 1 from operations o where o.kind='maintenance' and o.id=maintenances.id));
create policy fuelings_read on fuelings for select to authenticated using (can_access_vehicle(vehicle_id) or (active_actor() and responsible_user_id=actor_id()));
create policy summaries_read on monthly_summaries for select to authenticated using (is_admin());
create policy legacy_summaries_read on legacy_monthly_summaries for select to authenticated using (is_admin());
create policy versions_read on monthly_versions for select to authenticated using (is_admin());
create policy audit_read on audit_logs for select to authenticated using (is_admin());
revoke all on all functions in schema mm_frota_ops from public, anon, authenticated, service_role;
grant execute on function actor_id(),active_actor(),is_admin(),can_access_vehicle(text) to authenticated;
commit;
