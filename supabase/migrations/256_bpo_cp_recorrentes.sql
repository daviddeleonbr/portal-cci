-- 256_bpo_cp_recorrentes.sql
-- ============================================================
-- BPO › Contas a pagar › Contas recorrentes (lembretes da CCI).
-- Contas que se repetem (aluguel dia 5, energia dia 20, IPVA em 15/01...) e ainda
-- PRECISAM SER LANÇADAS no sistema do cliente. Cada ocorrência fica pendente até a
-- equipe marcar "Lançado no sistema" (ou "Não haverá" naquele mês); depois de
-- lançada, a conta vira título no ERP e segue o fluxo normal (incluir no banco,
-- autorizar). Só a CCI vê (o cliente não).
--
--   bpo_cp_recorrentes             cadastro por empresa (cliente_id) + recorrência
--                                  (dias do mês | dias da semana | datas no ano,
--                                  mesma regra de cci_rotina_no_dia, migration 250)
--   bpo_cp_recorrente_lancamentos  uma linha por ocorrência marcada (sem linha = pendente)
--   bpo_cp_recorrente_avisos       ocorrências já avisadas no sino (não repete)
--
-- Aviso: job pg_cron a cada 30 min (a partir das 07:00 de Brasília) avisa, no sino,
-- os admins com 'bpo_contas_pagar' que enxergam a empresa (escopo de redes do N1,
-- migration 238), quando a ocorrência entra na janela de antecedência e ainda não
-- foi lançada.
-- RLS: só admin, e só nas empresas que ele enxerga (o EXISTS em clientes passa
-- pela policy clientes_sel, que já aplica o escopo de redes).
-- Idempotente. Rollback no fim.
-- ============================================================

create table if not exists public.bpo_cp_recorrentes (
  id                uuid primary key default gen_random_uuid(),
  cliente_id        uuid not null references public.clientes(id) on delete cascade,
  descricao         text not null check (char_length(btrim(descricao)) between 1 and 200),
  fornecedor        text check (fornecedor is null or char_length(fornecedor) <= 200),
  valor_previsto    numeric(14,2) check (valor_previsto is null or valor_previsto >= 0),
  frequencia        text not null check (frequencia in ('dias_mes', 'dias_semana', 'dias_ano')),
  dias_mes          smallint[] not null default '{}' check (dias_mes <@ array[1,2,3,4,5,6,7,8,9,10,11,12,13,14,15,16,17,18,19,20,21,22,23,24,25,26,27,28,29,30,31]::smallint[]),
  dias_semana       smallint[] not null default '{}' check (dias_semana <@ array[1,2,3,4,5,6,7]::smallint[]), -- isodow: 1=seg … 7=dom
  dias_ano          text[] not null default '{}', -- 'MM-DD'
  antecedencia_dias smallint not null default 3 check (antecedencia_dias between 0 and 31),
  observacao        text check (observacao is null or char_length(observacao) <= 500),
  ativo             boolean not null default true,
  inicio            date not null default ((now() at time zone 'America/Sao_Paulo')::date),
  criado_por        uuid default cci_jwt_usuario_id(),
  criado_por_nome   text,
  criado_em         timestamptz not null default now(),
  atualizado_em     timestamptz not null default now(),
  constraint bpo_cp_recorrentes_tem_dia check (
    (frequencia = 'dias_mes'    and cardinality(dias_mes) > 0) or
    (frequencia = 'dias_semana' and cardinality(dias_semana) > 0) or
    (frequencia = 'dias_ano'    and cardinality(dias_ano) > 0)),
  constraint bpo_cp_recorrentes_dias_ano_fmt check (
    array_to_string(dias_ano, ',') ~ '^((0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01]))?(,(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01]))*$')
);
create index if not exists idx_bpo_cp_recorrentes_cliente on public.bpo_cp_recorrentes (cliente_id) where ativo;

