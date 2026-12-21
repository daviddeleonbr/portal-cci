-- ============================================================================
-- 266 · NFS-e de serviços (Contas a pagar › aba "Serviços")
--
-- Notas de serviço em que a empresa do cliente aparece (tomador, prestador ou
-- intermediário), trazidas da Distribuição DF-e da NFS-e Nacional (ADN,
-- GET /contribuintes/DFe/{NSU}?cnpjConsulta=...) com o certificado A1 da RAIZ do
-- CNPJ (o mesmo da Manifestação de Notas, nf_certificado / Vault — migration 264).
-- A chamada passa pela ponte Node na Vercel (api/sefaz.js), como a SEFAZ.
--
--   nfse_documento     uma linha por nota e empresa (XML completo junto)
--   nfse_evento        eventos recebidos (cancelamento/substituição), mesmo
--                      quando chegam antes da nota
--   nfse_sync_empresa  último NSU lido e situação da última sincronização
--
-- Escrita só pela Edge Function nfse-sync (service_role). Leitura: CCI e quem
-- vê a empresa (cci_pode_ver_cliente). Sincronização automática pelo pg_cron.
-- ============================================================================

-- ─── 1) Notas ───────────────────────────────────────────────────────────────
create table if not exists nfse_documento (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  chave text not null,                                  -- chave de acesso da NFS-e (50 dígitos)
  nsu bigint,
  papel text not null check (papel in ('tomador', 'prestador', 'intermediario')),
  numero text,
  data_emissao timestamptz,
  data_competencia date,
  prestador_cnpj text,
  prestador_nome text,
  tomador_doc text,
  tomador_nome text,
  municipio text,
  codigo_servico text,
  descricao_servico text,
  valor_servico numeric(15, 2),
  valor_liquido numeric(15, 2),
  valor_iss numeric(15, 2),
  iss_retido boolean,
  valor_retencoes numeric(15, 2),
  situacao text not null default 'normal' check (situacao in ('normal', 'cancelada', 'substituida')),
  situacao_em timestamptz,
  xml text,
  criado_em timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  unique (cliente_id, chave)
);
comment on table nfse_documento is 'NFS-e da Distribuição Nacional (ADN) por empresa; escrita só pela Edge nfse-sync (migration 266).';
create index if not exists idx_nfse_doc_cliente_emissao on nfse_documento (cliente_id, data_emissao desc);
create index if not exists idx_nfse_doc_chave on nfse_documento (chave);

-- ─── 2) Eventos ─────────────────────────────────────────────────────────────
create table if not exists nfse_evento (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  chave text not null,                                  -- chave da NFS-e do evento
  tipo_evento text not null,                            -- ex.: 101101 cancelamento, 105102 substituição
  nsu bigint,
  data_evento timestamptz,
  xml text,
  criado_em timestamptz not null default now(),
  unique (cliente_id, chave, tipo_evento)
);
comment on table nfse_evento is 'Eventos de NFS-e recebidos pela Distribuição Nacional (migration 266).';

-- ─── 3) Situação da sincronização por empresa ───────────────────────────────
create table if not exists nfse_sync_empresa (
  cliente_id uuid primary key references clientes(id) on delete cascade,
  ultimo_nsu bigint not null default 0,
  em_andamento_desde timestamptz,
  ultimo_sync_em timestamptz,
  ultimo_ok boolean,
  mensagem text,
  novas int not null default 0,
  atualizado_em timestamptz not null default now()
);
comment on table nfse_sync_empresa is 'Último NSU lido do ADN e situação da sincronização de NFS-e por empresa (migration 266).';

-- ─── 4) RLS: leitura por empresa; escrita só service_role ───────────────────
do $$
declare t text;
begin
  foreach t in array array['nfse_documento', 'nfse_evento', 'nfse_sync_empresa'] loop
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from anon', t);
    execute format('drop policy if exists %I on %I', t || '_sel', t);
    execute format('create policy %I on %I for select using (cci_is_admin() or cci_pode_ver_cliente(cliente_id))', t || '_sel', t);
  end loop;
end $$;
grant select on nfse_documento, nfse_evento, nfse_sync_empresa to authenticated;

-- ─── 5) pg_cron: sincroniza as redes com certificado, 3x ao dia ─────────────
-- Uma chamada da Edge por rede (pg_net é assíncrono). Só redes com ao menos uma
-- empresa ativa cuja raiz de CNPJ tem certificado A1 cadastrado.
create or replace function cci_nfse_sync_disparar()
returns int language plpgsql security definer set search_path = public as $$
declare
  c_url constant text := 'https://tyfqqezwekzycfmhehfk.supabase.co/functions/v1/nfse-sync';
  v_key text;
  r record;
  v_qtd int := 0;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null then
    raise warning 'cci_nfse_sync_disparar: service_role_key ausente no vault';
    return 0;
  end if;
  for r in
    select distinct c.chave_api_id, c.as_rede_id
      from clientes c
      join nf_certificado nc on nc.raiz = left(regexp_replace(coalesce(c.cnpj, ''), '\D', '', 'g'), 8)
     where c.status = 'ativo'
       and (c.chave_api_id is not null or c.as_rede_id is not null)
       and nc.validade > now()
  loop
    perform net.http_post(
      url := c_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      body := jsonb_build_object('chave_api_id', r.chave_api_id, 'as_rede_id', r.as_rede_id, 'origem', 'cron'),
      timeout_milliseconds := 300000);
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end $$;
revoke execute on function cci_nfse_sync_disparar() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nfse_sync') then
    perform cron.unschedule('nfse_sync');
  end if;
  -- 07h, 12h e 18h de Brasília (10, 15 e 21 UTC)
  perform cron.schedule('nfse_sync', '41 10,15,21 * * *', 'select public.cci_nfse_sync_disparar()');
end $$;
