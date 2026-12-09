-- 258_webposto_sync_fila_dia.sql
-- ============================================================
-- Sync Webposto: o DIA vira a unidade de controle e a fila passa a ser do servidor.
--
-- Problema (diagnóstico de 09/12/2026): o worker baixava 7 dias de VENDA +
-- VENDA_ITEM de uma vez; nas empresas grandes estourava o limite da Edge Function
-- (546 WORKER_RESOURCE_LIMIT) e morria no meio — sem cair no catch. Resultado:
-- jobs presos em 'rodando', e vendas gravadas SEM os itens (a venda é gravada
-- antes dos itens), deixando os relatórios do cache abaixo do real. Os 13 workers
-- ainda disparavam juntos à 01:00.
--
-- Agora:
--   cci_webposto_sync_dia      1 linha por (rede, empresa, dia): 'ok' só quando a
--                              venda E os itens daquele dia foram gravados; o
--                              worker marca 'incompleto' ao começar o dia. Dia
--                              incompleto é refeito automaticamente.
--   job.cursor_data            próximo dia a processar: o worker processa dia a dia,
--                              para quando passa do orçamento de tempo e o job volta
--                              para a fila de onde parou (retomada, não recomeço).
--   cci_webposto_sync_tick()   pg_cron a cada minuto: devolve à fila os jobs órfãos
--                              (sem progresso há 5 min; 3ª queda vira erro), dispara
--                              no máximo 3 workers ao mesmo tempo (pg_net), roda a
--                              verificação quando pedida e atualiza o status da rede.
--   cci_webposto_sync_verificar(dias)  marca dias com venda sem item / dias sem
--                              registro e cria jobs 'reparo' para eles (fora da
--                              janela de 7 dias do cron diário).
--
-- A verificação é pesada (varre vendas × itens) e roda só dentro do tick do pg_cron
-- (conexão direta, sem o statement_timeout de 8s do PostgREST): o orquestrador e a
-- tela só PEDEM a verificação (cci_webposto_sync_solicitar_verificacao).
-- Idempotente. Rollback no fim.
-- ============================================================

-- ─── 1) Dias ────────────────────────────────────────────────────────────────
create table if not exists public.cci_webposto_sync_dia (
  chave_api_id      uuid not null references public.chaves_api(id) on delete cascade,
  empresa_codigo    integer not null,
  data              date not null,
  status            text not null default 'incompleto' check (status in ('ok', 'incompleto')),
  vendas            integer,          -- vendas do dia gravadas (Quality)
  itens             integer,          -- itens do dia gravados
  vendas_sem_itens  integer,          -- vendas que a própria Quality devolveu sem item (legítimas)
  job_id            uuid,
  sincronizado_em   timestamptz,
  atualizado_em     timestamptz not null default now(),
  primary key (chave_api_id, empresa_codigo, data)
);
create index if not exists idx_cci_webposto_sync_dia_status
  on public.cci_webposto_sync_dia (status, data);

alter table public.cci_webposto_sync_dia enable row level security;
drop policy if exists webposto_sync_dia_admin on public.cci_webposto_sync_dia;
create policy webposto_sync_dia_admin on public.cci_webposto_sync_dia
  for all using (public.cci_is_admin()) with check (public.cci_is_admin());
revoke all on public.cci_webposto_sync_dia from anon;
grant select on public.cci_webposto_sync_dia to authenticated;
grant all on public.cci_webposto_sync_dia to service_role;

-- ─── 2) Job: retomada, tentativas, progresso, tipo 'reparo' ──────────────────
alter table public.cci_webposto_sync_job add column if not exists cursor_data date;
alter table public.cci_webposto_sync_job add column if not exists tentativas integer not null default 0;
alter table public.cci_webposto_sync_job add column if not exists dias_total integer;
alter table public.cci_webposto_sync_job add column if not exists dias_feitos integer not null default 0;
alter table public.cci_webposto_sync_job add column if not exists ultimo_progresso_em timestamptz;

alter table public.cci_webposto_sync_job drop constraint if exists cci_webposto_sync_job_tipo_check;
alter table public.cci_webposto_sync_job add constraint cci_webposto_sync_job_tipo_check
  check (tipo in ('backfill_mensal', 'cron_diario', 'manual', 'ad_hoc', 'reparo'));

create index if not exists idx_cci_webposto_sync_job_fila
  on public.cci_webposto_sync_job (status, criado_em)
  where status in ('aguardando', 'rodando');

-- Órfãos do esquema antigo (203 em 09/12/2026, desde 11/09): o worker morreu sem
-- atualizar o job. Os dias que eles deixaram incompletos a verificação reencontra.
update public.cci_webposto_sync_job
   set status = 'erro', concluido_em = now(),
       erro_mensagem = 'Worker encerrado sem concluir (esquema antigo) — encerrado pela migration 258; os dias incompletos são refeitos pela verificação'
 where status in ('rodando', 'aguardando')
   and criado_em < now() - interval '1 hour';

