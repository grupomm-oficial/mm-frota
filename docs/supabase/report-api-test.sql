-- Synthetic report fixtures. Only for the disposable database.
begin;
set local search_path=mm_frota_ops,pg_catalog;
update vehicles set store_id='s1' where id='v1';
update operations set vehicle_plate='HIST-1',vehicle_model='Historic model',store_id='s2',
  driver_name='Driver A',responsible_user_name='User',start_at='2026-12-10T12:00:00Z',end_at='2026-12-10T15:00:00Z'
  where kind='route' and id='same-id';
update operations set vehicle_plate='FIX-1',vehicle_model='Fixture',driver_name='Driver A',responsible_user_name='User',
  start_at='2026-12-11T12:00:00Z',canceled_at='2026-12-11T13:00:00Z' where id='cancel-test';
update operations set vehicle_plate='FIX-2',vehicle_model='Fixture',responsible_user_name='Other',
  start_at='2026-12-12T12:00:00Z' where kind='maintenance';
update fuelings set vehicle_plate='FIX-1',vehicle_model='Fixture',date='2026-12-10T10:00:00Z',responsible_user_name='User' where id='f1';
update fuelings set vehicle_plate='FIX-2',vehicle_model='Fixture',date='2026-12-12T10:00:00Z',responsible_user_name='Other' where id='f2';
commit;

-- The read API must not bypass underlying RLS, reveal other users or read the archive.
begin;
set local role authenticated;
select set_config('request.jwt.claims','{"sub":"firebase-user","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ declare b jsonb; begin
  b:=mm_frota_api.read_report_bundle();
  if b->'profile'->>'id'<>'firebase-user' or jsonb_array_length(b->'vehicles')<>1
      or jsonb_array_length(b->'routes')<>2 or jsonb_array_length(b->'fuelings')<>1
      or jsonb_array_length(b->'maintenances')<>0 then raise exception 'Report scope mismatch'; end if;
  if not exists(select 1 from jsonb_array_elements(b->'routes') r where r->>'id'='same-id' and r->>'store_id'='s2' and r->>'vehicle_plate'='HIST-1') then raise exception 'Historical snapshot changed'; end if;
  if b ? 'audit_logs' or b ? 'usernames' or b ? 'documents' then raise exception 'Private data exposed'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"firebase-admin","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ declare b jsonb; begin
  b:=mm_frota_api.read_report_bundle();
  if jsonb_array_length(b->'vehicles')<>4 or jsonb_array_length(b->'fuelings')<>2 or jsonb_array_length(b->'maintenances')<>1 then raise exception 'Admin report scope mismatch'; end if;
end $$;
select set_config('request.jwt.claims','{"sub":"inactive","role":"authenticated","iss":"https://fixture.invalid","aud":"fixture"}',true);
do $$ begin begin perform mm_frota_api.read_report_bundle(); raise exception 'Inactive access'; exception when insufficient_privilege then null; end; end $$;
select set_config('request.jwt.claims','{"sub":"firebase-admin","role":"authenticated","iss":"https://untrusted.invalid","aud":"fixture"}',true);
do $$ begin begin perform mm_frota_api.read_report_bundle(); raise exception 'Untrusted access'; exception when insufficient_privilege then null; end; end $$;
reset role;
set local role anon;
do $$ begin begin perform mm_frota_api.read_report_bundle(); raise exception 'Anonymous access'; exception when insufficient_privilege then null; end; end $$;
rollback;
\echo Report API SQL and RLS fixtures passed
