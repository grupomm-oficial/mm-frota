-- Only synthetic data. The tests run in a disposable PostgreSQL service.
begin;
do $$
begin
  if exists (select 1 from pg_roles as r where r.rolname in ('anon','authenticated','service_role') and (
    has_schema_privilege(r.rolname, 'mm_frota_import', 'USAGE') or
    has_table_privilege(r.rolname, 'mm_frota_import.documents', 'SELECT') or
    has_table_privilege(r.rolname, 'mm_frota_import.documents', 'INSERT') or
    has_table_privilege(r.rolname, 'mm_frota_import.documents', 'UPDATE') or
    has_table_privilege(r.rolname, 'mm_frota_import.documents', 'DELETE')
  )) then raise exception 'Unexpected client archive access'; end if;
  if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='mm_frota_import' and c.relname in ('batches','documents') and c.relrowsecurity and c.relforcerowsecurity) <> 2 then
    raise exception 'Archive RLS not enforced'; end if;
end $$;
insert into mm_frota_import.batches(id, source_sha256, expected_documents)
values ('00000000-0000-4000-8000-000000000001', repeat('a',64), 2);
insert into mm_frota_import.documents values
('00000000-0000-4000-8000-000000000001','vehicles/fixture','vehicles','fixture',null,'{"t":"map","v":[["km",{"t":"integer","v":"9007199254740993"}]]}',repeat('b',64)),
('00000000-0000-4000-8000-000000000001','monthlySummaries/absent/versions/v1','monthlySummaries','v1','monthlySummaries/absent','{"t":"map","v":[["stamp",{"t":"timestamp","v":[100,123456789]}]]}',repeat('c',64));
do $$
begin
  if (select count(*) from mm_frota_import.documents) <> 2 then raise exception 'Fixture count incorrect'; end if;
  if (select typed_fields#>>'{v,0,1,v}' from mm_frota_import.documents where source_path='vehicles/fixture') <> '9007199254740993' then raise exception 'Lossy integer conversion'; end if;
  begin
    insert into mm_frota_import.documents select * from mm_frota_import.documents where source_path='vehicles/fixture';
    raise exception 'Duplicate accepted';
  exception when unique_violation then null; end;
  begin
    insert into mm_frota_import.documents values ('00000000-0000-4000-8000-000000000001','routes/bad','routes','bad','wrong/parent','{"t":"map","v":[]}',repeat('d',64));
    raise exception 'Invalid parent accepted';
  exception when check_violation then null; end;
end $$;
rollback;