-- ─── 3) Controle (pedido de verificação) ─────────────────────────────────────
create table if not exists public.cci_webposto_sync_controle (
  id                       integer primary key default 1 check (id = 1),
  verificar_solicitado_em  timestamptz,
  verificar_dias           integer not null default 90,
  verificado_em            timestamptz,
  ultimo_resultado         jsonb
);
insert into public.cci_webposto_sync_controle (id) values (1) on conflict (id) do nothing;
alter table public.cci_webposto_sync_controle enable row level security;
drop policy if exists webposto_sync_controle_admin on public.cci_webposto_sync_controle;
create policy webposto_sync_controle_admin on public.cci_webposto_sync_controle
  for select using (public.cci_is_admin());
revoke all on public.cci_webposto_sync_controle from anon;
grant select on public.cci_webposto_sync_controle to authenticated;
grant all on public.cci_webposto_sync_controle to service_role;

-- ─── 4) Quem pode chamar as funções da fila ──────────────────────────────────
-- Conexão direta (pg_cron/postgres: sem claims), service_role ou admin do app.
create or replace function public.cci_webposto_sync_pode()
returns boolean language sql stable set search_path = public as $$
  select case
    when nullif(current_setting('request.jwt.claims', true), '') is null then true
    else coalesce(current_setting('request.jwt.claims', true)::jsonb ->> 'role', '') = 'service_role'
         or public.cci_is_admin()
  end
$$;
revoke execute on function public.cci_webposto_sync_pode() from public, anon;

-- ─── 5) Verificação: acha dias incompletos e cria jobs 'reparo' ──────────────
create or replace function public.cci_webposto_sync_verificar(p_dias integer default 90)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_hoje      date := (now() at time zone 'America/Sao_Paulo')::date;
  v_de        date := v_hoje - greatest(coalesce(p_dias, 90), 8);
  v_ate       date := v_hoje - 8;  -- os últimos 7 dias são do cron diário
  v_marcados  integer := 0;
  v_faltando  integer := 0;
  v_jobs      integer := 0;
begin
  if not public.cci_webposto_sync_pode() then raise exception 'Não autorizado'; end if;

  -- a) Dias com venda no cache: registra os que ainda não têm linha (ok se todas
  --    as vendas têm item) e rebaixa para 'incompleto' os 'ok' que perderam itens.
  with ativas as (
    select chave_api_id from public.cci_webposto_sync_config_rede where ativo
  ), stats as (
    select v.chave_api_id, v.empresa_codigo, v.data,
           count(*)::int as vendas,
           count(*) filter (where not exists (
             select 1 from public.cci_webposto_venda_item i
              where i.chave_api_id = v.chave_api_id and i.empresa_codigo = v.empresa_codigo
                and i.venda_codigo = v.venda_codigo))::int as sem_itens
      from public.cci_webposto_venda v
     where v.chave_api_id in (select chave_api_id from ativas)
       and v.data between v_de and v_ate
       and v.cancelada = 'N'
     group by 1, 2, 3
  ), up as (
    insert into public.cci_webposto_sync_dia as s
           (chave_api_id, empresa_codigo, data, status, vendas, vendas_sem_itens)
    select chave_api_id, empresa_codigo, data,
           case when sem_itens = 0 then 'ok' else 'incompleto' end, vendas, sem_itens
      from stats
    on conflict (chave_api_id, empresa_codigo, data) do update
       set status = 'incompleto', atualizado_em = now()
     where s.status = 'ok' and excluded.vendas_sem_itens > coalesce(s.vendas_sem_itens, 0)
    returning (xmax = 0) as novo, status
  )
  select count(*) filter (where status = 'incompleto') into v_marcados from up;

  -- b) Dias sem registro nenhum (nem venda no cache) entre o 1º dia conhecido da
  --    empresa e o fim da janela: pode ter sido pulado. O reparo confirma (0 vendas).
  with emp as (
    select e.chave_api_id, e.empresa_codigo::int as empresa_codigo
      from public.empresas_api e
      join public.cci_webposto_sync_config_rede c on c.chave_api_id = e.chave_api_id and c.ativo
  ), ini as (
    select s.chave_api_id, s.empresa_codigo, greatest(min(s.data), v_de) as de
      from public.cci_webposto_sync_dia s
      join emp using (chave_api_id, empresa_codigo)
     group by 1, 2
  ), ins as (
    insert into public.cci_webposto_sync_dia (chave_api_id, empresa_codigo, data, status, vendas)
    select ini.chave_api_id, ini.empresa_codigo, d::date, 'incompleto', 0
      from ini, generate_series(ini.de, v_ate, interval '1 day') d
    on conflict (chave_api_id, empresa_codigo, data) do nothing
    returning 1
  )
  select count(*) into v_faltando from ins;

  -- c) Um job 'reparo' por sequência de dias incompletos seguidos (por empresa),
  --    pulando dias já cobertos por job ativo.
  with d as (
    select s.chave_api_id, s.empresa_codigo, s.data
      from public.cci_webposto_sync_dia s
      join public.cci_webposto_sync_config_rede c on c.chave_api_id = s.chave_api_id and c.ativo
     where s.status = 'incompleto'
       and s.data between v_de and v_ate
       and not exists (
         select 1 from public.cci_webposto_sync_job j
          where j.chave_api_id = s.chave_api_id and j.empresa_codigo = s.empresa_codigo
            and j.status in ('aguardando', 'rodando')
            and s.data between coalesce(j.cursor_data, j.data_de) and j.data_ate)
  ), g as (
    select *, data - (row_number() over (partition by chave_api_id, empresa_codigo order by data))::int as grupo
      from d
  ), ins as (
    insert into public.cci_webposto_sync_job (chave_api_id, empresa_codigo, tipo, data_de, data_ate, status)
    select chave_api_id, empresa_codigo, 'reparo', min(data), max(data), 'aguardando'
      from g group by chave_api_id, empresa_codigo, grupo
    returning 1
  )
  select count(*) into v_jobs from ins;

  return jsonb_build_object('de', v_de, 'ate', v_ate, 'dias_marcados_incompletos', v_marcados,
                            'dias_sem_registro', v_faltando, 'jobs_reparo', v_jobs);
