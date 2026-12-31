-- Synthetic data only. CI creates the auth.jwt() stand-in; never install it on Supabase.
begin;
set local search_path=mm_frota_ops,pg_catalog;
insert into identity_config values ('https://fixture.invalid','fixture');
insert into stores values ('s1','Loja A',true),('s2','Loja B',true);
insert into users values ('firebase-admin','Admin',null,null),('firebase-user','User',null,null),('other','Other',null,null),('inactive','Inactive',null,null);
insert into memberships values ('firebase-admin','admin',true,'s1'),('firebase-user','user',true,'s1'),('other','user',true,'s2'),('inactive','user',false,'s1');
insert into usernames values ('fixture-login','firebase-user','u@example.invalid');
insert into legacy_login_indexes values ('legacy-fixture-login','missing-profile','fixture@example.invalid','PROFILE_NOT_FOUND');
insert into legacy_monthly_summaries(month_key,total_cost,typed_snapshot) values ('2026-11',10,'{"t":"map","v":[]}'::jsonb);
insert into vehicles values ('v1','s1','FIX-1','Fixture',100,true),('v2','s2','FIX-2','Fixture',200,true),('v3','s1','FIX-3','Fixture',500,true),('v4','s1','FIX-4','Fixture',500,true);
insert into vehicle_responsibles values ('v1','firebase-user'),('v2','other'),('v1','inactive');
insert into drivers values ('d1','Driver A','s1',true,'firebase-user'),('d2','Driver B','s2',true,'other');
insert into operations(kind,id,vehicle_id,driver_id,store_id,responsible_user_id,status,start_km,start_at) values
 ('route','same-id','v1','d1','s1','firebase-user','em_andamento',100,now()),
 ('maintenance','same-id','v2',null,'s2','other','em_andamento',200,now());
insert into routes(id,origem,destino) values ('same-id','A','B');
insert into maintenances(id,type,cost) values ('same-id','preventiva',123.45);
insert into fuelings(id,vehicle_id,store_id,responsible_user_id,date,odometer_km,liters,price_per_l,total) values
 ('f1','v1','s1','firebase-user',now(),100,10,5.123,51.23),('f2','v2','s2','other',now(),200,10,5,50);
insert into monthly_summaries values ('2026-12',1);
insert into monthly_versions values ('2026-12',1,'rev-1','Initial','firebase-admin','Admin',now(),'{"total":51.23}');
insert into monthly_versions values ('2026-12',2,'rev-2','Correction','firebase-admin','Admin',now(),'{"total":101.23}');
update monthly_summaries set current_revision=2 where month_key='2026-12';
insert into audit_logs(id,target_collection,target_id,action,actor_id,occurred_at) values ('a1','routes','same-id','create','firebase-user',now());

