-- ============================================================================
-- 284 — Uso da API Quality: quantas consultas, por onde e de quais IPs (D49)
--
-- quality_uso: uma linha por minuto × rede × origem × caminho × IP, com
-- contadores. Guarda 30 dias. quality_uso_dia: a soma por dia, sem IP, guardada
-- sem prazo para os gráficos de semana e mês.
-- NUNCA guarda a chave nem os parâmetros da consulta.
--   ip/fonte: 'fixo'     = repassador (IP conhecido)
--             'medido'   = IP da própria Edge Function
--             'recusado' = IP citado pela Quality no 403
--             'amostra'  = IP de saída da Vercel visto numa sondagem (consultas = 0)
--             ''         = tela no modo direto: a Vercel não informa o IP da consulta
-- Só registra o que passa pelo Portal CCI (NotaOK e Visor360 ficam de fora).
-- Idempotente.
-- ============================================================================
create table if not exists quality_uso (
  id           bigint generated always as identity primary key,
  minuto       timestamptz not null,
  chave_api_id uuid not null references chaves_api(id) on delete cascade,
  origem       text not null,
  caminho      text not null check (caminho in ('direto', 'repassador1', 'repassador2')),
  ip           text not null default '',
  fonte        text not null default '' check (fonte in ('', 'fixo', 'medido', 'recusado', 'amostra')),
  consultas    integer not null default 0,
  recusadas    integer not null default 0,
  erros        integer not null default 0,
  ultimo_erro  text,
  atualizado_em timestamptz not null default now(),
  unique (minuto, chave_api_id, origem, caminho, ip, fonte)
);
create index if not exists quality_uso_rede_idx on quality_uso (chave_api_id, minuto);

create table if not exists quality_uso_dia (
  dia          date not null, -- dia de Brasília
  chave_api_id uuid not null references chaves_api(id) on delete cascade,
  origem       text not null,
  caminho      text not null,
  consultas    bigint not null default 0,
  recusadas    bigint not null default 0,
  erros        bigint not null default 0,
  primary key (dia, chave_api_id, origem, caminho)
);

alter table quality_uso enable row level security;
drop policy if exists quality_uso_sel on quality_uso;
create policy quality_uso_sel on quality_uso for select to authenticated
  using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null));
revoke all on quality_uso from anon, authenticated;
grant select on quality_uso to authenticated;
grant all on quality_uso to service_role;

alter table quality_uso_dia enable row level security;
drop policy if exists quality_uso_dia_sel on quality_uso_dia;
create policy quality_uso_dia_sel on quality_uso_dia for select to authenticated
  using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null));
revoke all on quality_uso_dia from anon, authenticated;
grant select on quality_uso_dia to authenticated;
grant all on quality_uso_dia to service_role;

-- `atras`: há quantos segundos foi a consulta (o envio é em lote). Usa o relógio
-- do banco, e não o de quem enviou.
-- Escrita só por aqui. Admin e Edge registram qualquer rede; cliente, só a própria.
create or replace function quality_uso_registrar(p_linhas jsonb)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_servidor boolean := coalesce(auth.role(), '') = 'service_role';
  v_admin    boolean := coalesce(cci_is_admin(), false);
  v_minuto   timestamptz;
  v_origem   text;
  l record;
