-- 246_pendencias_destinatarios
-- Pendências CCI → cliente: escolher QUEM vê, avisar no sino/push e saber quem
-- respondeu por último.
--
--   1) cci_pendencias.destinatarios (uuid[]): usuários do cliente que enxergam a
--      pendência. NULL = todos da rede/empresa com acesso a Pendências (como era).
--   2) cci_pendencias.as_rede_id: escopo "rede inteira" também para Autosystem
--      (antes só existia chave_api_id; rede AS só recebia por empresa).
--   3) ultima_resposta_em / ultima_resposta_tipo: mantidos por trigger — o admin
--      vê "cliente respondeu" e o modal do cliente só insiste enquanto a bola
--      está com ele.
--   4) Notificações (sino + push, via gatilho de `notificacoes` da 219):
--        pendência nova / novo destinatário → cliente
--        cliente respondeu                  → CCI (quem criou; senão quem tem 'pendencias')
--        CCI respondeu                      → cliente
--   5) Respostas: autoria carimbada pelo JWT (o front não escolhe mais autor_tipo)
--      e o cliente deixa de poder alterar/apagar mensagens.
-- RLS: cliente só lê a pendência do seu escopo E destinada a ele. Idempotente.

-- ─── 1) Colunas ──────────────────────────────────────────────
alter table cci_pendencias
  add column if not exists as_rede_id           uuid references as_rede(id) on delete cascade,
  add column if not exists destinatarios        uuid[],
  add column if not exists ultima_resposta_em   timestamptz,
  add column if not exists ultima_resposta_tipo text;

create index if not exists idx_pendencias_as_rede on cci_pendencias(as_rede_id) where as_rede_id is not null;

-- escopo: rede Webposto OU rede Autosystem OU empresa (o CHECK da 082 não tinha nome)
do $$
declare r record;
begin
  for r in
    select conname from pg_constraint
     where conrelid = 'public.cci_pendencias'::regclass and contype = 'c'
       and pg_get_constraintdef(oid) ilike '%chave_api_id IS NOT NULL%'
  loop
    execute format('alter table cci_pendencias drop constraint %I', r.conname);
  end loop;
end $$;
alter table cci_pendencias drop constraint if exists cci_pendencias_escopo;
alter table cci_pendencias add constraint cci_pendencias_escopo
  check (num_nonnulls(chave_api_id, as_rede_id, cliente_id) >= 1);
alter table cci_pendencias drop constraint if exists cci_pendencias_ultima_resposta_tipo;
alter table cci_pendencias add constraint cci_pendencias_ultima_resposta_tipo
  check (ultima_resposta_tipo is null or ultima_resposta_tipo in ('cliente', 'admin'));

-- retroativo: quem falou por último nas pendências que já têm conversa
update cci_pendencias p
   set ultima_resposta_em = u.criada_em, ultima_resposta_tipo = u.autor_tipo
  from (select distinct on (pendencia_id) pendencia_id, criada_em, autor_tipo
          from cci_pendencia_resposta order by pendencia_id, criada_em desc) u
 where u.pendencia_id = p.id and p.ultima_resposta_em is null;

-- ─── 2) RLS: escopo E destinatário ───────────────────────────
-- A pendência é para o usuário logado? (sem lista = todos do escopo)
create or replace function cci_pendencia_para_mim(p_destinatarios uuid[])
returns boolean language sql stable
as $$
  select p_destinatarios is null
      or cardinality(p_destinatarios) = 0
      or coalesce(cci_jwt_usuario_id() = any(p_destinatarios), false)
$$;

drop policy if exists "pendencias_sel" on cci_pendencias;
create policy "pendencias_sel" on cci_pendencias
  for select using (
    cci_is_admin()
    or (
      (coalesce(cci_rede_bate(chave_api_id, as_rede_id), false)
        or (cliente_id is not null and cci_pode_ver_cliente(cliente_id)))
      and cci_pendencia_para_mim(destinatarios)
    )
  );
-- pendencias_mod (117) continua: escrita só admin.

-- Filhas (respostas) herdam a mesma regra.
create or replace function cci_pode_ver_pendencia(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_is_admin() or exists (
    select 1 from cci_pendencias p
    where p.id = p_id
      and (coalesce(cci_rede_bate(p.chave_api_id, p.as_rede_id), false)
        or (p.cliente_id is not null and cci_pode_ver_cliente(p.cliente_id)))
      and cci_pendencia_para_mim(p.destinatarios)
  )
$$;

-- Respostas: quem vê a pendência lê e escreve; alterar/apagar só a CCI
-- (a conversa é o registro do que o cliente informou).
drop policy if exists "pendencia_resp_tenant" on cci_pendencia_resposta;
drop policy if exists pendencia_resp_sel on cci_pendencia_resposta;
create policy pendencia_resp_sel on cci_pendencia_resposta
  for select using (cci_pode_ver_pendencia(pendencia_id));
drop policy if exists pendencia_resp_ins on cci_pendencia_resposta;
create policy pendencia_resp_ins on cci_pendencia_resposta
  for insert with check (cci_pode_ver_pendencia(pendencia_id));
drop policy if exists pendencia_resp_upd on cci_pendencia_resposta;
create policy pendencia_resp_upd on cci_pendencia_resposta
  for update using (cci_is_admin()) with check (cci_is_admin());
drop policy if exists pendencia_resp_del on cci_pendencia_resposta;
create policy pendencia_resp_del on cci_pendencia_resposta
  for delete using (cci_is_admin());

-- ─── 3) Carimbo e validação da pendência ─────────────────────
-- criada_por vem do JWT; lista vazia vira NULL (= todos); destinatário tem que
-- ser usuário cliente da MESMA rede da pendência (servidor não confia no front).
create or replace function cci_pendencias_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_chave uuid;
  v_as    uuid;
