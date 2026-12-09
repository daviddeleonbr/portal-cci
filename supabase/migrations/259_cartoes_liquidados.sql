-- 259_cartoes_liquidados.sql
-- ============================================================
-- Consultoria › Análise de cartões › Painel: cartões LIQUIDADOS por dia no nosso
-- banco (o "em aberto" continua ao vivo, porque muda o dia todo).
--
--   cci_cartao_liquidado_dia  1 linha por (rede, empresa, dia, cartão): bruto, taxa,
--                             líquido, ajuste, qtd. "Cartão" = administradora
--                             (Webposto, CARTAO_REMESSA pela data de pagamento) ou
--                             conta de cartão do plano (Autosystem, baixas do movto).
--                             O TIPO (crédito/débito/PIX...) NÃO é gravado: sai da
--                             modalidade cadastrada na leitura — reclassificar não
--                             exige reimportar.
--   cci_cartao_liquidado_mes  meses já importados por empresa (inclusive sem
--                             movimento), para o painel saber o que falta.
--
-- Quem grava: Edge Function cartoes-sync-liquidados (service_role), sob demanda pelo
-- painel (admin) e no pg_cron noturno (últimos 45 dias das redes já importadas).
-- Leitura: RPC cci_cartao_painel_liquidados (agrega no servidor; o navegador recebe
-- centenas de linhas, não milhares).
-- RLS: admin ou a própria rede (padrão das tabelas de tenant). Idempotente.
-- ============================================================

create table if not exists public.cci_cartao_liquidado_dia (
  id              bigint generated always as identity primary key,
  chave_api_id    uuid references public.chaves_api(id) on delete cascade,
  as_rede_id      uuid references public.as_rede(id) on delete cascade,
  empresa_codigo  integer not null,
  data            date not null,
  cartao          text not null,
  cartao_nome     text,
  bruto           numeric(14,2) not null default 0,
  taxa            numeric(14,2) not null default 0,
  liquido         numeric(14,2) not null default 0,
  ajuste          numeric(14,2) not null default 0,
  qtd             integer not null default 0,
  atualizado_em   timestamptz not null default now(),
  check ((chave_api_id is null) <> (as_rede_id is null))
);
create unique index if not exists uq_cci_cartao_liquidado_dia
  on public.cci_cartao_liquidado_dia (coalesce(chave_api_id, as_rede_id), empresa_codigo, data, cartao);
create index if not exists idx_cci_cartao_liquidado_dia_rede_data
  on public.cci_cartao_liquidado_dia (coalesce(chave_api_id, as_rede_id), data);

create table if not exists public.cci_cartao_liquidado_mes (
  id              bigint generated always as identity primary key,
  chave_api_id    uuid references public.chaves_api(id) on delete cascade,
  as_rede_id      uuid references public.as_rede(id) on delete cascade,
  empresa_codigo  integer not null,
  mes             date not null check (extract(day from mes) = 1),
  importado_em    timestamptz not null default now(),
  linhas          integer not null default 0,
  check ((chave_api_id is null) <> (as_rede_id is null))
);
create unique index if not exists uq_cci_cartao_liquidado_mes
  on public.cci_cartao_liquidado_mes (coalesce(chave_api_id, as_rede_id), empresa_codigo, mes);

alter table public.cci_cartao_liquidado_dia enable row level security;
alter table public.cci_cartao_liquidado_mes enable row level security;
drop policy if exists cartao_liquidado_dia_sel on public.cci_cartao_liquidado_dia;
create policy cartao_liquidado_dia_sel on public.cci_cartao_liquidado_dia
  for select using (public.cci_is_admin() or public.cci_rede_bate(chave_api_id, as_rede_id));
drop policy if exists cartao_liquidado_mes_sel on public.cci_cartao_liquidado_mes;
create policy cartao_liquidado_mes_sel on public.cci_cartao_liquidado_mes
  for select using (public.cci_is_admin() or public.cci_rede_bate(chave_api_id, as_rede_id));
-- Escrita só pelo service_role (Edge Function), que ignora a RLS.
revoke all on public.cci_cartao_liquidado_dia, public.cci_cartao_liquidado_mes from anon;
grant select on public.cci_cartao_liquidado_dia, public.cci_cartao_liquidado_mes to authenticated;
grant all on public.cci_cartao_liquidado_dia, public.cci_cartao_liquidado_mes to service_role;

-- ─── Leitura agregada para o painel ──────────────────────────────────────────
-- p_mes = 1º dia do mês selecionado. Devolve:
--   dias:      [{data, cartao, cartao_nome, bruto, taxa, liquido, ajuste, qtd}]  (mês, todas as empresas somadas)
--   meses:     [{mes, cartao, cartao_nome, bruto, taxa}]                         (12 meses até p_mes)
--   importados:[{empresa_codigo, mes, importado_em}]                             (12 meses até p_mes)
-- SECURITY INVOKER: a RLS decide o que quem chama enxerga.
create or replace function public.cci_cartao_painel_liquidados(
  p_chave_api_id uuid, p_as_rede_id uuid, p_empresas integer[], p_mes date)
