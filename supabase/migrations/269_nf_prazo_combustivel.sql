-- ============================================================================
-- 269_nf_prazo_combustivel
--
-- Prazo de manifestação das NF-e de combustível (DECISIONS D37). Pelo Anexo II
-- do Ajuste SINIEF 7/2005, o posto revendedor que recebe combustível tem prazo
-- menor que os 90 dias gerais para a Confirmação da Operação: 20 dias na
-- operação interna e 35 na interestadual, contados da autorização.
--
-- O portal não recebe os itens da nota (nem a Quality nem o Autosystem mandam
-- NCM), então a nota de combustível é reconhecida pelo FORNECEDOR:
--
--  1) nf_fornecedor_combustivel: por rede, a raiz de CNPJ das distribuidoras de
--     combustível. Só a CCI (notas_fiscais, no escopo da rede) inclui/remove,
--     pela RPC nf_combustivel_fornecedor_salvar, com auditoria em
--     nf_regras_auditoria (campo 'fornecedor_combustivel').
--  2) nf_prazo_manifestacao_dias(cliente, cnpj do fornecedor, chave): 20 ou 35
--     para fornecedor de combustível da rede (interna = UF do emitente, nos 2
--     primeiros dígitos da chave, igual à UF da empresa; UF desconhecida conta
--     como interna, o prazo mais curto); 90 nos demais casos.
--  3) nf_prazos_manifestacao(clientes): prazo das notas ainda com o cliente, para
--     o selo da lista (RLS de nf_manifestacao vale: security invoker).
--  4) O job nf_alertar_prazo_manifestacao (268) passa a usar esse prazo.
--
-- Idempotente. Depende da 268.
-- ============================================================================

-- ─── 1) Fornecedores de combustível por rede ────────────────────────────────
create table if not exists nf_fornecedor_combustivel (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid references chaves_api(id) on delete cascade,
  as_rede_id   uuid references as_rede(id)    on delete cascade,
  cnpj_raiz text not null check (cnpj_raiz ~ '^\d{8}$'),
  nome text,
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  constraint nf_fornecedor_combustivel_rede_xor check ((chave_api_id is null) <> (as_rede_id is null))
);
comment on table nf_fornecedor_combustivel is 'Distribuidoras de combustível por rede (raiz de CNPJ): notas delas têm o prazo de manifestação do Anexo II (20/35 dias). Ver D37.';
create unique index if not exists uq_nf_forn_comb_wp on nf_fornecedor_combustivel (chave_api_id, cnpj_raiz) where chave_api_id is not null;
create unique index if not exists uq_nf_forn_comb_as on nf_fornecedor_combustivel (as_rede_id, cnpj_raiz)   where as_rede_id is not null;

alter table nf_fornecedor_combustivel enable row level security;
revoke all on nf_fornecedor_combustivel from anon;
revoke insert, update, delete on nf_fornecedor_combustivel from authenticated;
grant select on nf_fornecedor_combustivel to authenticated;
drop policy if exists nf_forn_comb_sel on nf_fornecedor_combustivel;
create policy nf_forn_comb_sel on nf_fornecedor_combustivel for select
  using ((cci_is_admin() and cci_admin_ve_rede(chave_api_id, as_rede_id)) or cci_rede_bate(chave_api_id, as_rede_id));

create or replace function nf_combustivel_fornecedor_salvar(p_chave_api_id uuid, p_as_rede_id uuid,
  p_cnpj text, p_nome text, p_incluir boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_raiz text := left(regexp_replace(coalesce(p_cnpj, ''), '\D', '', 'g'), 8);
  v_nome text := cci_usuario_atual_nome();
  v_existe boolean;
begin
  if not (cci_is_admin() and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
          and cci_admin_ve_rede(p_chave_api_id, p_as_rede_id)) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) altera os fornecedores de combustível da rede';
  end if;
  if (p_chave_api_id is null) = (p_as_rede_id is null) then raise exception 'Informe a rede Webposto OU a Autosystem'; end if;
  if length(v_raiz) <> 8 then raise exception 'CNPJ do fornecedor inválido'; end if;

  select exists (select 1 from nf_fornecedor_combustivel
                  where chave_api_id is not distinct from p_chave_api_id and as_rede_id is not distinct from p_as_rede_id
                    and cnpj_raiz = v_raiz) into v_existe;

  if p_incluir and not v_existe then
    insert into nf_fornecedor_combustivel (chave_api_id, as_rede_id, cnpj_raiz, nome, criado_por_nome)
    values (p_chave_api_id, p_as_rede_id, v_raiz, nullif(trim(coalesce(p_nome, '')), ''), v_nome);
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'fornecedor_combustivel', null, v_raiz || coalesce(' ' || nullif(trim(p_nome), ''), ''), v_nome);
  elsif not p_incluir and v_existe then
    delete from nf_fornecedor_combustivel
     where chave_api_id is not distinct from p_chave_api_id and as_rede_id is not distinct from p_as_rede_id
       and cnpj_raiz = v_raiz;
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'fornecedor_combustivel', v_raiz || coalesce(' ' || nullif(trim(p_nome), ''), ''), null, v_nome);
  end if;
