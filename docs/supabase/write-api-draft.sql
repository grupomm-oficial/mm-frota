-- Disposable homologation only. Do not deploy to a hosted project.
begin;
create role mm_frota_writer nologin noinherit nosuperuser nocreatedb nocreaterole nobypassrls;
create schema mm_frota_write;
revoke all on schema mm_frota_write from public,anon,authenticated,service_role;
grant usage on schema mm_frota_write to authenticated,mm_frota_writer;
grant create on schema mm_frota_write to mm_frota_writer;
grant usage on schema mm_frota_ops,mm_frota_api,auth to mm_frota_writer;
grant execute on function auth.jwt(),mm_frota_ops.actor_id(),mm_frota_ops.active_actor(),mm_frota_ops.is_admin(),mm_frota_api.read_report_bundle() to mm_frota_writer;

-- Non-login writer has only the permissions needed by validated commands;
-- it cannot change memberships, assignments, audit history or raw imports.
grant select on mm_frota_ops.identity_config,mm_frota_ops.memberships,mm_frota_ops.users,mm_frota_ops.vehicles,mm_frota_ops.vehicle_responsibles,mm_frota_ops.drivers,mm_frota_ops.operations,mm_frota_ops.routes,mm_frota_ops.maintenances,mm_frota_ops.fuelings,mm_frota_ops.monthly_summaries,mm_frota_ops.monthly_versions to mm_frota_writer;
grant update(current_km) on mm_frota_ops.vehicles to mm_frota_writer;
grant insert,update on mm_frota_ops.operations,mm_frota_ops.routes,mm_frota_ops.maintenances,mm_frota_ops.fuelings,mm_frota_ops.monthly_summaries to mm_frota_writer;
grant insert on mm_frota_ops.monthly_versions,mm_frota_ops.audit_logs to mm_frota_writer;
do $$ declare t text; begin
  foreach t in array array['identity_config','memberships','users','vehicles','vehicle_responsibles','drivers','operations','routes','maintenances','fuelings','monthly_summaries','monthly_versions'] loop
    execute format('create policy writer_read on mm_frota_ops.%I for select to mm_frota_writer using (true)',t);
  end loop;
  foreach t in array array['operations','routes','maintenances','fuelings','monthly_summaries','monthly_versions','audit_logs'] loop
    execute format('create policy writer_insert on mm_frota_ops.%I for insert to mm_frota_writer with check (true)',t);
  end loop;
  foreach t in array array['vehicles','operations','routes','maintenances','fuelings','monthly_summaries'] loop
    execute format('create policy writer_update on mm_frota_ops.%I for update to mm_frota_writer using (true) with check (true)',t);
  end loop;
end $$;
create table mm_frota_ops.write_receipts (
  actor_id text not null references mm_frota_ops.users(id) on delete restrict,
  request_id uuid not null, action text not null, payload jsonb not null, result jsonb not null,
  created_at timestamptz not null default now(), primary key(actor_id,request_id)
);
alter table mm_frota_ops.write_receipts enable row level security;
alter table mm_frota_ops.write_receipts force row level security;
revoke all on mm_frota_ops.write_receipts from public,anon,authenticated,service_role;
grant select,insert on mm_frota_ops.write_receipts to mm_frota_writer;
create policy writer_receipt_read on mm_frota_ops.write_receipts for select to mm_frota_writer using (true);
create policy writer_receipt_insert on mm_frota_ops.write_receipts for insert to mm_frota_writer with check (true);

create function mm_frota_write.require(ok boolean, message text, code text default '22023') returns void
language plpgsql security invoker set search_path='' as $$ begin
  if ok is distinct from true then raise exception '%',message using errcode=code; end if;
end $$;
create function mm_frota_write.num(p jsonb,k text,minimum numeric,maximum numeric) returns numeric
language plpgsql security invoker set search_path='' as $$ declare n numeric; begin
  perform mm_frota_write.require(jsonb_typeof(p->k)='number','Invalid numeric field');
  n:=(p->>k)::numeric;
  perform mm_frota_write.require(n between minimum and maximum,'Numeric field out of range'); return n;
end $$;
create function mm_frota_write.txt(p jsonb,k text,required boolean default false,maxlen integer default 1000) returns text
language plpgsql security invoker set search_path='' as $$ declare s text; begin
  if p->k is null or p->k='null'::jsonb then
    perform mm_frota_write.require(not required,'Missing text field'); return null;
  end if;
  perform mm_frota_write.require(jsonb_typeof(p->k)='string','Invalid text field'); s:=p->>k;
  perform mm_frota_write.require(length(s)<=maxlen and (not required or length(btrim(s))>0),'Invalid text length'); return s;