create table if not exists public.bpo_cp_recorrente_lancamentos (
  id               uuid primary key default gen_random_uuid(),
  recorrente_id    uuid not null references public.bpo_cp_recorrentes(id) on delete cascade,
  vencimento       date not null, -- a data da ocorrência (como cadastrada)
  situacao         text not null default 'lancado' check (situacao in ('lancado', 'nao_havera')),
  valor            numeric(14,2) check (valor is null or valor >= 0), -- valor lançado (opcional)
  observacao       text check (observacao is null or char_length(observacao) <= 500),
  marcado_por      uuid default cci_jwt_usuario_id(),
  marcado_por_nome text,
  marcado_em       timestamptz not null default now(),
  constraint bpo_cp_recorrente_lancamentos_uk unique (recorrente_id, vencimento)
);

create table if not exists public.bpo_cp_recorrente_avisos (
  recorrente_id uuid not null references public.bpo_cp_recorrentes(id) on delete cascade,
  vencimento    date not null,
  avisado_em    timestamptz not null default now(),
  primary key (recorrente_id, vencimento)
);

-- atualizado_em
create or replace function public.bpo_cp_recorrentes_touch()
returns trigger language plpgsql as $$
begin new.atualizado_em := now(); return new; end $$;
drop trigger if exists trg_bpo_cp_recorrentes_touch on public.bpo_cp_recorrentes;
create trigger trg_bpo_cp_recorrentes_touch before update on public.bpo_cp_recorrentes
  for each row execute function public.bpo_cp_recorrentes_touch();

-- ── RLS: só admin, nas empresas que enxerga ──────────────────
alter table public.bpo_cp_recorrentes enable row level security;
alter table public.bpo_cp_recorrente_lancamentos enable row level security;
alter table public.bpo_cp_recorrente_avisos enable row level security;

drop policy if exists bpo_cp_recorrentes_admin on public.bpo_cp_recorrentes;
create policy bpo_cp_recorrentes_admin on public.bpo_cp_recorrentes
  for all
  using (cci_is_admin() and exists (select 1 from clientes c where c.id = cliente_id))
  with check (cci_is_admin() and exists (select 1 from clientes c where c.id = cliente_id));

drop policy if exists bpo_cp_recorrente_lanc_admin on public.bpo_cp_recorrente_lancamentos;
create policy bpo_cp_recorrente_lanc_admin on public.bpo_cp_recorrente_lancamentos
  for all
  using (cci_is_admin() and exists (select 1 from bpo_cp_recorrentes r where r.id = recorrente_id))
  with check (cci_is_admin() and exists (select 1 from bpo_cp_recorrentes r where r.id = recorrente_id));

-- avisos: só o job (service/definer) escreve; admin pode ler
drop policy if exists bpo_cp_recorrente_avisos_sel on public.bpo_cp_recorrente_avisos;
create policy bpo_cp_recorrente_avisos_sel on public.bpo_cp_recorrente_avisos
  for select using (cci_is_admin() and exists (select 1 from bpo_cp_recorrentes r where r.id = recorrente_id));

revoke all on public.bpo_cp_recorrentes, public.bpo_cp_recorrente_lancamentos, public.bpo_cp_recorrente_avisos from anon;
grant select, insert, update, delete on public.bpo_cp_recorrentes, public.bpo_cp_recorrente_lancamentos to authenticated;
grant select on public.bpo_cp_recorrente_avisos to authenticated;
grant all on public.bpo_cp_recorrentes, public.bpo_cp_recorrente_lancamentos, public.bpo_cp_recorrente_avisos to service_role;

-- Tempo real: a equipe vê na hora o que o colega marcar.
do $$
begin
  begin alter publication supabase_realtime add table public.bpo_cp_recorrentes; exception when duplicate_object then null; end;
  begin alter publication supabase_realtime add table public.bpo_cp_recorrente_lancamentos; exception when duplicate_object then null; end;
end $$;

