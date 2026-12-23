-- ============================================================================
-- 272_bpo_cobranca
--
-- Demonstrativo mensal de cobrança do BPO (DECISIONS D38). O contrato de BPO
-- cobra, por empresa (CNPJ): parcela fixa + contas bancárias conciliadas no
-- período + notas lançadas no período, e manda a CCI enviar todo mês o
-- demonstrativo com as contas e a relação das notas.
--
--  1) bpo_cobranca_termo: termos de cobrança da empresa (início, dia de fim do
--     período de apuração, itens da parcela fixa, preço por conta, por aplicação
--     automática e por nota).
--  2) bpo_cobranca_conta: contas bancárias cobradas (corrente, aplicação ou
--     aplicação automática), com início e fim — conta aberta/encerrada no
--     período é cobrada em proporção aos dias.
--  3) bpo_cobranca_nota_excluida: nota lançada que NÃO entra na cobrança
--     (duplicidade, relançamento por erro da CCI, lançada pelo cliente), com motivo.
--  4) bpo_cobranca_demonstrativo: demonstrativo EMITIDO (fotografia do cálculo),
--     um por empresa e competência. Não se altera: para corrigir, exclui e emite
--     de novo.
--  5) bpo_cobranca_notas(cliente, de, ate): notas lançadas no período, pela data
--     de entrada no ERP (ou, sem ela, a data em que o portal viu o lançamento).
--
-- Tudo só da CCI: admin com a permissão 'contratos', no escopo de redes dele.
-- O cliente não lê estas tabelas (o demonstrativo vai em PDF).
--
-- Idempotente. Depende da 238 (escopo do admin) e da 261 (nf_manifestacao).
-- ============================================================================

create or replace function cci_cobranca_pode(p_cliente uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_is_admin()
     and coalesce((auth.jwt() -> 'cci_permissoes') ? 'contratos', false)
     and exists (select 1 from clientes c
                  where c.id = p_cliente
                    and cci_acesso_ve_empresa(cci_admin_acesso(), c.id, c.chave_api_id, c.as_rede_id))
$$;
revoke execute on function cci_cobranca_pode(uuid) from public, anon;
grant  execute on function cci_cobranca_pode(uuid) to authenticated, service_role;

-- ─── 1) Termos de cobrança ──────────────────────────────────────────────────
create table if not exists bpo_cobranca_termo (
  cliente_id uuid primary key references clientes(id) on delete cascade,
  ativo boolean not null default true,
  data_inicio date not null,
  data_fim date,
  dia_fim_periodo int not null default 20 check (dia_fim_periodo between 1 and 28),
  parcela_fixa jsonb not null default '[]'::jsonb check (jsonb_typeof(parcela_fixa) = 'array'),  -- [{descricao, valor}]
  preco_conta numeric(12,2) not null default 0 check (preco_conta >= 0),
  preco_conta_automatica numeric(12,2) not null default 0 check (preco_conta_automatica >= 0),
  preco_nota numeric(12,2) not null default 0 check (preco_nota >= 0),
  observacoes text,
  atualizado_em timestamptz not null default now(),
  atualizado_por_nome text,
  constraint bpo_cobranca_termo_datas check (data_fim is null or data_fim >= data_inicio)
);
comment on table bpo_cobranca_termo is 'Termos de cobrança do BPO por empresa (Anexo III do contrato). Só CCI com a permissão contratos.';

-- ─── 2) Contas bancárias cobradas ───────────────────────────────────────────
create table if not exists bpo_cobranca_conta (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  banco text not null check (length(trim(banco)) between 1 and 80),
  agencia text,
  conta text,
  tipo text not null check (tipo in ('corrente', 'aplicacao', 'automatica')),
  data_inicio date not null,
  data_fim date,
  atualizado_em timestamptz not null default now(),
  atualizado_por_nome text,
  constraint bpo_cobranca_conta_datas check (data_fim is null or data_fim >= data_inicio)
);
create index if not exists bpo_cobranca_conta_cliente_idx on bpo_cobranca_conta (cliente_id);

-- ─── 3) Notas fora da cobrança ──────────────────────────────────────────────
create table if not exists bpo_cobranca_nota_excluida (
  nf_manifestacao_id uuid primary key references nf_manifestacao(id) on delete cascade,
  cliente_id uuid not null references clientes(id) on delete cascade,
  motivo text not null check (length(trim(motivo)) between 3 and 300),
  criado_em timestamptz not null default now(),
  criado_por_nome text
);

-- ─── 4) Demonstrativos emitidos ─────────────────────────────────────────────
create table if not exists bpo_cobranca_demonstrativo (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  competencia date not null check (extract(day from competencia) = 1),   -- 1º dia do mês de cobrança
  periodo_de date not null,
  periodo_ate date not null,
  total numeric(14,2) not null,
  dados jsonb not null,                    -- fotografia do cálculo (parcela fixa, contas, notas, totais)
  emitido_em timestamptz not null default now(),
  emitido_por_nome text,
  unique (cliente_id, competencia)
);
create index if not exists bpo_cobranca_demonstrativo_cliente_idx on bpo_cobranca_demonstrativo (cliente_id, competencia desc);

-- ─── Quem gravou (nome do admin, pelo banco) ────────────────────────────────
create or replace function bpo_cobranca_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if tg_table_name = 'bpo_cobranca_demonstrativo' then
    new.emitido_em := now(); new.emitido_por_nome := cci_usuario_atual_nome();
  elsif tg_table_name = 'bpo_cobranca_nota_excluida' then
    new.criado_em := now(); new.criado_por_nome := cci_usuario_atual_nome();
    -- a empresa é sempre a da nota (não confia no que veio do navegador)
    select m.cliente_id into new.cliente_id from nf_manifestacao m where m.id = new.nf_manifestacao_id;
    if new.cliente_id is null then raise exception 'Nota não encontrada'; end if;
  else
    new.atualizado_em := now(); new.atualizado_por_nome := cci_usuario_atual_nome();
  end if;
  return new;