end $$;
-- User-entered date: only an ISO date/time with explicit offset, or a date in Brazil.
create function mm_frota_write.operation_date(p jsonb) returns timestamptz
language plpgsql security invoker set search_path='' as $$ declare s text; begin
  s:=mm_frota_write.txt(p,'date',true,40);
  if s ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$' then return s::date::timestamp at time zone 'America/Sao_Paulo'; end if;
  perform mm_frota_write.require(s ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}:[0-9]{2}(\.[0-9]{1,6})?(Z|[+-][0-9]{2}:[0-9]{2})$','Invalid date');
  return s::timestamptz;
end $$;

-- The monthly candidate is generated from actual stored rows, not totals supplied
-- by the browser. It captures only the competence and the vehicle catalog.
create function mm_frota_api.prepare_month_closing(month_key text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$
declare b jsonb; rev integer; snapshot jsonb;
begin
  if not mm_frota_ops.is_admin() then raise exception 'Access denied' using errcode='42501'; end if;
  if month_key is null or month_key !~ '^[0-9]{4}-(0[1-9]|1[0-2])$' then raise exception 'Invalid month' using errcode='22023'; end if;
  b:=mm_frota_api.read_report_bundle();
  b:=jsonb_set(b,'{routes}',coalesce((select jsonb_agg(r order by r->>'id') from jsonb_array_elements(b->'routes') r where
    to_char((case when r->>'status'='cancelada' then coalesce(r->>'canceled_at',r->>'end_at',r->>'start_at') else coalesce(r->>'end_at',r->>'start_at') end)::timestamptz at time zone 'America/Sao_Paulo','YYYY-MM')=month_key),'[]'::jsonb));
  b:=jsonb_set(b,'{fuelings}',coalesce((select jsonb_agg(f order by f->>'id') from jsonb_array_elements(b->'fuelings') f where to_char((f->>'date')::timestamptz at time zone 'America/Sao_Paulo','YYYY-MM')=month_key),'[]'::jsonb));
  b:=jsonb_set(b,'{maintenances}',coalesce((select jsonb_agg(m order by m->>'id') from jsonb_array_elements(b->'maintenances') m where to_char((m->>'date')::timestamptz at time zone 'America/Sao_Paulo','YYYY-MM')=month_key),'[]'::jsonb));
  select coalesce((select current_revision from mm_frota_ops.monthly_summaries s where s.month_key=prepare_month_closing.month_key),0) into rev;
  snapshot:=jsonb_build_object('snapshotVersion',2,'monthKey',month_key,'sourceBundle',b);
  return jsonb_build_object('revision',rev,'fingerprint',encode(sha256(convert_to(snapshot::text,'UTF8')),'hex'),'snapshot',snapshot);
end $$;
revoke all on function mm_frota_api.prepare_month_closing(text) from public,anon,authenticated,service_role;
grant execute on function mm_frota_api.prepare_month_closing(text) to authenticated,mm_frota_writer;
create function mm_frota_api.read_closing_versions(month_key text) returns jsonb
language plpgsql stable security invoker set search_path='' as $$ begin
  if not mm_frota_ops.is_admin() then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'revision',v.revision,'reason',v.reason,'actorName',v.actor_name,'createdAt',v.created_at,'snapshot',v.analytics_json::jsonb) order by v.revision desc)
    from mm_frota_ops.monthly_versions v where v.month_key=read_closing_versions.month_key),'[]'::jsonb);
end $$;
revoke all on function mm_frota_api.read_closing_versions(text) from public,anon,authenticated,service_role;
grant execute on function mm_frota_api.read_closing_versions(text) to authenticated;

