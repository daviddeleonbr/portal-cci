-- 257_pendencia_anexos.sql
-- ============================================================
-- Pendências › anexos (print, imagem ou arquivo) enviados junto com a pendência.
--
--   cci_pendencia_anexo   um registro por arquivo; resposta_id nulo = anexo da
--                         própria pendência (enviado pela CCI). resposta_id fica
--                         pronto p/ anexos nas respostas da conversa.
--   bucket pendencias-anexos (privado): caminho {pendencia_id}/{uuid}.ext
--
-- RLS: lê quem vê a pendência (cci_pode_ver_pendencia, migration 246 — mesma
-- regra de rede/empresa/destinatários). Grava: admin; o cliente só anexos de
-- resposta. Apagar: só admin (a conversa é o registro do que foi informado).
-- ============================================================

create table if not exists cci_pendencia_anexo (
  id            uuid primary key default gen_random_uuid(),
  pendencia_id  uuid not null references cci_pendencias(id) on delete cascade,
  resposta_id   uuid references cci_pendencia_resposta(id) on delete cascade,
  nome          text not null,
  storage_path  text not null unique,
  mime          text,
  tamanho       bigint,
  criado_por    uuid default cci_jwt_usuario_id(),
  criado_em     timestamptz not null default now()
);
create index if not exists idx_pendencia_anexo_pend on cci_pendencia_anexo(pendencia_id);

alter table cci_pendencia_anexo enable row level security;

drop policy if exists pendencia_anexo_sel on cci_pendencia_anexo;
create policy pendencia_anexo_sel on cci_pendencia_anexo
  for select using (cci_pode_ver_pendencia(pendencia_id));
drop policy if exists pendencia_anexo_ins on cci_pendencia_anexo;
create policy pendencia_anexo_ins on cci_pendencia_anexo
  for insert with check (cci_pode_ver_pendencia(pendencia_id) and (cci_is_admin() or resposta_id is not null));
drop policy if exists pendencia_anexo_del on cci_pendencia_anexo;
create policy pendencia_anexo_del on cci_pendencia_anexo
  for delete using (cci_is_admin());

revoke all on cci_pendencia_anexo from anon;
grant select, insert, delete on cci_pendencia_anexo to authenticated;

-- ─── Storage ──────────────────────────────────────────────────
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pendencias-anexos', 'pendencias-anexos', false, 15728640,
        array['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic',
              'application/pdf', 'text/csv', 'text/plain', 'text/xml', 'application/xml',
              'application/zip', 'application/x-zip-compressed', 'application/octet-stream',
              'application/vnd.ms-excel',
              'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
              'application/msword',
              'application/vnd.openxmlformats-officedocument.wordprocessingml.document'])
on conflict (id) do update set public = false, file_size_limit = excluded.file_size_limit,
  allowed_mime_types = excluded.allowed_mime_types;

-- Caminho {pendencia_id}/{arquivo}: só quem vê a pendência lê/grava.
create or replace function cci_pendencia_visivel_path(p_name text)
returns boolean language sql stable security definer set search_path = public
as $$
  select exists (select 1 from cci_pendencias p
                 where p.id::text = split_part(p_name, '/', 1) and cci_pode_ver_pendencia(p.id))
$$;
revoke execute on function cci_pendencia_visivel_path(text) from public, anon;
grant  execute on function cci_pendencia_visivel_path(text) to authenticated, service_role;

drop policy if exists pendencias_anexos_sel on storage.objects;
create policy pendencias_anexos_sel on storage.objects for select
  using (bucket_id = 'pendencias-anexos' and cci_pendencia_visivel_path(name));
drop policy if exists pendencias_anexos_ins on storage.objects;
create policy pendencias_anexos_ins on storage.objects for insert
  with check (bucket_id = 'pendencias-anexos' and cci_pendencia_visivel_path(name));
drop policy if exists pendencias_anexos_del on storage.objects;
create policy pendencias_anexos_del on storage.objects for delete
  using (bucket_id = 'pendencias-anexos' and cci_is_admin());

-- Tempo real: o anexo sobe logo depois da pendência; a tela do cliente recarrega quando chega.
do $$
begin
  begin alter publication supabase_realtime add table public.cci_pendencia_anexo; exception when duplicate_object then null; end;
end$$;
