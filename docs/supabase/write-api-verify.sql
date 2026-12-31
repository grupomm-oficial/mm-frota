-- Run after HTTP fixtures; verify results and interlocks independently as owner.
do $$ begin
  if (select count(*) from mm_frota_ops.write_receipts)<>12 then raise exception 'Unexpected receipt count'; end if;
  if (select count(*) from mm_frota_ops.audit_logs where id<>'a1')<>(select count(*) from mm_frota_ops.write_receipts) then raise exception 'Audit/receipt mismatch'; end if;
  if (select current_km from mm_frota_ops.vehicles where id='v1')<>182 then raise exception 'Final vehicle KM mismatch'; end if;
  if (select count(*) from mm_frota_ops.monthly_versions where month_key='2026-12')<>4 then raise exception 'Lost monthly history'; end if;
  if exists(select 1 from mm_frota_ops.operations where vehicle_id='v1' and status='em_andamento') then raise exception 'Vehicle still reserved'; end if;
  if exists(select 1 from pg_roles where rolname='mm_frota_writer' and (rolsuper or rolcanlogin or rolbypassrls or rolcreaterole)) then raise exception 'Writer privileges too broad'; end if;
  if has_table_privilege('authenticated','mm_frota_ops.operations','INSERT') or has_table_privilege('authenticated','mm_frota_ops.write_receipts','SELECT') or has_table_privilege('mm_frota_writer','mm_frota_ops.audit_logs','DELETE') or has_table_privilege('mm_frota_writer','mm_frota_ops.memberships','UPDATE') then raise exception 'Unexpected direct privilege'; end if;
end $$;
\echo Atomic operations, receipts, audit and monthly history verified