-- ── Recorrência (mesma regra de cci_rotina_no_dia / utils/tarefas.recorrenciaNoDia) ──
-- 29/30/31 (e datas no ano) acima do último dia do mês caem no último dia.
create or replace function public.bpo_cp_recorrente_no_dia(r public.bpo_cp_recorrentes, p_data date)
returns boolean language sql immutable as $$
  select case r.frequencia
    when 'dias_semana' then extract(isodow from p_data)::smallint = any(r.dias_semana)
    when 'dias_mes' then exists (
      select 1 from unnest(r.dias_mes) md
       where least(md, extract(day from (date_trunc('month', p_data) + interval '1 month - 1 day'))::int)
             = extract(day from p_data)::int)
    when 'dias_ano' then exists (
      select 1 from unnest(r.dias_ano) yd
       where split_part(yd, '-', 1)::int = extract(month from p_data)::int
         and least(split_part(yd, '-', 2)::int, extract(day from (date_trunc('month', p_data) + interval '1 month - 1 day'))::int)
             = extract(day from p_data)::int)
    else false
  end
$$;

-- ── Aviso no sino ────────────────────────────────────────────
-- Ocorrências de hoje até hoje + antecedência, ainda não lançadas nem avisadas.
create or replace function public.bpo_cp_recorrentes_avisar()
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_n integer := 0;
  o record;
begin
  -- antes das 07:00 de Brasília não avisa (o job roda de novo mais tarde)
  if (now() at time zone 'America/Sao_Paulo')::time < time '07:00' then return 0; end if;

  for o in
    select r.id, r.descricao, r.fornecedor, r.valor_previsto, d::date as venc,
           c.id as cliente_id, c.nome as empresa, c.chave_api_id, c.as_rede_id
      from bpo_cp_recorrentes r
      join clientes c on c.id = r.cliente_id
      cross join lateral generate_series(v_hoje, v_hoje + r.antecedencia_dias, interval '1 day') d
     where r.ativo
       and d::date >= r.inicio
       and bpo_cp_recorrente_no_dia(r, d::date)
       and not exists (select 1 from bpo_cp_recorrente_lancamentos l where l.recorrente_id = r.id and l.vencimento = d::date)
       and not exists (select 1 from bpo_cp_recorrente_avisos a where a.recorrente_id = r.id and a.vencimento = d::date)
     limit 500
  loop
    begin
      perform cci_notificar(
        array(
          select u.id
            from cci_usuarios_sistema u
           where u.id in (select cci_admins_com_permissao('bpo_contas_pagar'))
             -- escopo de redes: só vale para N1 (N2/N3 veem tudo)
             and cci_acesso_ve_empresa(
                   case when coalesce(u.nivel_admin, case when u.is_master then 3 else 1 end) = 1 then u.acesso_redes end,
                   o.cliente_id, o.chave_api_id, o.as_rede_id)),
        'Conta recorrente para lançar',
        o.descricao
          || coalesce(' · ' || nullif(btrim(o.fornecedor), ''), '')
          || ' — ' || o.empresa
          || ' · vence ' || to_char(o.venc, 'DD/MM')
          || case when o.valor_previsto is not null then ' · ' || cci_fmt_brl(o.valor_previsto) else '' end,
        case when o.venc <= v_hoje then 'aviso' else 'info' end,
        '/admin/bpo/contas-pagar');
    exception when others then
      raise warning 'bpo_cp_recorrentes_avisar (% %): %', o.id, o.venc, sqlerrm;
    end;
    -- marca mesmo se falhar: não repete a cada 30 min
    insert into bpo_cp_recorrente_avisos (recorrente_id, vencimento) values (o.id, o.venc)
      on conflict do nothing;
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function public.bpo_cp_recorrentes_avisar() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'bpo-cp-recorrentes-avisos') then
    perform cron.unschedule('bpo-cp-recorrentes-avisos');
  end if;
  perform cron.schedule('bpo-cp-recorrentes-avisos', '*/30 * * * *', 'select public.bpo_cp_recorrentes_avisar()');
end $$;

-- ============================================================
-- ROLLBACK:
--   select cron.unschedule('bpo-cp-recorrentes-avisos');
--   drop function public.bpo_cp_recorrentes_avisar();
--   drop function public.bpo_cp_recorrente_no_dia(public.bpo_cp_recorrentes, date);
--   drop table public.bpo_cp_recorrente_avisos;
--   drop table public.bpo_cp_recorrente_lancamentos;
--   drop table public.bpo_cp_recorrentes;
--   drop function public.bpo_cp_recorrentes_touch();
-- ============================================================