begin
  if jsonb_typeof(p_linhas) is distinct from 'array' or jsonb_array_length(p_linhas) > 200 then
    raise exception 'Lista inválida.';
  end if;
  for l in
    select * from jsonb_to_recordset(p_linhas) as x(
      chave_api_id uuid, origem text, caminho text, ip text, fonte text,
      consultas int, recusadas int, erros int, ultimo_erro text, atras int)
    order by 1, 2, 3, 4, 5, 10 desc -- mesma ordem sempre: envios simultâneos não se travam
  loop
    continue when l.chave_api_id is null
      or l.caminho is null or l.caminho not in ('direto', 'repassador1', 'repassador2')
      or not (v_servidor or v_admin or l.chave_api_id is not distinct from cci_jwt_chave_api_id())
      or not exists (select 1 from chaves_api c where c.id = l.chave_api_id);
    v_minuto := date_trunc('minute', now() - make_interval(secs => least(greatest(coalesce(l.atras, 0), 0), 900)));
    v_origem := case when v_servidor then left(coalesce(l.origem, 'servidor'), 40)
                     when v_admin then 'portal-cci' else 'portal-cliente' end;
    l.consultas := least(greatest(coalesce(l.consultas, 0), 0), 100000);
    l.recusadas := least(greatest(coalesce(l.recusadas, 0), 0), l.consultas);
    l.erros     := least(greatest(coalesce(l.erros, 0), 0), l.consultas - l.recusadas);

    insert into quality_uso as q
      (minuto, chave_api_id, origem, caminho, ip, fonte, consultas, recusadas, erros, ultimo_erro)
    values (
      v_minuto, l.chave_api_id, v_origem, l.caminho,
      case when l.ip ~ '^[0-9a-f:.]{3,45}$' then l.ip else '' end,
      case when l.fonte in ('fixo', 'medido', 'recusado', 'amostra') then l.fonte else '' end,
      l.consultas, l.recusadas, l.erros, nullif(left(l.ultimo_erro, 200), ''))
    on conflict (minuto, chave_api_id, origem, caminho, ip, fonte) do update set
      consultas = q.consultas + excluded.consultas,
      recusadas = q.recusadas + excluded.recusadas,
      erros = q.erros + excluded.erros,
      ultimo_erro = coalesce(excluded.ultimo_erro, q.ultimo_erro),
      atualizado_em = now();

    if l.consultas > 0 then
      insert into quality_uso_dia as d (dia, chave_api_id, origem, caminho, consultas, recusadas, erros)
      values ((v_minuto at time zone 'America/Sao_Paulo')::date, l.chave_api_id, v_origem, l.caminho, l.consultas, l.recusadas, l.erros)
      on conflict (dia, chave_api_id, origem, caminho) do update set
        consultas = d.consultas + excluded.consultas,
        recusadas = d.recusadas + excluded.recusadas,
        erros = d.erros + excluded.erros;
    end if;
  end loop;
end $$;
revoke execute on function quality_uso_registrar(jsonb) from public, anon;
grant execute on function quality_uso_registrar(jsonb) to authenticated, service_role;

-- Relatório já agregado (SECURITY INVOKER: a RLS acima decide as redes visíveis).
-- "qtd_ips" = IPs diferentes vistos na mesma janela de 5 min, amostras inclusive.
-- É um mínimo: havendo consulta sem IP conhecido, conta pelo menos 1.
create or replace function quality_uso_relatorio(p_de timestamptz, p_ate timestamptz, p_chave_api_id uuid default null)
returns jsonb language sql stable security invoker set search_path = public as $$
  with u as (
    select q.*, date_bin('5 minutes', q.minuto, timestamptz '2026-01-01') as janela
    from quality_uso q
    where q.minuto >= p_de and q.minuto <= p_ate
      and (p_chave_api_id is null or q.chave_api_id = p_chave_api_id)
  ),
  jan as (
    select janela, chave_api_id, sum(consultas) consultas, sum(recusadas) recusadas, sum(erros) erros,
           greatest(count(distinct nullif(ip, '')), 1) qtd_ips
    from u group by 1, 2 having sum(consultas) > 0
  ),
  redes as (
    select j.chave_api_id, c.nome, c.modo_quality modo, sum(j.consultas) consultas, sum(j.recusadas) recusadas,
           sum(j.erros) erros, max(j.qtd_ips) pico_ips, count(*) filter (where j.qtd_ips > 5) janelas_acima,
           (select x.ultimo_erro from u x where x.chave_api_id = j.chave_api_id and x.ultimo_erro is not null
             order by x.atualizado_em desc limit 1) ultimo_erro
    from jan j join chaves_api c on c.id = j.chave_api_id group by 1, 2, 3
  ),
  origens as (
    select origem, caminho, sum(consultas) consultas, sum(recusadas) recusadas, sum(erros) erros
    from u group by 1, 2 having sum(consultas) > 0
  ),
  ips as (
    select u.ip, u.fonte, c.nome rede, string_agg(distinct u.origem, ', ' order by u.origem) origens,
           sum(u.consultas) consultas, sum(u.recusadas) recusadas,
           min(u.minuto) primeira, max(u.atualizado_em) ultima
    from u join chaves_api c on c.id = u.chave_api_id where u.ip <> '' group by 1, 2, 3
  ),
  picos as (
    select j.janela, c.nome rede, j.qtd_ips, j.consultas, j.recusadas
    from jan j join chaves_api c on c.id = j.chave_api_id where j.qtd_ips > 5 or j.recusadas > 0
  )
  select jsonb_build_object(
    'redes',   coalesce((select jsonb_agg(to_jsonb(r) order by r.recusadas desc, r.consultas desc) from redes r), '[]'),
    'origens', coalesce((select jsonb_agg(to_jsonb(o) order by o.consultas desc) from origens o), '[]'),
    'ips',     coalesce((select jsonb_agg(to_jsonb(i) order by i.ultima desc) from (select * from ips order by ultima desc limit 500) i), '[]'),
    'total_ips', (select count(distinct ip) from ips),
    'picos',   coalesce((select jsonb_agg(to_jsonb(p) order by p.janela desc) from (select * from picos order by janela desc limit 100) p), '[]')
  );
