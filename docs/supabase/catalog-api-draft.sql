-- Disposable homologation only; execute after write-api-draft.sql.
begin;
alter table mm_frota_ops.vehicles add column revision integer not null default 1 check(revision>0);
alter table mm_frota_ops.drivers add column revision integer not null default 1 check(revision>0);
grant select on mm_frota_ops.stores to mm_frota_writer;
create policy writer_read on mm_frota_ops.stores for select to mm_frota_writer using(true);
grant insert on mm_frota_ops.vehicles,mm_frota_ops.drivers,mm_frota_ops.vehicle_responsibles to mm_frota_writer;
grant update(plate,model,store_id,active,revision) on mm_frota_ops.vehicles to mm_frota_writer;
grant update(name,store_id,active,responsible_user_id,historical_responsible_user_id,revision) on mm_frota_ops.drivers to mm_frota_writer;
grant delete on mm_frota_ops.vehicle_responsibles to mm_frota_writer;
create policy writer_insert on mm_frota_ops.vehicles for insert to mm_frota_writer with check(true);
create policy writer_insert on mm_frota_ops.drivers for insert to mm_frota_writer with check(true);
create policy writer_update on mm_frota_ops.drivers for update to mm_frota_writer using(true) with check(true);
create policy writer_insert on mm_frota_ops.vehicle_responsibles for insert to mm_frota_writer with check(true);
create policy writer_delete on mm_frota_ops.vehicle_responsibles for delete to mm_frota_writer using(true);

-- Admin-only directory. The role intentionally cannot modify user identities.
grant create on schema mm_frota_write to mm_frota_writer;
create function mm_frota_write.user_directory() returns jsonb language plpgsql stable security definer set search_path='' as $$ begin
  if not mm_frota_ops.is_admin() then raise exception 'Access denied' using errcode='42501'; end if;
  return coalesce((select jsonb_agg(jsonb_build_object('id',u.id,'name',u.name,'role',m.role,'active',m.active,'storeId',m.store_id) order by u.id)
    from mm_frota_ops.users u join mm_frota_ops.memberships m on m.user_id=u.id),'[]'::jsonb);
end $$;
alter function mm_frota_write.user_directory() owner to mm_frota_writer;
revoke all on function mm_frota_write.user_directory() from public,anon,authenticated,service_role;
grant execute on function mm_frota_write.user_directory() to authenticated;

-- Single RLS-scoped view of the catalog and operational details for the UI.
-- No raw backups, usernames, password material, or direct write access.
create function mm_frota_api.read_ui_bundle() returns jsonb language plpgsql stable security invoker set search_path='' as $$
declare b jsonb;
begin
  b:=mm_frota_api.read_report_bundle();
  return jsonb_build_object('report',b,
    'stores',coalesce((select jsonb_agg(jsonb_build_object('id',id,'name',name,'active',active) order by id) from mm_frota_ops.stores),'[]'::jsonb),
    'vehicles',coalesce((select jsonb_agg(jsonb_build_object('id',v.id,'plate',v.plate,'model',v.model,'storeId',v.store_id,'active',v.active,'currentKm',v.current_km,'revision',v.revision,
      'status',coalesce((select case o.kind when 'route' then 'em_rota' else 'manutencao' end from mm_frota_ops.operations o where o.vehicle_id=v.id and o.status='em_andamento'),'disponivel'),
      'responsibleIds',coalesce((select jsonb_agg(a.user_id order by a.user_id) from mm_frota_ops.vehicle_responsibles a where a.vehicle_id=v.id),'[]'::jsonb)) order by v.id) from mm_frota_ops.vehicles v),'[]'::jsonb),
    'drivers',coalesce((select jsonb_agg(jsonb_build_object('id',d.id,'name',d.name,'storeId',d.store_id,'active',d.active,'revision',d.revision,'responsibleId',d.responsible_user_id,
      'busy',exists(select 1 from mm_frota_ops.operations o where o.driver_id=d.id and o.status='em_andamento')) order by d.id) from mm_frota_ops.drivers d
      where mm_frota_ops.is_admin() or d.responsible_user_id=mm_frota_ops.actor_id() or exists(select 1 from mm_frota_ops.memberships m where m.user_id=mm_frota_ops.actor_id() and m.store_id=d.store_id) or exists(select 1 from mm_frota_ops.vehicles v where v.store_id=d.store_id)),'[]'::jsonb),
    'routeDetails',coalesce((select jsonb_agg(jsonb_build_object('id',r.id,'origem',r.origem,'destino',r.destino,'observacoes',r.observacoes,'cancelReason',o.cancel_reason) order by r.id) from mm_frota_ops.routes r join mm_frota_ops.operations o on o.kind='route' and o.id=r.id),'[]'::jsonb),
    'maintenanceDetails',coalesce((select jsonb_agg(jsonb_build_object('id',id,'workshopName',workshop_name,'notes',notes) order by id) from mm_frota_ops.maintenances),'[]'::jsonb),
    'users',case when mm_frota_ops.is_admin() then mm_frota_write.user_directory() else '[]'::jsonb end);