do $$ begin
  begin
    insert into operations(kind,id,vehicle_id,store_id,status,start_km,start_at) values ('maintenance','collision','v1','s1','em_andamento',100,now());
    raise exception 'Vehicle double-booking accepted';
  exception when unique_violation then null; end;
  begin
    insert into operations(kind,id,vehicle_id,driver_id,store_id,status,start_km,start_at) values ('route','collision','v3','d1','s1','em_andamento',500,now());
    raise exception 'Driver double-booking accepted';
  exception when unique_violation then null; end;
  begin
    update operations set status='finalizada',end_km=99,end_at=now() where kind='route' and id='same-id';
    raise exception 'Decreasing route KM accepted';
  exception when check_violation then null; end;
  begin
    update operations set status='cancelada',canceled_at=now() where kind='route' and id='same-id';
    raise exception 'Cancellation without reason accepted';
  exception when check_violation then null; end;
  begin
    delete from vehicles where id='v1';
    raise exception 'History deletion accepted';
  exception when foreign_key_violation then null; end;
  begin
    update monthly_versions set reason='Rewrite' where revision=1;
    raise exception 'Revision rewrite accepted';
  exception when integrity_constraint_violation then null; end;
  begin
    delete from audit_logs where id='a1';
    raise exception 'Audit deletion accepted';
  exception when integrity_constraint_violation then null; end;
  begin
    update monthly_summaries set current_revision=99;
    set constraints current_version_exists immediate;
    raise exception 'Missing revision accepted';
  exception when foreign_key_violation then null; end;
  update operations set status='finalizada',end_km=155,end_at=now() where kind='route' and id='same-id';
  if (select distance_km from operations where kind='route' and id='same-id')<>55 then raise exception 'Distance incorrect'; end if;
  insert into operations(kind,id,vehicle_id,driver_id,store_id,responsible_user_id,status,start_km,start_at) values ('route','cancel-test','v1','d1','s1','firebase-user','em_andamento',155,now());
  update operations set status='cancelada',canceled_at=now(),cancel_reason='Fixture' where id='cancel-test';
  if (select end_km from operations where id='cancel-test') is not null then raise exception 'Cancellation changed KM'; end if;
  if (select count(*) from monthly_versions)<>2 then raise exception 'Lost version'; end if;
  begin delete from legacy_monthly_summaries; raise exception 'Legacy summary deletion accepted'; exception when integrity_constraint_violation then null; end;
  begin insert into operations(kind,id,historical_vehicle_id,driver_id,store_id,status,start_km,start_at) values ('route','badlegacy','deleted-vehicle','d1','s1','em_andamento',100,now()); raise exception 'Active orphan accepted'; exception when check_violation then null; end;
end $$;

set local role authenticated;
select set_config('request.jwt.claims','{"sub":"firebase-user","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ begin
  if (select count(*) from users)<>1 or (select count(*) from vehicles)<>1 or (select count(*) from operations)<>2 or (select count(*) from fuelings)<>1 or (select count(*) from drivers)<>2 or (select count(*) from routes)<>1 or (select count(*) from maintenances)<>0 then raise exception 'User scope mismatch'; end if;
  if (select count(*) from monthly_versions)<>0 or (select count(*) from audit_logs)<>0 then raise exception 'Admin data leaked'; end if;
  begin perform * from usernames; raise exception 'Login directory exposed'; exception when insufficient_privilege then null; end;
  begin perform * from legacy_login_indexes; raise exception 'Orphaned login exposed'; exception when insufficient_privilege then null; end;
  if (select count(*) from legacy_monthly_summaries)<>0 then raise exception 'Legacy summary exposed'; end if;
  begin update vehicles set current_km=0; raise exception 'Direct write exposed'; exception when insufficient_privilege then null; end;
  begin perform * from mm_frota_import.documents; raise exception 'Archive exposed'; exception when insufficient_privilege then null; end;
end $$;
select set_config('request.jwt.claims','{"sub":"other","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ begin if (select count(*) from vehicles)<>1 or (select id from vehicles)<>'v2' or (select count(*) from maintenances)<>1 or (select count(*) from routes)<>0 then raise exception 'Cross-store leak'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"inactive","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ begin if (select count(*) from users)<>1 or (select count(*) from vehicles)<>0 or (select count(*) from drivers)<>0 then raise exception 'Inactive access'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"firebase-admin","role":"authenticated","iss":"https://wrong.invalid","aud":"fixture"}',true);
do $$ begin if (select count(*) from users)<>0 or (select count(*) from audit_logs)<>0 then raise exception 'Untrusted issuer'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"firebase-admin","role":"authenticated","iss":"https://fixture.invalid","aud":"wrong"}',true);
do $$ begin if (select count(*) from vehicles)<>0 then raise exception 'Untrusted audience'; end if; end $$;
select set_config('request.jwt.claims','{"sub":"firebase-admin","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ begin
  if (select count(*) from users)<>4 or (select count(*) from vehicles)<>4 or (select count(*) from audit_logs)<>1 or (select count(*) from monthly_versions)<>2 then raise exception 'Admin scope incorrect'; end if;
  begin delete from monthly_versions; raise exception 'Admin direct write exposed'; exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin begin perform * from mm_frota_ops.vehicles; raise exception 'Anonymous access'; exception when insufficient_privilege then null; end; end $$;
reset role;
commit;
\echo Operational schema and RLS fixtures passed