$$;
revoke execute on function quality_uso_relatorio(timestamptz, timestamptz, uuid) from public, anon;
grant execute on function quality_uso_relatorio(timestamptz, timestamptz, uuid) to authenticated, service_role;

-- Série do gráfico, com os períodos vazios preenchidos com zero. `inicio` sai no
-- horário de Brasília. Minuto e hora vêm do detalhe; dia, semana e mês, do total diário.
create or replace function quality_uso_serie(p_grao text, p_chave_api_id uuid default null)
returns table (inicio timestamp, consultas bigint, recusadas bigint, erros bigint)
language plpgsql stable security invoker set search_path = public as $$
declare
  v_unidade text; v_passo interval; v_qtd int; v_fim timestamp; v_ini timestamp;
begin
  select x.u, x.p, x.q into v_unidade, v_passo, v_qtd
  from (values ('minuto', 'minute', interval '1 minute', 60), ('hora', 'hour', interval '1 hour', 24),
               ('dia', 'day', interval '1 day', 30), ('semana', 'week', interval '7 days', 12),
               ('mes', 'month', interval '1 month', 12)) as x(g, u, p, q)
  where x.g = p_grao;
  if v_unidade is null then raise exception 'Período inválido.'; end if;
  v_fim := date_trunc(v_unidade, now() at time zone 'America/Sao_Paulo');
  v_ini := v_fim - v_passo * (v_qtd - 1);

  return query
  with dados as (
    select date_trunc(v_unidade, q.minuto at time zone 'America/Sao_Paulo') as i, q.consultas::bigint c, q.recusadas::bigint r, q.erros::bigint e
    from quality_uso q
    where p_grao in ('minuto', 'hora') and q.minuto >= v_ini at time zone 'America/Sao_Paulo'
      and (p_chave_api_id is null or q.chave_api_id = p_chave_api_id)
    union all
    select date_trunc(v_unidade, d.dia::timestamp), d.consultas, d.recusadas, d.erros
    from quality_uso_dia d
    where p_grao in ('dia', 'semana', 'mes') and d.dia >= v_ini::date
      and (p_chave_api_id is null or d.chave_api_id = p_chave_api_id)
  )
  select g.i, coalesce(sum(x.c), 0)::bigint, coalesce(sum(x.r), 0)::bigint, coalesce(sum(x.e), 0)::bigint
  from generate_series(v_ini, v_fim, v_passo) as g(i) left join dados x on x.i = g.i
  group by g.i order by g.i;
end $$;
revoke execute on function quality_uso_serie(text, uuid) from public, anon;
grant execute on function quality_uso_serie(text, uuid) to authenticated, service_role;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'quality_uso_limpar') then
    perform cron.unschedule('quality_uso_limpar');
  end if;
  perform cron.schedule('quality_uso_limpar', '25 6 * * *',
    $c$delete from public.quality_uso where minuto < now() - interval '30 days'$c$);
end $$;

-- ============================================================================
-- ROLLBACK:
--   select cron.unschedule('quality_uso_limpar');
--   drop function quality_uso_serie(text, uuid);
--   drop function quality_uso_relatorio(timestamptz, timestamptz, uuid);
--   drop function quality_uso_registrar(jsonb);
--   drop table quality_uso_dia;
--   drop table quality_uso;
-- ============================================================================
