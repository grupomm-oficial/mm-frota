-- Homologation draft only. Execute against isolated PostgreSQL, never production.
-- The original Firestore snapshot stays outside PostgreSQL in encrypted storage.
begin;
create schema mm_frota_import;
revoke all on schema mm_frota_import from public, anon, authenticated, service_role;

create table mm_frota_import.batches (
  id uuid primary key,
  source_sha256 text not null check (source_sha256 ~ '^[0-9a-f]{64}$'),
  expected_documents integer not null check (expected_documents >= 0),
  created_at timestamptz not null default now(),
  verified_at timestamptz
);

create table mm_frota_import.documents (
  batch_id uuid not null references mm_frota_import.batches(id) on delete restrict,
  source_path text not null,
  root_collection text not null,
  document_id text not null,
  parent_document_path text,
  typed_fields jsonb not null,
  sha256 text not null check (sha256 ~ '^[0-9a-f]{64}$'),
  primary key (batch_id, source_path),
  check (source_path !~ '(^/|/$|//)' and cardinality(string_to_array(source_path, '/')) >= 2 and cardinality(string_to_array(source_path, '/')) % 2 = 0),
  check (root_collection = split_part(source_path, '/', 1)),
  check (document_id = split_part(source_path, '/', cardinality(string_to_array(source_path, '/')))),
  check ((cardinality(string_to_array(source_path, '/')) = 2 and parent_document_path is null) or
         (cardinality(string_to_array(source_path, '/')) > 2 and parent_document_path is not null and
          parent_document_path = array_to_string((string_to_array(source_path, '/'))[1:cardinality(string_to_array(source_path, '/'))-2], '/'))),
  check ((jsonb_typeof(typed_fields) = 'object' and typed_fields->>'t' = 'map' and jsonb_typeof(typed_fields->'v') = 'array') is true)
);
create index documents_batch_collection on mm_frota_import.documents(batch_id, root_collection);

alter table mm_frota_import.batches enable row level security;
alter table mm_frota_import.documents enable row level security;
alter table mm_frota_import.batches force row level security;
alter table mm_frota_import.documents force row level security;
-- No client policies, no API grants, no exposed views or callable functions.
revoke all on all tables in schema mm_frota_import from public, anon, authenticated, service_role;
commit;
