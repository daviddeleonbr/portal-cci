-- ============================================================================
-- 264_nf_manifestacao_fase4_sefaz
--
-- Manifestação de Notas — Fase 4 do porte do NotaOK: SEFAZ com o certificado
-- digital A1 das empresas (DECISIONS D33).
--
--  1) nf_certificado: um certificado A1 por RAIZ de CNPJ (8 dígitos — vale para a
--     matriz e as filiais). Só os metadados ficam na tabela (titular, CNPJ,
--     validade, UF); o arquivo .pfx (base64) e a senha ficam no Vault
--     (nf_cert_pfx_<raiz>, nf_cert_senha_<raiz>), como o certificado do Banco
--     Inter (186). Ler/gravar o segredo: só service_role (Edge nf-sefaz).
--  2) nf_sefaz_nota: o que o portal fez na SEFAZ por nota (Ciência, Confirmação,
--     última consulta, XML baixado). Não mexe em situacao_manifestacao (que é o
--     que o ERP informa).
--  3) nf_sefaz_bloqueio: CNPJ que a SEFAZ mandou esperar (656, consumo indevido).
--  4) Regra da rede ciencia_automatica (desligada): depois de cada sincronização,
--     o servidor dá a Ciência das notas novas (até 10 dias da emissão).
--
-- Idempotente. Depende da 263.
-- ============================================================================

-- ─── 1) Certificados ────────────────────────────────────────────────────────
create table if not exists nf_certificado (
  id uuid primary key default gen_random_uuid(),
  raiz text not null unique check (raiz ~ '^\d{8}$'),
  cnpj text not null check (cnpj ~ '^\d{14}$'),
  titular text,
  validade timestamptz not null,
  uf text not null default 'SP',
  atualizado_em timestamptz not null default now(),
  atualizado_por_nome text
);
comment on table nf_certificado is 'Certificado A1 por raiz de CNPJ (metadados). Arquivo e senha no Vault (nf_cert_pfx_/nf_cert_senha_<raiz>).';

alter table nf_certificado enable row level security;
revoke all on nf_certificado from anon;
drop policy if exists nf_certificado_sel on nf_certificado;
create policy nf_certificado_sel on nf_certificado for select using (cci_is_admin());
-- Escrita só pelas funções abaixo (service_role).

create or replace function nf_certificado_salvar(
  p_raiz text, p_cnpj text, p_titular text, p_validade timestamptz, p_uf text,
  p_pfx_b64 text, p_senha text, p_usuario_nome text default null)
returns void language plpgsql security definer set search_path = public, vault as $$
declare
  v_nome text; v_valor text; v_id uuid;
begin
  if p_raiz !~ '^\d{8}$' or p_cnpj !~ '^\d{14}$' or left(p_cnpj, 8) <> p_raiz then
    raise exception 'Raiz/CNPJ do certificado inválidos';
  end if;
  if coalesce(p_pfx_b64, '') = '' then raise exception 'Arquivo do certificado vazio'; end if;
  foreach v_nome in array array['nf_cert_pfx_' || p_raiz, 'nf_cert_senha_' || p_raiz] loop
    v_valor := case when v_nome like 'nf_cert_pfx_%' then p_pfx_b64 else coalesce(p_senha, '') end;
    select id into v_id from vault.secrets where name = v_nome;
    if v_id is null then
      perform vault.create_secret(v_valor, v_nome, 'Certificado A1 (Manifestação de Notas) — raiz ' || p_raiz);
    else
      perform vault.update_secret(v_id, v_valor);
    end if;
  end loop;
  insert into nf_certificado (raiz, cnpj, titular, validade, uf, atualizado_em, atualizado_por_nome)
  values (p_raiz, p_cnpj, p_titular, p_validade, upper(coalesce(nullif(trim(p_uf), ''), 'SP')), now(), p_usuario_nome)
  on conflict (raiz) do update set cnpj = excluded.cnpj, titular = excluded.titular, validade = excluded.validade,
    uf = excluded.uf, atualizado_em = now(), atualizado_por_nome = excluded.atualizado_por_nome;
end $$;

create or replace function nf_certificado_obter(p_raiz text)
returns table (cnpj text, titular text, validade timestamptz, uf text, pfx_b64 text, senha text)
language sql stable security definer set search_path = public, vault as $$
  select c.cnpj, c.titular, c.validade, c.uf,
         (select decrypted_secret from vault.decrypted_secrets where name = 'nf_cert_pfx_' || c.raiz),
         (select decrypted_secret from vault.decrypted_secrets where name = 'nf_cert_senha_' || c.raiz)
    from nf_certificado c where c.raiz = p_raiz
$$;

create or replace function nf_certificado_excluir(p_raiz text)
returns void language plpgsql security definer set search_path = public, vault as $$
begin
  delete from vault.secrets where name in ('nf_cert_pfx_' || p_raiz, 'nf_cert_senha_' || p_raiz);
  delete from nf_certificado where raiz = p_raiz;
end $$;