end $$;
revoke execute on function public.cci_webposto_sync_verificar(integer) from public, anon, authenticated;
grant execute on function public.cci_webposto_sync_verificar(integer) to service_role;

-- Pede a verificação (roda no próximo tick, em até 1 min). Admin ou servidor.
create or replace function public.cci_webposto_sync_solicitar_verificacao(p_dias integer default 90)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.cci_webposto_sync_pode() then raise exception 'Não autorizado'; end if;
  update public.cci_webposto_sync_controle
     set verificar_solicitado_em = now(), verificar_dias = least(greatest(coalesce(p_dias, 90), 8), 400)
   where id = 1;
end $$;
revoke execute on function public.cci_webposto_sync_solicitar_verificacao(integer) from public, anon;
grant execute on function public.cci_webposto_sync_solicitar_verificacao(integer) to authenticated, service_role;

-- ─── 6) Tick: órfãos → despacho (máx. 3) → verificação → status da rede ──────
create or replace function public.cci_webposto_sync_tick(p_verificar boolean default true)
returns jsonb language plpgsql security definer set search_path = public, extensions as $$
declare
  c_max_paralelo  constant integer := 3;
  c_url           constant text := 'https://tyfqqezwekzycfmhehfk.supabase.co/functions/v1/webposto-sync-vendas';
  v_key           text;
  v_rodando       integer;
  v_requeue       integer := 0;
  v_disparados    integer := 0;
  v_verif         jsonb;
  v_ctl           public.cci_webposto_sync_controle;
  r               record;
