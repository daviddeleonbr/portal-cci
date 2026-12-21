-- ============================================================================
-- 267_nf_certificado_uso
--
-- Registro de uso do certificado digital A1 (DECISIONS D35). Cada vez que um
-- servidor do portal abre o certificado de uma raiz de CNPJ para falar com a
-- SEFAZ ou com o ADN da NFS-e, grava aqui: quando, para quê, quem (ou se foi
-- automático), a nota envolvida e o resultado. Também o cadastro e a remoção do
-- certificado. É o registro que o contrato de BPO promete fornecer ao cliente
-- ("registro de uso do certificado, com data, hora, usuário e finalidade").
--
--  - Escrita só pelas Edge Functions (service_role): nf-sefaz, nf-xml,
--    nf-manifestacao-sync (Ciência automática) e nfse-sync.
--  - Leitura: admin (mesma regra de nf_certificado).
--  - Só inclusão: UPDATE, DELETE e TRUNCATE são recusados pelo banco, para o
--    registro valer como prova. Sem FK de propósito: apagar uma nota, empresa
--    ou certificado não pode apagar nem alterar o registro.
--
-- Idempotente. Depende da 264 (nf_certificado) e da 266 (nfse_documento).
-- ============================================================================

create table if not exists nf_certificado_uso (
  id bigint generated always as identity primary key,
  criado_em timestamptz not null default now(),
  raiz text not null check (raiz ~ '^\d{8}$'),
  cnpj text check (cnpj is null or cnpj ~ '^\d{14}$'),          -- empresa em nome de quem o certificado foi usado
  cliente_id uuid,                                                -- empresa do portal (sem FK)
  finalidade text not null check (finalidade in (
    'ciencia', 'confirmacao', 'consulta_xml',                     -- Manifestação (SEFAZ)
    'nfse_distribuicao', 'nfse_pdf', 'nfse_diagnostico',          -- NFS-e de serviços (ADN)
    'cadastro', 'remocao')),                                      -- gestão do certificado
  resultado text not null check (resultado in ('ok', 'recusado', 'erro')),
  automatico boolean not null default false,                      -- Ciência automática, cron da NFS-e
  usuario_id uuid,
  usuario_nome text,
  usuario_tipo text check (usuario_tipo is null or usuario_tipo in ('admin', 'cliente', 'sistema')),
  nf_manifestacao_id uuid,                                        -- sem FK
  nfse_documento_id uuid,                                         -- sem FK
  chave text,                                                     -- chave de acesso da nota, quando houver
  detalhe text                                                    -- protocolo, cStat/motivo, resumo da execução
);
comment on table nf_certificado_uso is
  'Registro de uso do certificado A1 (só inclusão). Escrito pelas Edge Functions; lido pelo admin. Ver DECISIONS D35.';

create index if not exists nf_certificado_uso_raiz_idx on nf_certificado_uso (raiz, criado_em desc);
create index if not exists nf_certificado_uso_criado_idx on nf_certificado_uso (criado_em desc);
create index if not exists nf_certificado_uso_nf_idx on nf_certificado_uso (nf_manifestacao_id) where nf_manifestacao_id is not null;

-- ─── Acesso ─────────────────────────────────────────────────────────────────
alter table nf_certificado_uso enable row level security;
revoke all on nf_certificado_uso from public, anon, authenticated;
grant select on nf_certificado_uso to authenticated;
drop policy if exists nf_certificado_uso_sel on nf_certificado_uso;
create policy nf_certificado_uso_sel on nf_certificado_uso for select using (cci_is_admin());
-- Inclusão: service_role (Edge Functions), que ignora RLS.

-- ─── Só inclusão ────────────────────────────────────────────────────────────
create or replace function nf_certificado_uso_imutavel()
returns trigger language plpgsql as $$
begin
  raise exception 'O registro de uso do certificado não pode ser alterado nem apagado.';
end $$;

drop trigger if exists trg_nf_certificado_uso_imutavel on nf_certificado_uso;
create trigger trg_nf_certificado_uso_imutavel
  before update or delete on nf_certificado_uso
  for each row execute function nf_certificado_uso_imutavel();

drop trigger if exists trg_nf_certificado_uso_sem_truncate on nf_certificado_uso;
create trigger trg_nf_certificado_uso_sem_truncate
  before truncate on nf_certificado_uso
  for each statement execute function nf_certificado_uso_imutavel();