-- Elevated function is PRIVATE, owned by a non-login, non-BYPASSRLS role,
-- never by postgres. Explicit actor checks occur before any access/write.
create function mm_frota_write.mutate(action text,request_id uuid,payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare
  actor text; actor_name text; admin boolean; v mm_frota_ops.vehicles%rowtype; d mm_frota_ops.drivers%rowtype;
  o mm_frota_ops.operations%rowtype; r mm_frota_ops.routes%rowtype; m mm_frota_ops.maintenances%rowtype;
  f mm_frota_ops.fuelings%rowtype; receipt mm_frota_ops.write_receipts%rowtype;
  target_id text; target_collection text; allowed text[]; before_data jsonb; after_data jsonb; result jsonb;
  odometer numeric; cost numeric; liters numeric; price numeric; started timestamptz; happened timestamptz;
  expected_rev integer; next_rev integer; candidate jsonb; snapshot jsonb; reason text; op_kind text;
begin
  actor:=mm_frota_ops.actor_id();
  select u.name, mem.role='admin' into actor_name,admin from mm_frota_ops.memberships mem join mm_frota_ops.users u on u.id=mem.user_id where mem.user_id=actor and mem.active;
  perform mm_frota_write.require(actor is not null and actor_name is not null,'Access denied','42501');
  perform mm_frota_write.require(request_id is not null and jsonb_typeof(payload)='object' and octet_length(payload::text)<=20000,'Invalid command');
  allowed:=case action
    when 'route.start' then array['vehicleId','driverId','startKm','origem','destino','observacoes']
    when 'route.finish' then array['id','endKm','destino','observacoes','reviewStartKm','reviewVehicleId','reviewDriverId','reviewOrigem']
    when 'route.cancel' then array['id','reason']
    when 'route.notes' then array['id','expectedNotes','observacoes']
    when 'fueling.create' then array['vehicleId','date','odometerKm','liters','pricePerL','total','stationName']
    when 'maintenance.start' then array['vehicleId','date','odometerKm','cost','type','workshopName','notes']
    when 'maintenance.complete' then array['id','endKm']
    when 'monthlyClosing.save' then array['monthKey','expectedRevision','fingerprint','reason']
    else null end;
  perform mm_frota_write.require(allowed is not null and not exists(select 1 from jsonb_object_keys(payload) k where k<>all(allowed)),'Unknown command or field');
  -- Low-volume fleet: one transaction lock serializes writes and monthly
  -- snapshots; indexes also independently prevent concurrent reservations.
  perform pg_advisory_xact_lock(504681,1);
  -- Recheck live membership after waiting for lock.
  select u.name, mem.role='admin' into actor_name,admin from mm_frota_ops.memberships mem join mm_frota_ops.users u on u.id=mem.user_id where mem.user_id=actor and mem.active;
  perform mm_frota_write.require(actor_name is not null,'Access denied','42501');
  select * into receipt from mm_frota_ops.write_receipts w where w.actor_id=actor and w.request_id=mutate.request_id;
  if found then
    perform mm_frota_write.require(receipt.action=action and receipt.payload=payload,'Request identifier reused with different content','23505');
    return receipt.result;
  end if;
  happened:=clock_timestamp();
  if action='monthlyClosing.save' then
    perform mm_frota_write.require(admin,'Access denied','42501');
    target_collection:='monthlySummaries'; target_id:=mm_frota_write.txt(payload,'monthKey',true,7);
    expected_rev:=mm_frota_write.num(payload,'expectedRevision',0,2147483646);
    perform mm_frota_write.require(expected_rev=(payload->>'expectedRevision')::numeric,'Invalid revision');
    reason:=btrim(mm_frota_write.txt(payload,'reason',true,300));
    perform mm_frota_write.require(length(reason)>=3,'Invalid reason');
    candidate:=mm_frota_api.prepare_month_closing(target_id); snapshot:=candidate->'snapshot';
    perform mm_frota_write.require(expected_rev=(candidate->>'revision')::integer and mm_frota_write.txt(payload,'fingerprint',true,64)=candidate->>'fingerprint','Closing changed; reload report','40001');
    perform mm_frota_write.require(jsonb_array_length(snapshot#>'{sourceBundle,routes}')+jsonb_array_length(snapshot#>'{sourceBundle,fuelings}')+jsonb_array_length(snapshot#>'{sourceBundle,maintenances}')>0,'No records for this month');
    perform mm_frota_write.require(octet_length(snapshot::text)<=700000,'Closing exceeds safe size');
    next_rev:=expected_rev+1;
    select to_jsonb(s) into before_data from mm_frota_ops.monthly_summaries s where s.month_key=target_id;
    insert into mm_frota_ops.monthly_summaries values(target_id,next_rev) on conflict(month_key) do update set current_revision=excluded.current_revision;
    insert into mm_frota_ops.monthly_versions values(target_id,next_rev,gen_random_uuid()::text,reason,actor,actor_name,happened,snapshot::text);
    after_data:=jsonb_build_object('monthKey',target_id,'revision',next_rev,'reason',reason,'fingerprint',candidate->>'fingerprint');
    result:=jsonb_build_object('id',target_id,'revision',next_rev);
  else
    op_kind:=case when action like 'route.%' then 'route' when action like 'maintenance.%' then 'maintenance' else 'fueling' end;
    target_collection:=case op_kind when 'route' then 'routes' when 'maintenance' then 'maintenances' else 'fuelings' end;
    if action in ('route.start','maintenance.start','fueling.create') then
      select * into v from mm_frota_ops.vehicles where id=mm_frota_write.txt(payload,'vehicleId',true,300) for update;
    else
      target_id:=mm_frota_write.txt(payload,'id',true,300);
      select * into o from mm_frota_ops.operations op where op.kind=op_kind and op.id=target_id for update;
      perform mm_frota_write.require(o.id is not null,'Access denied','42501');
      select * into v from mm_frota_ops.vehicles where id=o.vehicle_id for update;
    end if;
    perform mm_frota_write.require(v.id is not null and (admin or exists(select 1 from mm_frota_ops.vehicle_responsibles a where a.vehicle_id=v.id and a.user_id=actor) or (o.id is not null and o.responsible_user_id=actor)),'Access denied','42501');
    if action in ('route.start','maintenance.start','fueling.create') then
      perform mm_frota_write.require(v.active,'Inactive vehicle');
      odometer:=mm_frota_write.num(payload,case when action='route.start' then 'startKm' else 'odometerKm' end,0,1000000000);
      perform mm_frota_write.require(odometer>=coalesce(v.current_km,0) and (action='route.start' or odometer>0),'KM below current odometer');
      perform mm_frota_write.require(not exists(select 1 from mm_frota_ops.operations op where op.vehicle_id=v.id and op.status='em_andamento' and (action<>'fueling.create' or op.kind='maintenance')),'Vehicle already reserved','23505');
      target_id:=gen_random_uuid()::text;
      if action='route.start' then
        select * into d from mm_frota_ops.drivers where id=mm_frota_write.txt(payload,'driverId',true,300);
        perform mm_frota_write.require(d.id is not null and d.active and d.store_id=v.store_id,'Driver unavailable or different store');
        perform mm_frota_write.require(not exists(select 1 from mm_frota_ops.operations op where op.driver_id=d.id and op.status='em_andamento'),'Driver already reserved','23505');
        insert into mm_frota_ops.operations(kind,id,vehicle_id,driver_id,store_id,responsible_user_id,vehicle_plate,vehicle_model,driver_name,responsible_user_name,status,start_km,start_at)
          values('route',target_id,v.id,d.id,v.store_id,actor,v.plate,v.model,d.name,actor_name,'em_andamento',odometer,happened) returning * into o;
        insert into mm_frota_ops.routes(id,origem,destino,observacoes) values(target_id,mm_frota_write.txt(payload,'origem'),mm_frota_write.txt(payload,'destino'),mm_frota_write.txt(payload,'observacoes')) returning * into r;
        after_data:=to_jsonb(o)||to_jsonb(r);
      elsif action='maintenance.start' then
        cost:=mm_frota_write.num(payload,'cost',0.000000001,1000000000); started:=mm_frota_write.operation_date(payload);
        perform mm_frota_write.require(started<=happened,'Future maintenance date');
        insert into mm_frota_ops.operations(kind,id,vehicle_id,store_id,responsible_user_id,vehicle_plate,vehicle_model,responsible_user_name,status,start_km,start_at)
          values('maintenance',target_id,v.id,v.store_id,actor,v.plate,v.model,actor_name,'em_andamento',odometer,started) returning * into o;
        insert into mm_frota_ops.maintenances(id,type,workshop_name,notes,cost) values(target_id,mm_frota_write.txt(payload,'type',true),mm_frota_write.txt(payload,'workshopName'),mm_frota_write.txt(payload,'notes'),cost) returning * into m;
        after_data:=to_jsonb(o)||to_jsonb(m);
      else
        liters:=mm_frota_write.num(payload,'liters',0.000000001,1000000); price:=mm_frota_write.num(payload,'pricePerL',0.000000001,1000000); cost:=mm_frota_write.num(payload,'total',0.000000001,1000000000);
        perform mm_frota_write.require(abs(liters-cost/price)<=0.011,'Fuel quantity and cost mismatch');
        insert into mm_frota_ops.fuelings(id,vehicle_id,store_id,responsible_user_id,vehicle_plate,vehicle_model,responsible_user_name,date,odometer_km,liters,price_per_l,total,station_name)
          values(target_id,v.id,v.store_id,actor,v.plate,v.model,actor_name,mm_frota_write.operation_date(payload),odometer,liters,price,cost,mm_frota_write.txt(payload,'stationName')) returning * into f;
        after_data:=to_jsonb(f);
      end if;
      update mm_frota_ops.vehicles set current_km=odometer where id=v.id;
    else
      if op_kind='route' then
        select * into r from mm_frota_ops.routes where id=target_id;
        perform mm_frota_write.require(r.id is not null,'Route detail missing'); before_data:=to_jsonb(o)||to_jsonb(r);
      else
        select * into m from mm_frota_ops.maintenances where id=target_id;
        perform mm_frota_write.require(m.id is not null,'Maintenance detail missing'); before_data:=to_jsonb(o)||to_jsonb(m);
      end if;
      perform mm_frota_write.require(admin or o.store_id=v.store_id,'Historical store requires administrator','42501');
      if action='route.notes' then
        perform mm_frota_write.require(payload?'expectedNotes' and r.observacoes is not distinct from mm_frota_write.txt(payload,'expectedNotes'),'Notes changed; reload','40001');
        update mm_frota_ops.routes set observacoes=mm_frota_write.txt(payload,'observacoes') where id=target_id returning * into r;
      else
        perform mm_frota_write.require(o.status='em_andamento','Operation already closed','40001');
        if action='route.cancel' then
          reason:=btrim(mm_frota_write.txt(payload,'reason',true,300));
          update mm_frota_ops.operations op set status='cancelada',cancel_reason=reason,canceled_at=happened where op.kind=op_kind and op.id=target_id returning * into o;
        else
          odometer:=mm_frota_write.num(payload,'endKm',0,1000000000);
          perform mm_frota_write.require(odometer>=greatest(o.start_km,coalesce(v.current_km,0)),'Final KM below current odometer');
          if action='route.finish' then
            perform mm_frota_write.require(payload?'reviewOrigem' and o.start_km=mm_frota_write.num(payload,'reviewStartKm',0,1000000000) and o.vehicle_id=mm_frota_write.txt(payload,'reviewVehicleId',true,300) and o.driver_id=mm_frota_write.txt(payload,'reviewDriverId',true,300) and r.origem is not distinct from mm_frota_write.txt(payload,'reviewOrigem'),'Reviewed route changed; confirm again','40001');
            update mm_frota_ops.routes set destino=mm_frota_write.txt(payload,'destino'),observacoes=mm_frota_write.txt(payload,'observacoes') where id=target_id returning * into r;
          end if;
          update mm_frota_ops.operations op set status=case when action='route.finish' then 'finalizada' else 'concluida' end,end_km=odometer,end_at=happened where op.kind=op_kind and op.id=target_id returning * into o;
          update mm_frota_ops.vehicles set current_km=odometer where id=v.id;
        end if;
      end if;
      after_data:=to_jsonb(o)||case when op_kind='route' then to_jsonb(r) else to_jsonb(m) end;
    end if;
    result:=jsonb_build_object('id',target_id,'record',after_data);
  end if;
  insert into mm_frota_ops.audit_logs(id,target_collection,target_id,action,actor_id,actor_name,occurred_at,before_data,after_data)
    values(gen_random_uuid()::text,target_collection,target_id,action,actor,actor_name,happened,before_data,after_data);
  insert into mm_frota_ops.write_receipts(actor_id,request_id,action,payload,result) values(actor,request_id,action,payload,result);
  return result;
end $$;

revoke all on all functions in schema mm_frota_write from public,anon,authenticated,service_role;
grant execute on all functions in schema mm_frota_write to mm_frota_writer;
alter function mm_frota_write.mutate(text,uuid,jsonb) owner to mm_frota_writer;
revoke create on schema mm_frota_write from mm_frota_writer;
grant execute on function mm_frota_write.mutate(text,uuid,jsonb) to authenticated;
create function mm_frota_api.execute_fleet_command(action text,request_id uuid,payload jsonb) returns jsonb
language sql volatile security invoker set search_path='' as $$ select mm_frota_write.mutate(action,request_id,payload) $$;
revoke all on function mm_frota_api.execute_fleet_command(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function mm_frota_api.execute_fleet_command(text,uuid,jsonb) to authenticated;
commit;
