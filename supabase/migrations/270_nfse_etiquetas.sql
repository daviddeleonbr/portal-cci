-- ============================================================================
-- 270 · Etiquetas nas NFS-e de serviços (Contas a pagar › aba "Serviços")
--
-- Marcadores livres por nota ("Lançado no sistema", "Sem boleto", "Pago"…) para
-- o BPO acompanhar o que já foi tratado.
--
--   nfse_etiqueta            catálogo GLOBAL (mesmas etiquetas em todas as redes);
--                            só a CCI cria/edita/exclui
--   nfse_documento_etiqueta  etiqueta aplicada numa nota; CCI e quem vê a empresa
--                            aplicam e retiram (cliente_id repetido p/ a RLS)
-- ============================================================================

-- ─── 1) Catálogo ────────────────────────────────────────────────────────────
create table if not exists nfse_etiqueta (
  id uuid primary key default gen_random_uuid(),
  nome text not null check (length(btrim(nome)) between 1 and 40),
  cor text not null default 'cinza'
    check (cor in ('verde', 'ambar', 'azul', 'vermelho', 'roxo', 'laranja', 'turquesa', 'cinza')),
  ordem int not null default 0,
  criado_em timestamptz not null default now()
);
create unique index if not exists uq_nfse_etiqueta_nome on nfse_etiqueta (lower(btrim(nome)));
comment on table nfse_etiqueta is 'Catálogo global de etiquetas das NFS-e de serviços; só a CCI edita (migration 270).';

insert into nfse_etiqueta (nome, cor, ordem) values
  ('Lançado no sistema', 'verde', 1),
  ('Sem boleto', 'ambar', 2),
  ('Pago', 'azul', 3),
  ('Conferir', 'vermelho', 4)
on conflict do nothing;

-- ─── 2) Etiqueta aplicada numa nota ─────────────────────────────────────────
create table if not exists nfse_documento_etiqueta (
  documento_id uuid not null references nfse_documento(id) on delete cascade,
  etiqueta_id uuid not null references nfse_etiqueta(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete cascade,  -- = nfse_documento.cliente_id
  criado_por uuid default cci_jwt_usuario_id(),
  criado_por_nome text,
  criado_em timestamptz not null default now(),
  primary key (documento_id, etiqueta_id)
);
create index if not exists idx_nfse_doc_etq_cliente on nfse_documento_etiqueta (cliente_id);
comment on table nfse_documento_etiqueta is 'Etiquetas aplicadas nas NFS-e (migration 270).';

-- ─── 3) RLS ─────────────────────────────────────────────────────────────────
alter table nfse_etiqueta enable row level security;
alter table nfse_documento_etiqueta enable row level security;
revoke all on nfse_etiqueta, nfse_documento_etiqueta from anon;

-- Catálogo: lê quem está logado (CCI ou cliente de alguma rede); escreve só a CCI
drop policy if exists nfse_etiqueta_sel on nfse_etiqueta;
create policy nfse_etiqueta_sel on nfse_etiqueta for select
  using (cci_is_admin() or cci_jwt_chave_api_id() is not null or cci_jwt_as_rede_id() is not null);
drop policy if exists nfse_etiqueta_adm on nfse_etiqueta;
create policy nfse_etiqueta_adm on nfse_etiqueta for all
  using (cci_is_admin()) with check (cci_is_admin());

-- Aplicadas: por empresa; o cliente_id tem que ser o da própria nota
drop policy if exists nfse_doc_etq_sel on nfse_documento_etiqueta;
create policy nfse_doc_etq_sel on nfse_documento_etiqueta for select
  using (cci_is_admin() or cci_pode_ver_cliente(cliente_id));
drop policy if exists nfse_doc_etq_ins on nfse_documento_etiqueta;
create policy nfse_doc_etq_ins on nfse_documento_etiqueta for insert
  with check (
    (cci_is_admin() or cci_pode_ver_cliente(cliente_id))
    and exists (select 1 from nfse_documento d where d.id = documento_id and d.cliente_id = nfse_documento_etiqueta.cliente_id)
  );
drop policy if exists nfse_doc_etq_del on nfse_documento_etiqueta;
create policy nfse_doc_etq_del on nfse_documento_etiqueta for delete
  using (cci_is_admin() or cci_pode_ver_cliente(cliente_id));

grant select, insert, update, delete on nfse_etiqueta to authenticated;
grant select, insert, delete on nfse_documento_etiqueta to authenticated;