end $$;
revoke all on function mm_frota_api.read_ui_bundle() from public,anon,authenticated,service_role;
grant execute on function mm_frota_api.read_ui_bundle() to authenticated;

-- Catalog commands share the fleet transaction lock and receipt ledger.
-- Administrators may create/edit/inactivate, never delete a historical row.
create function mm_frota_write.catalog_mutate(action text,request_id uuid,payload jsonb) returns jsonb
language plpgsql volatile security definer set search_path='' as $$
declare actor text; actor_name text; actor_store text; admin boolean; target_id text; target_collection text; store_key text; new_active boolean; expected integer;
v mm_frota_ops.vehicles%rowtype; d mm_frota_ops.drivers%rowtype; rec mm_frota_ops.write_receipts%rowtype;
before_data jsonb; after_data jsonb; result jsonb; responsible_ids text[]; responsible_id text; new_km numeric; new_plate text; new_model text; new_name text; allowed text[];
begin
  actor:=mm_frota_ops.actor_id();
  perform mm_frota_write.require(actor is not null and mm_frota_ops.active_actor(),'Access denied','42501');
  perform mm_frota_write.require(request_id is not null and jsonb_typeof(payload)='object' and octet_length(payload::text)<=20000,'Invalid command');
  allowed:=case action when 'vehicle.create' then array['plate','model','storeId','currentKm','active','responsibleIds']
    when 'vehicle.update' then array['id','expectedRevision','expectedKm','plate','model','storeId','currentKm','active','responsibleIds']
    when 'driver.create' then array['name','storeId','active','responsibleId']
    when 'driver.update' then array['id','expectedRevision','name','storeId','active','responsibleId'] else null end;
  perform mm_frota_write.require(allowed is not null and not exists(select 1 from jsonb_object_keys(payload) k where k<>all(allowed)),'Unknown command or field');
  perform pg_advisory_xact_lock(504681,1);
  select u.name,m.store_id,m.role='admin' into actor_name,actor_store,admin from mm_frota_ops.users u join mm_frota_ops.memberships m on m.user_id=u.id where u.id=actor and m.active;
  perform mm_frota_write.require(actor_name is not null and (admin or action like 'driver.%'),'Access denied','42501');
  select * into rec from mm_frota_ops.write_receipts w where w.actor_id=actor and w.request_id=catalog_mutate.request_id;
  if found then perform mm_frota_write.require(rec.action=action and rec.payload=payload,'Request identifier reused','23505'); return rec.result; end if;
  store_key:=mm_frota_write.txt(payload,'storeId',true,300);
  perform mm_frota_write.require(admin or store_key=actor_store,'Access denied','42501');
  perform mm_frota_write.require(exists(select 1 from mm_frota_ops.stores s where s.id=store_key and s.active),'Store unavailable');
  perform mm_frota_write.require(jsonb_typeof(payload->'active')='boolean','Invalid activation state'); new_active:=(payload->>'active')::boolean;
  target_id:=case when action like '%.create' then gen_random_uuid()::text else mm_frota_write.txt(payload,'id',true,300) end;
  if action like '%.update' then
    expected:=mm_frota_write.num(payload,'expectedRevision',1,2147483646);
    perform mm_frota_write.require(expected=(payload->>'expectedRevision')::numeric,'Invalid revision');
  end if;
  if action like 'vehicle.%' then
    target_collection:='vehicles';
    new_plate:=upper(btrim(mm_frota_write.txt(payload,'plate',true,30))); new_model:=btrim(mm_frota_write.txt(payload,'model',true,150));
    perform mm_frota_write.require(not exists(select 1 from mm_frota_ops.vehicles x where upper(replace(x.plate,'-',''))=replace(new_plate,'-','') and x.id<>target_id),'Duplicate plate','23505');
    new_km:=mm_frota_write.num(payload,'currentKm',0,1000000000);
    perform mm_frota_write.require(jsonb_typeof(payload->'responsibleIds')='array' and jsonb_array_length(payload->'responsibleIds')<=100,'Invalid responsible list');
    perform mm_frota_write.require(not exists(select 1 from jsonb_array_elements(payload->'responsibleIds') a where jsonb_typeof(a)<>'string'),'Invalid responsible ID');
    select coalesce(array_agg(distinct a),array[]::text[]) into responsible_ids from jsonb_array_elements_text(payload->'responsibleIds') a;
    perform mm_frota_write.require(not exists(select 1 from unnest(responsible_ids) x where not exists(select 1 from mm_frota_ops.memberships m where m.user_id=x and (m.active or (action='vehicle.update' and exists(select 1 from mm_frota_ops.vehicle_responsibles a where a.vehicle_id=target_id and a.user_id=x))))),'Invalid responsible');
    if action='vehicle.update' then
      select * into v from mm_frota_ops.vehicles where id=target_id for update;
      perform mm_frota_write.require(v.id is not null and v.revision=expected and jsonb_typeof(payload->'expectedKm') in ('number','null') and v.current_km is not distinct from (payload->>'expectedKm')::numeric,'Vehicle changed; reload','40001');
      perform mm_frota_write.require(not exists(select 1 from mm_frota_ops.operations o where o.vehicle_id=v.id and o.status='em_andamento'),'Vehicle reserved','23505');
      perform mm_frota_write.require(new_km>=coalesce(v.current_km,0),'KM below current odometer');
      before_data:=to_jsonb(v)||jsonb_build_object('responsibleIds',coalesce((select jsonb_agg(a.user_id order by a.user_id) from mm_frota_ops.vehicle_responsibles a where a.vehicle_id=v.id),'[]'::jsonb));
      update mm_frota_ops.vehicles set plate=new_plate,model=new_model,store_id=store_key,current_km=new_km,active=new_active,revision=revision+1 where id=target_id returning * into v;
      delete from mm_frota_ops.vehicle_responsibles where vehicle_id=target_id;
    else
      insert into mm_frota_ops.vehicles(id,plate,model,store_id,current_km,active) values(target_id,new_plate,new_model,store_key,new_km,new_active) returning * into v;
    end if;
    insert into mm_frota_ops.vehicle_responsibles(vehicle_id,user_id) select target_id,x from unnest(responsible_ids) x;
    after_data:=to_jsonb(v)||jsonb_build_object('responsibleIds',to_jsonb(responsible_ids));
  else
    target_collection:='drivers';
    new_name:=btrim(mm_frota_write.txt(payload,'name',true,150)); responsible_id:=mm_frota_write.txt(payload,'responsibleId',false,300);
    perform mm_frota_write.require(admin or responsible_id=actor,'Access denied','42501');
    perform mm_frota_write.require(responsible_id is null or exists(select 1 from mm_frota_ops.memberships m where m.user_id=responsible_id and m.active),'Invalid responsible');
    if action='driver.update' then
      select * into d from mm_frota_ops.drivers where id=target_id for update;
      perform mm_frota_write.require(admin or (d.responsible_user_id=actor and d.store_id=actor_store and d.store_id=store_key),'Access denied','42501');
      perform mm_frota_write.require(d.id is not null and d.revision=expected,'Driver changed; reload','40001');
      perform mm_frota_write.require(not exists(select 1 from mm_frota_ops.operations o where o.driver_id=d.id and o.status='em_andamento'),'Driver reserved','23505');
      before_data:=to_jsonb(d);
      update mm_frota_ops.drivers set name=new_name,store_id=store_key,active=new_active,responsible_user_id=responsible_id,historical_responsible_user_id=case when responsible_id is not null then null else historical_responsible_user_id end,revision=revision+1 where id=target_id returning * into d;
    else
      insert into mm_frota_ops.drivers(id,name,store_id,active,responsible_user_id) values(target_id,new_name,store_key,new_active,responsible_id) returning * into d;
    end if;
    after_data:=to_jsonb(d);
  end if;
  result:=jsonb_build_object('id',target_id,'record',after_data);
  insert into mm_frota_ops.audit_logs(id,target_collection,target_id,action,actor_id,actor_name,occurred_at,before_data,after_data) values(gen_random_uuid()::text,target_collection,target_id,action,actor,actor_name,clock_timestamp(),before_data,after_data);
  insert into mm_frota_ops.write_receipts(actor_id,request_id,action,payload,result) values(actor,request_id,action,payload,result);
  return result;
end $$;
alter function mm_frota_write.catalog_mutate(text,uuid,jsonb) owner to mm_frota_writer;
revoke create on schema mm_frota_write from mm_frota_writer;
revoke all on function mm_frota_write.catalog_mutate(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function mm_frota_write.catalog_mutate(text,uuid,jsonb) to authenticated;
create function mm_frota_api.execute_catalog_command(action text,request_id uuid,payload jsonb) returns jsonb language sql volatile security invoker set search_path='' as $$ select mm_frota_write.catalog_mutate(action,request_id,payload) $$;
revoke all on function mm_frota_api.execute_catalog_command(text,uuid,jsonb) from public,anon,authenticated,service_role;
grant execute on function mm_frota_api.execute_catalog_command(text,uuid,jsonb) to authenticated;
commit;