end $$;
revoke execute on function nf_combustivel_fornecedor_salvar(uuid, uuid, text, text, boolean) from public, anon;
grant  execute on function nf_combustivel_fornecedor_salvar(uuid, uuid, text, text, boolean) to authenticated;

-- ─── 2) Prazo de uma nota ───────────────────────────────────────────────────
create or replace function cci_uf_codigo_ibge(p_uf text)
returns int language sql immutable as $$
  select case upper(trim(coalesce(p_uf, '')))
    when 'RO' then 11 when 'AC' then 12 when 'AM' then 13 when 'RR' then 14 when 'PA' then 15 when 'AP' then 16
    when 'TO' then 17 when 'MA' then 21 when 'PI' then 22 when 'CE' then 23 when 'RN' then 24 when 'PB' then 25
    when 'PE' then 26 when 'AL' then 27 when 'SE' then 28 when 'BA' then 29 when 'MG' then 31 when 'ES' then 32
    when 'RJ' then 33 when 'SP' then 35 when 'PR' then 41 when 'SC' then 42 when 'RS' then 43 when 'MS' then 50
    when 'MT' then 51 when 'GO' then 52 when 'DF' then 53 end
$$;

-- security definer: lê a lista da rede e a UF da empresa sem depender da RLS de
-- quem chama; devolve só o número de dias.
create or replace function nf_prazo_manifestacao_dias(p_cliente_id uuid, p_cnpj_fornecedor text, p_chave text)
returns int language sql stable security definer set search_path = public as $$
  select case
    when exists (
      select 1 from nf_fornecedor_combustivel f
       where f.cnpj_raiz = left(regexp_replace(coalesce(p_cnpj_fornecedor, ''), '\D', '', 'g'), 8)
         and (f.chave_api_id = c.chave_api_id or f.as_rede_id = c.as_rede_id))
    then case
      when cci_uf_codigo_ibge(c.estado) is not null
       and (case when length(regexp_replace(coalesce(p_chave, ''), '\D', '', 'g')) >= 2
                 then left(regexp_replace(p_chave, '\D', '', 'g'), 2)::int end) <> cci_uf_codigo_ibge(c.estado)
      then 35                                  -- interestadual
      else 20 end                              -- interna (ou UF desconhecida: o mais curto)
    else 90 end
    from clientes c where c.id = p_cliente_id
$$;
revoke execute on function nf_prazo_manifestacao_dias(uuid, text, text) from public, anon;
grant  execute on function nf_prazo_manifestacao_dias(uuid, text, text) to authenticated, service_role;

-- ─── 3) Prazos das notas com o cliente (selo da lista) ──────────────────────
create or replace function nf_prazos_manifestacao(p_cliente_ids uuid[])
returns table (nf_id uuid, prazo date, prazo_dias int, combustivel boolean)
language sql stable security invoker set search_path = public as $$
  select m.id, m.data_emissao + d.dias, d.dias, d.dias < 90
    from nf_manifestacao m
    cross join lateral (select coalesce(nf_prazo_manifestacao_dias(m.cliente_id, m.cnpj_fornecedor, m.chave_documento), 90) as dias) d
   where m.cliente_id = any(p_cliente_ids)
     and m.status_portal in ('pendente', 'em_preenchimento', 'devolvida')
     and m.data_emissao is not null
$$;
revoke execute on function nf_prazos_manifestacao(uuid[]) from public, anon;
grant  execute on function nf_prazos_manifestacao(uuid[]) to authenticated;