-- Primitivas de segredo: NUNCA expor a anon/authenticated (só a Edge Function).
revoke execute on function nf_certificado_salvar(text, text, text, timestamptz, text, text, text, text) from public, anon, authenticated;
revoke execute on function nf_certificado_obter(text)  from public, anon, authenticated;
revoke execute on function nf_certificado_excluir(text) from public, anon, authenticated;
grant  execute on function nf_certificado_salvar(text, text, text, timestamptz, text, text, text, text) to service_role;
grant  execute on function nf_certificado_obter(text)  to service_role;
grant  execute on function nf_certificado_excluir(text) to service_role;

-- ─── 2) O que o portal fez na SEFAZ, por nota ───────────────────────────────
create table if not exists nf_sefaz_nota (
  nf_manifestacao_id uuid primary key references nf_manifestacao(id) on delete cascade,
  ciencia_em timestamptz,
  ciencia_protocolo text,
  ciencia_automatica boolean,
  confirmacao_em timestamptz,
  confirmacao_protocolo text,
  recusa text,                  -- última recusa da SEFAZ a um evento (cStat + motivo)
  consulta_em timestamptz,      -- última consulta à Distribuição DF-e (limite de 1/min por nota)
  consulta_resultado text,
  xml_em timestamptz,
  atualizado_em timestamptz not null default now()
);
alter table nf_sefaz_nota enable row level security;
revoke all on nf_sefaz_nota from anon;
drop policy if exists nf_sefaz_nota_sel on nf_sefaz_nota;
create policy nf_sefaz_nota_sel on nf_sefaz_nota for select using (cci_pode_ver_manifestacao(nf_manifestacao_id));
-- Escrita: Edge (service_role).

create table if not exists nf_sefaz_bloqueio (
  cnpj text primary key,
  bloqueado_ate timestamptz not null,
  motivo text
);
alter table nf_sefaz_bloqueio enable row level security;          -- sem policies de propósito
revoke all on nf_sefaz_bloqueio from public, anon, authenticated;

-- ─── 3) Regra: Ciência automática quando a nota chega ───────────────────────
alter table nf_regras_rede add column if not exists ciencia_automatica boolean not null default false;
comment on column nf_regras_rede.ciencia_automatica is 'Depois de cada sincronização, o portal dá a Ciência da Operação das notas novas (até 10 dias), se houver certificado.';

drop function if exists nf_regras_salvar(uuid, uuid, boolean, boolean, boolean);
create or replace function nf_regras_salvar(p_chave_api_id uuid, p_as_rede_id uuid,
  p_travar_itens boolean, p_exigir_produto_erp boolean, p_conferencia_xml boolean default null,
  p_ciencia_automatica boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r nf_regras_rede;
  v_nome text := cci_usuario_atual_nome();
  v_xml boolean; v_cie boolean;
begin
  if not (cci_is_admin() and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
          and cci_admin_ve_rede(p_chave_api_id, p_as_rede_id)) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) altera as regras da rede';
  end if;
  if (p_chave_api_id is null) = (p_as_rede_id is null) then raise exception 'Informe a rede Webposto OU a Autosystem'; end if;

  select * into r from nf_regras_rede
   where chave_api_id is not distinct from p_chave_api_id and as_rede_id is not distinct from p_as_rede_id
   for update;
  v_xml := coalesce(p_conferencia_xml, r.conferencia_xml, false);
  v_cie := coalesce(p_ciencia_automatica, r.ciencia_automatica, false);

  if coalesce(r.travar_itens_incompletos, false) is distinct from coalesce(p_travar_itens, false) then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'travar_itens_incompletos',
            coalesce(r.travar_itens_incompletos, false)::text, coalesce(p_travar_itens, false)::text, v_nome);
  end if;
  if coalesce(r.exigir_produto_erp, false) is distinct from coalesce(p_exigir_produto_erp, false) then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'exigir_produto_erp',
            coalesce(r.exigir_produto_erp, false)::text, coalesce(p_exigir_produto_erp, false)::text, v_nome);
  end if;
  if coalesce(r.conferencia_xml, false) is distinct from v_xml then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'conferencia_xml', coalesce(r.conferencia_xml, false)::text, v_xml::text, v_nome);
  end if;
  if coalesce(r.ciencia_automatica, false) is distinct from v_cie then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'ciencia_automatica', coalesce(r.ciencia_automatica, false)::text, v_cie::text, v_nome);
  end if;

  if r.id is null then
    insert into nf_regras_rede (chave_api_id, as_rede_id, travar_itens_incompletos, exigir_produto_erp,
                                conferencia_xml, ciencia_automatica, atualizado_por_nome)
    values (p_chave_api_id, p_as_rede_id, coalesce(p_travar_itens, false), coalesce(p_exigir_produto_erp, false),
            v_xml, v_cie, v_nome);
  else
    update nf_regras_rede set travar_itens_incompletos = coalesce(p_travar_itens, false),
           exigir_produto_erp = coalesce(p_exigir_produto_erp, false), conferencia_xml = v_xml,
           ciencia_automatica = v_cie, atualizado_em = now(), atualizado_por_nome = v_nome
     where id = r.id;
  end if;
end $$;
revoke execute on function nf_regras_salvar(uuid, uuid, boolean, boolean, boolean, boolean) from public, anon;
grant  execute on function nf_regras_salvar(uuid, uuid, boolean, boolean, boolean, boolean) to authenticated;

-- ─── 4) Tempo real ──────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['nf_sefaz_nota'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
