-- ============================================================================
-- 268_nf_alerta_prazo_manifestacao
--
-- Alerta do prazo legal de manifestação da NF-e (DECISIONS D36). Todo dia às
-- 08h10 (Brasília) o banco procura as notas cujo prazo termina em até 5 dias e
-- avisa pelo portal (notificação in-app, que também vira push — migration 219):
--
--  - Cliente: notas ainda com ele (pendente, em preenchimento, devolvida), sem
--    manifestação no ERP nem Confirmação dada pelo portal. Uma notificação por
--    empresa, para os usuários dela com a permissão notas_fiscais. É o alerta
--    que o contrato de BPO promete ("5 dias antes do fim do prazo legal").
--  - CCI: notas já enviadas à CCI e ainda sem Confirmação. Uma notificação para
--    os admins com notas_fiscais.
--
-- Prazo: 90 dias da emissão (Ajuste SINIEF 7/2005, cl. 15ª-C, redação do Ajuste
-- SINIEF 14/2026, desde 01/06/2026). Depois dele o silêncio vale como
-- Confirmação. Os prazos menores do Anexo II (combustível) não são tratados.
-- Cada nota é avisada uma vez por público (nf_prazo_alerta).
--
-- Idempotente. Depende da 261 (nf_manifestacao), 264 (nf_sefaz_nota) e 219.
-- ============================================================================

create table if not exists nf_prazo_alerta (
  nf_manifestacao_id uuid not null references nf_manifestacao(id) on delete cascade,
  publico text not null check (publico in ('cliente', 'cci')),
  alertado_em timestamptz not null default now(),
  primary key (nf_manifestacao_id, publico)
);
comment on table nf_prazo_alerta is 'Notas já avisadas do fim do prazo de manifestação (uma vez por público). Só o job nf_alertar_prazo_manifestacao escreve.';
alter table nf_prazo_alerta enable row level security;          -- sem policies de propósito
revoke all on nf_prazo_alerta from public, anon, authenticated;

create or replace function nf_alertar_prazo_manifestacao(p_prazo_dias int default 90, p_antecedencia int default 5)
returns integer language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  r record;
  v_n integer := 0;
begin
  -- 1) Cliente: notas com o cliente, por empresa
  for r in
    with alvo as (
      select m.id, m.cliente_id, m.data_emissao + p_prazo_dias as prazo
        from nf_manifestacao m
        left join nf_sefaz_nota s on s.nf_manifestacao_id = m.id
       where m.status_portal in ('pendente', 'em_preenchimento', 'devolvida')
         and coalesce(m.situacao_manifestacao, 0) = 0
         and s.confirmacao_em is null
         and m.data_emissao is not null
         and m.data_emissao + p_prazo_dias between v_hoje and v_hoje + p_antecedencia
         and not exists (select 1 from nf_prazo_alerta a where a.nf_manifestacao_id = m.id and a.publico = 'cliente')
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
    -- marca mesmo se o aviso falhar: não repete todo dia
    insert into nf_prazo_alerta (nf_manifestacao_id, publico)
    select unnest(r.ids), 'cliente' on conflict do nothing;
    v_n := v_n + r.n;
  end loop;

  -- 2) CCI: notas enviadas pelos clientes e ainda sem Confirmação
  select array_agg(m.id) as ids, count(*)::int as n, min(m.data_emissao + p_prazo_dias) as primeiro
    into r
    from nf_manifestacao m
    left join nf_sefaz_nota s on s.nf_manifestacao_id = m.id
   where m.status_portal = 'enviada'
     and coalesce(m.situacao_manifestacao, 0) = 0
     and s.confirmacao_em is null
     and m.data_emissao is not null
     and m.data_emissao + p_prazo_dias between v_hoje and v_hoje + p_antecedencia
     and not exists (select 1 from nf_prazo_alerta a where a.nf_manifestacao_id = m.id and a.publico = 'cci');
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
revoke execute on function nf_alertar_prazo_manifestacao(int, int) from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nf-alerta-prazo-manifestacao') then
    perform cron.unschedule('nf-alerta-prazo-manifestacao');
  end if;
  -- 08h10 de Brasília (11h10 UTC), todos os dias
  perform cron.schedule('nf-alerta-prazo-manifestacao', '10 11 * * *', 'select public.nf_alertar_prazo_manifestacao()');
end $$;

-- ============================================================================
-- ROLLBACK:
--   select cron.unschedule('nf-alerta-prazo-manifestacao');
--   drop function nf_alertar_prazo_manifestacao(int, int);
--   drop table nf_prazo_alerta;
-- ============================================================================