-- ─── 4) Job do alerta com o prazo da nota ───────────────────────────────────
drop function if exists nf_alertar_prazo_manifestacao(int, int);
create or replace function nf_alertar_prazo_manifestacao(p_antecedencia int default 5)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  v_n integer := 0;
begin
  -- 1) Cliente: notas com o cliente, por empresa
  for r in
    with base as (
      select m.id, m.cliente_id,
             m.data_emissao + nf_prazo_manifestacao_dias(m.cliente_id, m.cnpj_fornecedor, m.chave_documento) as prazo
        from nf_manifestacao m
        left join nf_sefaz_nota s on s.nf_manifestacao_id = m.id
       where m.status_portal in ('pendente', 'em_preenchimento', 'devolvida')
         and coalesce(m.situacao_manifestacao, 0) = 0
         and s.confirmacao_em is null
         and m.data_emissao is not null
         and m.data_emissao >= v_hoje - 90                     -- nenhum prazo passa de 90 dias
         and not exists (select 1 from nf_prazo_alerta a where a.nf_manifestacao_id = m.id and a.publico = 'cliente')
    ), alvo as (
      select * from base where prazo between v_hoje and v_hoje + p_antecedencia
    )
    select cliente_id, array_agg(id) as ids, count(*)::int as n, min(prazo) as primeiro
      from alvo group by cliente_id
  loop
    begin
      perform cci_notificar(
        array(select cci_usuarios_da_empresa(r.cliente_id, 'notas_fiscais')),
        'Notas perto do fim do prazo de manifestação',
        format('%s: %s %s o prazo legal de manifestação em até %s dias (a primeira em %s). Confira o recebimento e envie à CCI.',
               coalesce((select nome from clientes where id = r.cliente_id), 'Empresa'),
               r.n, case when r.n = 1 then 'nota vence' else 'notas vencem' end,
               p_antecedencia, to_char(r.primeiro, 'DD/MM')),
        'aviso',
        cci_prefixo_cliente(r.cliente_id) || '/financeiro/notas-fiscais');
    exception when others then
      raise warning 'nf_alertar_prazo_manifestacao (cliente %): %', r.cliente_id, sqlerrm;
    end;
    insert into nf_prazo_alerta (nf_manifestacao_id, publico)
    select unnest(r.ids), 'cliente' on conflict do nothing;
    v_n := v_n + r.n;
  end loop;

  -- 2) CCI: notas enviadas pelos clientes e ainda sem Confirmação
  with base as (
    select m.id, m.data_emissao + nf_prazo_manifestacao_dias(m.cliente_id, m.cnpj_fornecedor, m.chave_documento) as prazo
      from nf_manifestacao m
      left join nf_sefaz_nota s on s.nf_manifestacao_id = m.id
     where m.status_portal = 'enviada'
       and coalesce(m.situacao_manifestacao, 0) = 0
       and s.confirmacao_em is null
       and m.data_emissao is not null
       and m.data_emissao >= v_hoje - 90
       and not exists (select 1 from nf_prazo_alerta a where a.nf_manifestacao_id = m.id and a.publico = 'cci')
  )
  select array_agg(id) as ids, count(*)::int as n, min(prazo) as primeiro
    into r
    from base where prazo between v_hoje and v_hoje + p_antecedencia;
  if coalesce(r.n, 0) > 0 then
    begin
      perform cci_notificar(
        array(select cci_admins_com_permissao('notas_fiscais')),
        'Notas enviadas perto do fim do prazo de manifestação',
        format('%s %s pelos clientes %s o prazo legal de manifestação em até %s dias (a primeira em %s). Registre a Confirmação da Operação.',
               r.n, case when r.n = 1 then 'nota enviada' else 'notas enviadas' end,
               case when r.n = 1 then 'vence' else 'vencem' end, p_antecedencia, to_char(r.primeiro, 'DD/MM')),
        'aviso',
        '/admin/fiscal/manifestacao');
    exception when others then
      raise warning 'nf_alertar_prazo_manifestacao (cci): %', sqlerrm;
    end;
    insert into nf_prazo_alerta (nf_manifestacao_id, publico)
    select unnest(r.ids), 'cci' on conflict do nothing;
    v_n := v_n + r.n;
  end if;

  return v_n;
end $$;
revoke execute on function nf_alertar_prazo_manifestacao(int) from public, anon, authenticated;
-- O job da 268 ('select public.nf_alertar_prazo_manifestacao()') continua valendo.

-- ============================================================================
-- ROLLBACK: reaplicar a função da 268 (prazo fixo de 90 dias) e
--   drop function nf_prazos_manifestacao(uuid[]); drop function nf_prazo_manifestacao_dias(uuid, text, text);
--   drop function cci_uf_codigo_ibge(text); drop function nf_combustivel_fornecedor_salvar(uuid, uuid, text, text, boolean);
--   drop table nf_fornecedor_combustivel;
-- ============================================================================