begin
  if not public.cci_webposto_sync_pode() then raise exception 'Não autorizado'; end if;
  -- Um tick por vez (cron + botão da tela ao mesmo tempo).
  if not pg_try_advisory_xact_lock(hashtext('cci_webposto_sync_tick')) then
    return jsonb_build_object('ocupado', true);
  end if;

  -- a) Órfãos: 'rodando' sem progresso há 5 min (worker derrubado). Volta para a
  --    fila de onde parou; na 3ª queda vira erro.
  with o as (
    update public.cci_webposto_sync_job
       set status        = case when tentativas >= 2 then 'erro' else 'aguardando' end,
           concluido_em  = case when tentativas >= 2 then now() else null end,
           erro_mensagem = case when tentativas >= 2
                             then 'Worker encerrado 3 vezes sem concluir (limite de recurso/tempo da Edge Function)'
                             else 'Worker encerrado sem concluir — reenfileirado (tentativa ' || (tentativas + 2) || ' de 3)' end,
           tentativas    = tentativas + 1
     where status = 'rodando'
       and coalesce(ultimo_progresso_em, iniciado_em, criado_em) < now() - interval '5 minutes'
    returning 1
  )
  select count(*) into v_requeue from o;

  -- b) Verificação pedida (orquestrador noturno ou botão da tela). Antes do despacho:
  --    os pedidos do pg_net só saem no commit, e os reparos criados já saem neste tick.
  if p_verificar then
    select * into v_ctl from public.cci_webposto_sync_controle where id = 1;
    if v_ctl.verificar_solicitado_em is not null
       and v_ctl.verificar_solicitado_em > coalesce(v_ctl.verificado_em, '-infinity'::timestamptz) then
      v_verif := public.cci_webposto_sync_verificar(v_ctl.verificar_dias);
      update public.cci_webposto_sync_controle
         set verificado_em = now(), ultimo_resultado = v_verif
       where id = 1;
    end if;
  end if;

  -- c) Despacho: até c_max_paralelo rodando ao mesmo tempo. O job vira 'rodando'
  --    aqui (antes do worker subir) para nunca ser despachado 2×; se a chamada se
  --    perder, o passo (a) o devolve à fila.
  select count(*) into v_rodando from public.cci_webposto_sync_job where status = 'rodando';
  if v_rodando < c_max_paralelo then
    select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
    if v_key is null then
      raise warning 'cci_webposto_sync_tick: service_role_key ausente no vault';
    else
      for r in
        select id, chave_api_id, empresa_codigo, data_de, data_ate, tipo
          from public.cci_webposto_sync_job
         where status = 'aguardando'
         order by (tipo = 'cron_diario') desc, criado_em
         limit c_max_paralelo - v_rodando
         for update skip locked
      loop
        update public.cci_webposto_sync_job
           set status = 'rodando', iniciado_em = coalesce(iniciado_em, now()), ultimo_progresso_em = now()
         where id = r.id;
        perform net.http_post(
          url := c_url,
          headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
          body := jsonb_build_object(
            'job_id', r.id, 'chave_api_id', r.chave_api_id, 'empresa_codigo', r.empresa_codigo,
            'data_de', to_char(r.data_de, 'YYYY-MM-DD'), 'data_ate', to_char(r.data_ate, 'YYYY-MM-DD'),
            'tipo', r.tipo),
          timeout_milliseconds := 180000);
        v_disparados := v_disparados + 1;
      end loop;
    end if;
  end if;

  -- d) Status de cada rede pelos jobs do cron desde a última execução.
  update public.cci_webposto_sync_config_rede rr
     set status = s.st, erro_mensagem = s.msg
    from (
      select j.chave_api_id,
             case when bool_or(j.status in ('aguardando', 'rodando')) then 'em_progresso'
                  when bool_and(j.status = 'ok') then 'ok'
                  when bool_or(j.status = 'ok') then 'parcial'
                  else 'erro' end as st,
             max(left(j.erro_mensagem, 300)) filter (where j.status = 'erro') as msg
        from public.cci_webposto_sync_job j
        join public.cci_webposto_sync_config_rede c on c.chave_api_id = j.chave_api_id
       where c.ultima_sync_em is not null
         and j.tipo = 'cron_diario'
         and j.criado_em >= c.ultima_sync_em - interval '1 minute'
       group by j.chave_api_id
    ) s
   where rr.chave_api_id = s.chave_api_id
     and (rr.status is distinct from s.st or rr.erro_mensagem is distinct from s.msg);

  return jsonb_build_object('reenfileirados', v_requeue, 'disparados', v_disparados, 'verificacao', v_verif);
end $$;
revoke execute on function public.cci_webposto_sync_tick(boolean) from public, anon;
grant execute on function public.cci_webposto_sync_tick(boolean) to authenticated, service_role;

-- ─── 7) Agenda o tick a cada minuto ──────────────────────────────────────────
do $$
begin
  if exists (select 1 from cron.job where jobname = 'webposto_sync_tick') then
    perform cron.unschedule('webposto_sync_tick');
  end if;
  perform cron.schedule('webposto_sync_tick', '* * * * *', 'select public.cci_webposto_sync_tick()');
end $$;

-- ─── 8) Primeira verificação (preenche os dias e cria os reparos) ────────────
-- Roda no 1º tick depois do deploy; 120 dias cobre os buracos de nov/dez.
update public.cci_webposto_sync_controle
   set verificar_solicitado_em = now(), verificar_dias = 120
 where id = 1;

-- ============================================================
-- ROLLBACK:
--   select cron.unschedule('webposto_sync_tick');
--   drop function public.cci_webposto_sync_tick(boolean);
--   drop function public.cci_webposto_sync_solicitar_verificacao(integer);
--   drop function public.cci_webposto_sync_verificar(integer);
--   drop function public.cci_webposto_sync_pode();
--   drop table public.cci_webposto_sync_controle;
--   drop table public.cci_webposto_sync_dia;
--   alter table public.cci_webposto_sync_job drop column cursor_data, drop column tentativas,
--     drop column dias_total, drop column dias_feitos, drop column ultimo_progresso_em;
--   (tipo 'reparo': apagar esses jobs e recriar a check sem ele)
-- ============================================================