returns jsonb language sql stable set search_path = public as $$
  with base as (
    select * from public.cci_cartao_liquidado_dia d
     where coalesce(d.chave_api_id, d.as_rede_id) = coalesce(p_chave_api_id, p_as_rede_id)
       and d.empresa_codigo = any(p_empresas)
       and d.data >= (date_trunc('month', p_mes) - interval '11 months')::date
       and d.data <  (date_trunc('month', p_mes) + interval '1 month')::date
  )
  select jsonb_build_object(
    'dias', coalesce((
      select jsonb_agg(x order by x.data, x.cartao) from (
        select data, cartao, max(cartao_nome) as cartao_nome,
               sum(bruto) as bruto, sum(taxa) as taxa, sum(liquido) as liquido,
               sum(ajuste) as ajuste, sum(qtd) as qtd
          from base
         where data >= date_trunc('month', p_mes)::date
         group by data, cartao) x), '[]'::jsonb),
    'meses', coalesce((
      select jsonb_agg(y order by y.mes, y.cartao) from (
        select date_trunc('month', data)::date as mes, cartao, max(cartao_nome) as cartao_nome,
               sum(bruto) as bruto, sum(taxa) as taxa
          from base
         group by 1, 2) y), '[]'::jsonb),
    'importados', coalesce((
      select jsonb_agg(z) from (
        select m.empresa_codigo, m.mes, m.importado_em
          from public.cci_cartao_liquidado_mes m
         where coalesce(m.chave_api_id, m.as_rede_id) = coalesce(p_chave_api_id, p_as_rede_id)
           and m.empresa_codigo = any(p_empresas)
           and m.mes >= (date_trunc('month', p_mes) - interval '11 months')::date
           and m.mes <= date_trunc('month', p_mes)::date) z), '[]'::jsonb)
  )
$$;
revoke execute on function public.cci_cartao_painel_liquidados(uuid, uuid, integer[], date) from public, anon;
grant execute on function public.cci_cartao_painel_liquidados(uuid, uuid, integer[], date) to authenticated, service_role;

-- ─── Cron noturno: reimporta os últimos 45 dias das redes já importadas ──────
-- Uma chamada pg_net por rede (cada uma é pequena). Pega baixas e ajustes
-- retroativos. 04:30 UTC = 01:30 Brasília (depois do sync de vendas das 01:00).
create or replace function public.cci_cartao_sync_noturno()
returns integer language plpgsql security definer set search_path = public, extensions as $$
declare
  c_url constant text := 'https://tyfqqezwekzycfmhehfk.supabase.co/functions/v1/cartoes-sync-liquidados';
  v_key text;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  n integer := 0;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null then raise warning 'cci_cartao_sync_noturno: service_role_key ausente no vault'; return 0; end if;
  for r in
    select distinct chave_api_id, as_rede_id from public.cci_cartao_liquidado_mes
  loop
    perform net.http_post(
      url := c_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      body := jsonb_build_object(
        'chave_api_id', r.chave_api_id, 'as_rede_id', r.as_rede_id,
        'data_de', to_char(v_hoje - 45, 'YYYY-MM-DD'), 'data_ate', to_char(v_hoje - 1, 'YYYY-MM-DD'),
        'origem', 'cron'),
      timeout_milliseconds := 180000);
    n := n + 1;
  end loop;
  return n;
end $$;
revoke execute on function public.cci_cartao_sync_noturno() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cartoes_liquidados_noturno') then
    perform cron.unschedule('cartoes_liquidados_noturno');
  end if;
  perform cron.schedule('cartoes_liquidados_noturno', '30 4 * * *', 'select public.cci_cartao_sync_noturno()');
end $$;

-- ─── Modalidades novas no catálogo (tipo do painel) ──────────────────────────
insert into public.bpo_cartao_catalogo (tipo, nome)
select 'modalidade', v.nome
  from (values ('Carteira digital'), ('PIX')) v(nome)
 where not exists (select 1 from public.bpo_cartao_catalogo c
                    where c.tipo = 'modalidade' and lower(c.nome) = lower(v.nome));

-- ============================================================
-- ROLLBACK:
--   select cron.unschedule('cartoes_liquidados_noturno');
--   drop function public.cci_cartao_sync_noturno();
--   drop function public.cci_cartao_painel_liquidados(uuid, uuid, integer[], date);
--   drop table public.cci_cartao_liquidado_mes;
--   drop table public.cci_cartao_liquidado_dia;
--   delete from public.bpo_cartao_catalogo where tipo = 'modalidade' and nome in ('Carteira digital', 'PIX');
-- ============================================================
