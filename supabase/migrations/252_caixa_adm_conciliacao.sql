-- 252_caixa_adm_conciliacao.sql
-- ============================================================
-- Conciliação do Caixa Administrativo (BPO › Caixa administrativo, Webposto).
-- O usuário marca ENTRADAS (ex.: sangrias) e SAÍDAS (ex.: depósito/transferência
-- para o banco) de uma conta caixa e concilia: as entradas ficam ligadas àquela(s)
-- saída(s). Os lançamentos vêm da API Quality (não ficam no banco), então o item
-- guarda a chave do lançamento:
--   item_chave = 'm:<movimentoContaCodigo>'            (movimento de conta)
--              | 'm:<movimentoContaCodigo>:s:<sangria>' (sangria aberta da transferência do turno)
-- + data/valor/descrição do momento da conciliação (para mostrar mesmo fora do período).
-- Um lançamento só entra em UMA conciliação (unique por rede + item_chave).
-- Acesso: só admin que vê a rede (cci_admin_ve_rede, migration 238).
-- Gravação atômica pela RPC cci_caixa_adm_conciliar (SECURITY INVOKER: vale a RLS).
-- Desfazer = delete da conciliação (cascade nos itens).
-- Idempotente. Rollback no fim.
-- ============================================================

create table if not exists public.cci_caixa_adm_conciliacao (
  id              uuid primary key default gen_random_uuid(),
  chave_api_id    uuid not null references public.chaves_api(id) on delete cascade,
  empresa_codigo  bigint not null,
  conta_codigo    bigint not null,
  total_entradas  numeric(14,2) not null default 0,
  total_saidas    numeric(14,2) not null default 0,
  observacao      text,
  criado_por      uuid default cci_jwt_usuario_id(),
  criado_por_nome text,
  criado_em       timestamptz not null default now()
);

create table if not exists public.cci_caixa_adm_conciliacao_item (
  id                     uuid primary key default gen_random_uuid(),
  conciliacao_id         uuid not null references public.cci_caixa_adm_conciliacao(id) on delete cascade,
  chave_api_id           uuid not null references public.chaves_api(id) on delete cascade,
  empresa_codigo         bigint not null,
  conta_codigo           bigint not null,
  item_chave             text not null,
  lado                   text not null check (lado in ('entrada', 'saida')),
  movimento_conta_codigo bigint,
  sangria_codigo         bigint,
  data                   date not null,
  valor                  numeric(14,2) not null,
  descricao              text,
  constraint cci_caixa_adm_conciliacao_item_uk unique (chave_api_id, item_chave)
);

create index if not exists cci_caixa_adm_conc_item_periodo_idx
  on public.cci_caixa_adm_conciliacao_item (chave_api_id, conta_codigo, data);
create index if not exists cci_caixa_adm_conc_item_conciliacao_idx
  on public.cci_caixa_adm_conciliacao_item (conciliacao_id);

alter table public.cci_caixa_adm_conciliacao enable row level security;
alter table public.cci_caixa_adm_conciliacao_item enable row level security;

drop policy if exists cci_caixa_adm_conciliacao_admin on public.cci_caixa_adm_conciliacao;
create policy cci_caixa_adm_conciliacao_admin on public.cci_caixa_adm_conciliacao
  for all
  using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null))
  with check (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null));

drop policy if exists cci_caixa_adm_conciliacao_item_admin on public.cci_caixa_adm_conciliacao_item;
create policy cci_caixa_adm_conciliacao_item_admin on public.cci_caixa_adm_conciliacao_item
  for all
  using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null))
  with check (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null));

revoke all on public.cci_caixa_adm_conciliacao, public.cci_caixa_adm_conciliacao_item from anon;
grant select, insert, delete on public.cci_caixa_adm_conciliacao, public.cci_caixa_adm_conciliacao_item to authenticated;
grant all on public.cci_caixa_adm_conciliacao, public.cci_caixa_adm_conciliacao_item to service_role;

-- Cria a conciliação + itens numa transação só. Exige ao menos uma entrada e uma saída.
-- p_itens: [{ item_chave, lado, movimento_conta_codigo, sangria_codigo, data, valor, descricao }]
-- Item já conciliado → erro de unique (23505), nada é gravado.
create or replace function public.cci_caixa_adm_conciliar(
  p_chave_api_id uuid, p_empresa_codigo bigint, p_conta_codigo bigint,
  p_itens jsonb, p_observacao text default null, p_criado_por_nome text default null
) returns uuid
language plpgsql security invoker set search_path = public as $$
declare
  v_id uuid;
  v_ent numeric(14,2);
  v_sai numeric(14,2);
begin
  if jsonb_typeof(p_itens) <> 'array' then raise exception 'itens inválidos'; end if;
  if not exists (select 1 from jsonb_array_elements(p_itens) e where e->>'lado' = 'entrada')
     or not exists (select 1 from jsonb_array_elements(p_itens) e where e->>'lado' = 'saida') then
    raise exception 'Marque ao menos uma entrada e uma saída';
  end if;

  select coalesce(sum((e->>'valor')::numeric) filter (where e->>'lado' = 'entrada'), 0),
         coalesce(sum((e->>'valor')::numeric) filter (where e->>'lado' = 'saida'), 0)
    into v_ent, v_sai
    from jsonb_array_elements(p_itens) e;

  insert into cci_caixa_adm_conciliacao
    (chave_api_id, empresa_codigo, conta_codigo, total_entradas, total_saidas, observacao, criado_por_nome)
  values (p_chave_api_id, p_empresa_codigo, p_conta_codigo, v_ent, v_sai, nullif(trim(p_observacao), ''), p_criado_por_nome)
  returning id into v_id;

  insert into cci_caixa_adm_conciliacao_item
    (conciliacao_id, chave_api_id, empresa_codigo, conta_codigo, item_chave, lado,
     movimento_conta_codigo, sangria_codigo, data, valor, descricao)
  select v_id, p_chave_api_id, p_empresa_codigo, p_conta_codigo, e->>'item_chave', e->>'lado',
         nullif(e->>'movimento_conta_codigo', '')::bigint, nullif(e->>'sangria_codigo', '')::bigint,
         (e->>'data')::date, (e->>'valor')::numeric, e->>'descricao'
    from jsonb_array_elements(p_itens) e;

  return v_id;
end
$$;
revoke execute on function public.cci_caixa_adm_conciliar(uuid, bigint, bigint, jsonb, text, text) from public;
grant  execute on function public.cci_caixa_adm_conciliar(uuid, bigint, bigint, jsonb, text, text) to authenticated, service_role;

-- Rollback:
-- drop function if exists public.cci_caixa_adm_conciliar(uuid, bigint, bigint, jsonb, text, text);
-- drop table if exists public.cci_caixa_adm_conciliacao_item;
-- drop table if exists public.cci_caixa_adm_conciliacao;
