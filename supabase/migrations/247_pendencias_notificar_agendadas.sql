-- 247_pendencias_notificar_agendadas
-- Pendência AGENDADA ("Aparecer a partir de" no futuro) não avisava ninguém:
-- a 246 pulava a notificação na criação e nada a enviava quando a hora chegava.
--
--   1) cci_pendencias.notificada_em: quando o cliente foi avisado da pendência.
--   2) Avisa assim que ela fica visível (aberta + dentro da janela) e ainda não
--      foi avisada — na criação ou ao editar (ex.: tirar a data).
--   3) Job pg_cron a cada 5 min avisa as agendadas cuja hora chegou.
-- Mudar os destinatários continua avisando só quem ENTROU na lista. Idempotente.

alter table cci_pendencias
  add column if not exists notificada_em timestamptz;

-- O que já estava visível antes desta migration conta como avisado (não
-- dispara notificação retroativa). As agendadas para o futuro ficam pendentes.
update cci_pendencias
   set notificada_em = criada_em
 where notificada_em is null
   and (mostrar_apos is null or mostrar_apos <= now());

create index if not exists idx_pendencias_a_notificar
  on cci_pendencias (mostrar_apos) where notificada_em is null and status = 'aberta';

-- Texto/destino do aviso num lugar só (trigger e job usam o mesmo).
create or replace function cci_pendencia_avisar(p cci_pendencias, p_usuarios uuid[])
returns void language sql security definer set search_path = public as $$
  select cci_notificar(
    p_usuarios,
    'Nova pendência da CCI',
    p.titulo || case when nullif(btrim(coalesce(p.descricao, '')), '') is not null
                     then ' — ' || left(btrim(p.descricao), 160) else '' end,
    case when p.prioridade = 'alta' then 'aviso' else 'info' end,
    cci_pendencia_link_cliente(p));
$$;
revoke execute on function cci_pendencia_avisar(cci_pendencias, uuid[]) from public, anon, authenticated;

create or replace function cci_pendencia_notificar()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  -- resolvida, agendada para depois ou já vencida: não avisa agora
  if new.status <> 'aberta'
     or (new.mostrar_apos is not null and new.mostrar_apos > now())
     or (new.mostrar_ate  is not null and new.mostrar_ate  < now()) then
    return new;
  end if;

  if new.notificada_em is null then
    -- primeira vez que fica visível: avisa todo mundo que enxerga
    perform cci_pendencia_avisar(new, array(select cci_pendencia_usuarios(new)));
    update cci_pendencias set notificada_em = now() where id = new.id;
  elsif tg_op = 'UPDATE' and new.destinatarios is not null
        and new.destinatarios is distinct from old.destinatarios then
    -- só quem ENTROU na lista (quem já via não é avisado de novo)
    perform cci_pendencia_avisar(new,
      array(select cci_pendencia_usuarios(new) except select cci_pendencia_usuarios(old)));
  end if;
  return new;
exception when others then
  raise warning 'cci_pendencia_notificar: %', sqlerrm; -- notificar nunca bloqueia a pendência
  return new;
end $$;

-- também ao mexer na janela ou reabrir (o UPDATE interno de notificada_em não
-- está na lista de colunas, então não reentra)
drop trigger if exists trg_pendencias_notificar on cci_pendencias;
create trigger trg_pendencias_notificar
  after insert or update of destinatarios, mostrar_apos, mostrar_ate, status on cci_pendencias
  for each row execute function cci_pendencia_notificar();

-- Job: agendadas cuja hora chegou.
create or replace function cci_pendencias_notificar_agendadas()
returns integer language plpgsql security definer set search_path = public as $$
declare
  p cci_pendencias;
  v_n integer := 0;
begin
  for p in
    select * from cci_pendencias
     where status = 'aberta' and notificada_em is null
       and (mostrar_apos is null or mostrar_apos <= now())
       and (mostrar_ate  is null or mostrar_ate  >= now())
     order by mostrar_apos nulls first
     limit 200
     for update skip locked
  loop
    begin
      perform cci_pendencia_avisar(p, array(select cci_pendencia_usuarios(p)));
    exception when others then
      raise warning 'cci_pendencias_notificar_agendadas (%): %', p.id, sqlerrm;
    end;
    update cci_pendencias set notificada_em = now() where id = p.id; -- marca mesmo se falhar: não repete a cada 5 min
    v_n := v_n + 1;
  end loop;
  return v_n;
end $$;
revoke execute on function cci_pendencias_notificar_agendadas() from public, anon, authenticated;
revoke execute on function cci_pendencia_notificar() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'cci-pendencias-agendadas') then
    perform cron.unschedule('cci-pendencias-agendadas');
  end if;
  perform cron.schedule('cci-pendencias-agendadas', '*/5 * * * *', 'select public.cci_pendencias_notificar_agendadas()');
end $$;

-- ============================================================
-- ROLLBACK:
--   select cron.unschedule('cci-pendencias-agendadas');
--   drop function cci_pendencias_notificar_agendadas();
--   recriar cci_pendencia_notificar e trg_pendencias_notificar como na 246;
--   drop function cci_pendencia_avisar(cci_pendencias, uuid[]);
--   alter table cci_pendencias drop column notificada_em;
-- ============================================================