end $$;

do $$
declare t text;
begin
  foreach t in array array['bpo_cobranca_termo', 'bpo_cobranca_conta', 'bpo_cobranca_nota_excluida', 'bpo_cobranca_demonstrativo'] loop
    execute format('drop trigger if exists trg_%1$s_carimbo on %1$I', t);
    execute format('create trigger trg_%1$s_carimbo before insert or update on %1$I for each row execute function bpo_cobranca_carimbo()', t);
    execute format('alter table %I enable row level security', t);
    execute format('revoke all on %I from public, anon, authenticated', t);   -- o Supabase dá ALL por padrão; os grants certos vêm abaixo
  end loop;
end $$;

-- ─── RLS: só CCI com 'contratos', no escopo de redes ────────────────────────
grant select, insert, update, delete on bpo_cobranca_termo, bpo_cobranca_conta to authenticated;
grant select, insert, delete on bpo_cobranca_nota_excluida, bpo_cobranca_demonstrativo to authenticated;  -- sem UPDATE

drop policy if exists bpo_cobranca_termo_all on bpo_cobranca_termo;
create policy bpo_cobranca_termo_all on bpo_cobranca_termo for all
  using (cci_cobranca_pode(cliente_id)) with check (cci_cobranca_pode(cliente_id));

drop policy if exists bpo_cobranca_conta_all on bpo_cobranca_conta;
create policy bpo_cobranca_conta_all on bpo_cobranca_conta for all
  using (cci_cobranca_pode(cliente_id)) with check (cci_cobranca_pode(cliente_id));

-- nota excluída: o trigger BEFORE carimba cliente_id com a empresa da NOTA antes do with check
drop policy if exists bpo_cobranca_nota_excluida_sel on bpo_cobranca_nota_excluida;
create policy bpo_cobranca_nota_excluida_sel on bpo_cobranca_nota_excluida for select using (cci_cobranca_pode(cliente_id));
drop policy if exists bpo_cobranca_nota_excluida_ins on bpo_cobranca_nota_excluida;
create policy bpo_cobranca_nota_excluida_ins on bpo_cobranca_nota_excluida for insert with check (cci_cobranca_pode(cliente_id));
drop policy if exists bpo_cobranca_nota_excluida_del on bpo_cobranca_nota_excluida;
create policy bpo_cobranca_nota_excluida_del on bpo_cobranca_nota_excluida for delete using (cci_cobranca_pode(cliente_id));

drop policy if exists bpo_cobranca_demonstrativo_sel on bpo_cobranca_demonstrativo;
create policy bpo_cobranca_demonstrativo_sel on bpo_cobranca_demonstrativo for select using (cci_cobranca_pode(cliente_id));
drop policy if exists bpo_cobranca_demonstrativo_ins on bpo_cobranca_demonstrativo;
create policy bpo_cobranca_demonstrativo_ins on bpo_cobranca_demonstrativo for insert with check (cci_cobranca_pode(cliente_id));
drop policy if exists bpo_cobranca_demonstrativo_del on bpo_cobranca_demonstrativo;
create policy bpo_cobranca_demonstrativo_del on bpo_cobranca_demonstrativo for delete using (cci_cobranca_pode(cliente_id));

-- ─── 5) Notas lançadas no período ───────────────────────────────────────────
-- Data do lançamento: a entrada no ERP (Webposto informa); sem ela, o dia em que
-- o portal registrou a nota como lançada (horário de Brasília).
-- security invoker: valem a RLS de nf_manifestacao e a de bpo_cobranca_nota_excluida.
create or replace function bpo_cobranca_notas(p_cliente uuid, p_de date, p_ate date)
returns table (id uuid, chave_documento text, razao_social_fornecedor text, cnpj_fornecedor text,
               valor numeric, data_emissao date, data_lancamento date, lancada_origem text,
               excluida boolean, motivo_exclusao text)
language sql stable security invoker set search_path = public as $$
  select m.id, m.chave_documento, m.razao_social_fornecedor, m.cnpj_fornecedor, m.valor, m.data_emissao,
         coalesce(m.lancada_erp_data, (m.lancada_em at time zone 'America/Sao_Paulo')::date),
         m.lancada_origem, x.nf_manifestacao_id is not null, x.motivo
    from nf_manifestacao m
    left join bpo_cobranca_nota_excluida x on x.nf_manifestacao_id = m.id
   where m.cliente_id = p_cliente
     and m.status_portal = 'lancada'
     and coalesce(m.lancada_erp_data, (m.lancada_em at time zone 'America/Sao_Paulo')::date) between p_de and p_ate
   order by 7, m.id
$$;
revoke execute on function bpo_cobranca_notas(uuid, date, date) from public, anon;
grant  execute on function bpo_cobranca_notas(uuid, date, date) to authenticated;

-- ============================================================================
-- ROLLBACK:
--   drop function bpo_cobranca_notas(uuid, date, date);
--   drop table bpo_cobranca_demonstrativo, bpo_cobranca_nota_excluida, bpo_cobranca_conta, bpo_cobranca_termo;
--   drop function bpo_cobranca_carimbo(); drop function cci_cobranca_pode(uuid);
-- ============================================================================