begin
  if tg_op = 'INSERT' then
    new.criada_por := coalesce(cci_jwt_usuario_id(), new.criada_por);
  end if;

  if new.destinatarios is not null then
    new.destinatarios := array(select distinct d from unnest(new.destinatarios) d where d is not null);
    if cardinality(new.destinatarios) = 0 then new.destinatarios := null; end if;
  end if;

  if new.destinatarios is not null and (
       tg_op = 'INSERT'
       or new.destinatarios is distinct from old.destinatarios
       or new.chave_api_id is distinct from old.chave_api_id
       or new.as_rede_id   is distinct from old.as_rede_id
       or new.cliente_id   is distinct from old.cliente_id) then
    v_chave := new.chave_api_id;
    v_as    := new.as_rede_id;
    if new.cliente_id is not null then
      select coalesce(v_chave, c.chave_api_id), coalesce(v_as, c.as_rede_id)
        into v_chave, v_as from clientes c where c.id = new.cliente_id;
    end if;
    if exists (
      select 1 from unnest(new.destinatarios) d
        left join cci_usuarios_sistema u on u.id = d
       where u.id is null or u.tipo <> 'cliente'
          or not coalesce((v_chave is not null and u.chave_api_id = v_chave)
                       or (v_as    is not null and u.as_rede_id   = v_as), false)
    ) then
      raise exception 'Destinatário não pertence à rede da pendência.' using errcode = '22023';
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_pendencias_carimbo on cci_pendencias;
create trigger trg_pendencias_carimbo
  before insert or update on cci_pendencias
  for each row execute function cci_pendencias_carimbo();

-- ─── 4) Quem recebe / para onde aponta ───────────────────────
-- Usuários ATIVOS do cliente que enxergam a pendência: os destinatários
-- escolhidos; sem lista, quem tem 'pendencias' (master da rede sempre).
-- Empresa específica respeita empresas_permitidas (igual à RLS).
create or replace function cci_pendencia_usuarios(p cci_pendencias)
returns setof uuid language sql stable security definer set search_path = public as $$
  select u.id
    from cci_usuarios_sistema u
    left join clientes c on c.id = p.cliente_id
   where u.tipo = 'cliente' and u.status = 'ativo'
     and coalesce(
           (coalesce(p.chave_api_id, c.chave_api_id) is not null and u.chave_api_id = coalesce(p.chave_api_id, c.chave_api_id))
        or (coalesce(p.as_rede_id,  c.as_rede_id)  is not null and u.as_rede_id   = coalesce(p.as_rede_id,  c.as_rede_id)),
         false)
     and (p.cliente_id is null
       or u.empresas_permitidas is null or cardinality(u.empresas_permitidas) = 0
       or p.cliente_id = any(u.empresas_permitidas))
     and case when p.destinatarios is null
              then coalesce(u.is_master, false) or 'pendencias' = any(coalesce(u.permissoes, '{}'))
              else u.id = any(p.destinatarios) end;
$$;

create or replace function cci_pendencia_link_cliente(p cci_pendencias)
returns text language sql stable security definer set search_path = public as $$
  select case when p.chave_api_id is not null then '/cliente/webposto'
              when p.as_rede_id   is not null then '/cliente/autosystem'
              else cci_prefixo_cliente(p.cliente_id) end
         || '/pendencias?pendencia=' || p.id;
$$;

revoke execute on function cci_pendencia_usuarios(cci_pendencias) from public, anon, authenticated;
revoke execute on function cci_pendencia_link_cliente(cci_pendencias) from public, anon, authenticated;

-- ─── 5) Pendência nova / novo destinatário → cliente ─────────
create or replace function cci_pendencia_notificar()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_usuarios uuid[];
begin
  -- resolvida ou agendada para depois: não avisa agora (o modal mostra na janela)
  if new.status <> 'aberta' or (new.mostrar_apos is not null and new.mostrar_apos > now()) then
    return new;
  end if;

  if tg_op = 'INSERT' then
    v_usuarios := array(select cci_pendencia_usuarios(new));
  elsif new.destinatarios is not null and new.destinatarios is distinct from old.destinatarios then
    -- só quem ENTROU na lista (quem já via não é avisado de novo)
    v_usuarios := array(select cci_pendencia_usuarios(new) except select cci_pendencia_usuarios(old));
  else
    return new;
  end if;

  perform cci_notificar(
    v_usuarios,
    'Nova pendência da CCI',
    new.titulo || case when nullif(btrim(coalesce(new.descricao, '')), '') is not null
                       then ' — ' || left(btrim(new.descricao), 160) else '' end,
    case when new.prioridade = 'alta' then 'aviso' else 'info' end,
    cci_pendencia_link_cliente(new));
  return new;
exception when others then
  raise warning 'cci_pendencia_notificar: %', sqlerrm; -- notificar nunca bloqueia a pendência
  return new;
end $$;

drop trigger if exists trg_pendencias_notificar on cci_pendencias;
create trigger trg_pendencias_notificar
  after insert or update of destinatarios on cci_pendencias
  for each row execute function cci_pendencia_notificar();

-- ─── 6) Respostas: autoria pelo JWT + aviso ao outro lado ────
create or replace function cci_pendencia_resposta_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_id uuid := cci_jwt_usuario_id();
begin
  new.texto := btrim(coalesce(new.texto, ''));
  if new.texto = '' then
    raise exception 'Escreva a mensagem.' using errcode = '22023';
  end if;
  new.criada_em := now();
  if v_id is not null then -- sem JWT (service_role/SQL) mantém o que veio
    new.autor_tipo := case when cci_is_admin() then 'admin' else 'cliente' end;
    new.autor_id   := v_id;
    new.autor_nome := coalesce((select nome from cci_usuarios_sistema where id = v_id), new.autor_nome);
  end if;
  return new;
end $$;

drop trigger if exists trg_pendencia_resposta_carimbo on cci_pendencia_resposta;
create trigger trg_pendencia_resposta_carimbo
  before insert on cci_pendencia_resposta
  for each row execute function cci_pendencia_resposta_carimbo();

create or replace function cci_pendencia_resposta_apos()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  p cci_pendencias;
  v_usuarios uuid[];
begin
  update cci_pendencias
     set ultima_resposta_em = new.criada_em, ultima_resposta_tipo = new.autor_tipo
   where id = new.pendencia_id
  returning * into p;
  if not found then return new; end if;

  begin
    if new.autor_tipo = 'cliente' then
      -- avisa quem abriu a pendência; se ele não existe mais, quem cuida de Pendências
      v_usuarios := array(select u.id from cci_usuarios_sistema u
                           where u.id = p.criada_por and u.tipo = 'admin' and u.status = 'ativo');
      if cardinality(v_usuarios) = 0 then
        v_usuarios := array(select cci_admins_com_permissao('pendencias'));
      end if;
      perform cci_notificar(
        v_usuarios,
        'Pendência respondida pelo cliente',
        format('%s respondeu "%s": %s', coalesce(new.autor_nome, 'Cliente'), p.titulo, left(new.texto, 160)),
        'info',
        '/admin/pendencias?pendencia=' || p.id);
    elsif p.status = 'aberta' then
      perform cci_notificar(
        array(select cci_pendencia_usuarios(p)),
        'A CCI respondeu uma pendência',
        format('"%s": %s', p.titulo, left(new.texto, 160)),
        'info',
        cci_pendencia_link_cliente(p));
    end if;
  exception when others then
    raise warning 'cci_pendencia_resposta_apos: %', sqlerrm; -- notificar nunca bloqueia a resposta
  end;
  return new;
end $$;

drop trigger if exists trg_pendencia_resposta_apos on cci_pendencia_resposta;
create trigger trg_pendencia_resposta_apos
  after insert on cci_pendencia_resposta
  for each row execute function cci_pendencia_resposta_apos();

-- funções de trigger não são chamáveis por RPC
revoke execute on function cci_pendencias_carimbo() from public, anon, authenticated;
revoke execute on function cci_pendencia_notificar() from public, anon, authenticated;
revoke execute on function cci_pendencia_resposta_carimbo() from public, anon, authenticated;
revoke execute on function cci_pendencia_resposta_apos() from public, anon, authenticated;

-- ─── 7) Tempo real (conversa e lista atualizam sozinhas) ─────
do $$
declare t text;
begin
  foreach t in array array['cci_pendencias', 'cci_pendencia_resposta'] loop
    if not exists (
      select 1 from pg_publication_tables
       where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t
    ) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ============================================================
-- ROLLBACK:
--   drop trigger trg_pendencias_carimbo, trg_pendencias_notificar on cci_pendencias;
--   drop trigger trg_pendencia_resposta_carimbo, trg_pendencia_resposta_apos on cci_pendencia_resposta;
--   recriar pendencias_sel e cci_pode_ver_pendencia como na 117/121 e a policy
--   "pendencia_resp_tenant" (for all using/with check cci_pode_ver_pendencia);
--   alter table cci_pendencias drop column destinatarios, drop column as_rede_id,
--     drop column ultima_resposta_em, drop column ultima_resposta_tipo;
-- ============================================================
