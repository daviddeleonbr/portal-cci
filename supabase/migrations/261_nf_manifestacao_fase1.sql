-- ============================================================================
-- 261_nf_manifestacao_fase1
--
-- Manifestação de Notas — Fase 1 do porte do NotaOK (ver DECISIONS D30):
--
--  1) Mudanças de status SÓ pelo banco (RPCs SECURITY DEFINER): nf_enviar,
--     nf_trazer_de_volta, nf_lancar, nf_devolver, nf_reabrir. Um trigger de
--     guarda barra UPDATE direto em status/carimbos/motivos (antes a RLS deixava
--     o cliente marcar 'lancada' pela API — achado S9). Única exceção direta:
--     pendente → em_preenchimento (o cliente começou a preencher).
--  2) Histórico de cada nota em nf_manifestacao_evento (quem fez o quê, quando).
--  3) Sincronização no SERVIDOR (Edge nf-manifestacao-sync, pg_cron de hora em
--     hora para as redes com "automática" ligada): nf_sync_upsert cria as novas
--     e ATUALIZA as existentes (situação, valor…) sem mexer no trabalho do cliente.
--  4) "O ERP manda no lançada": nf_marcar_erp grava se a nota já tem entrada no
--     ERP (Webposto: COMPRA; Autosystem: nfe.nota_fiscal / Confirmação) e LANÇA
--     sozinha a que achou (lancada_origem = 'erp'), registrando como estava a
--     conferência (conferida | incompleta | sem). Não notifica o cliente.
--  5) Situação da sincronização por rede (nf_manifestacao_sync_rede), com a lista
--     das notas que não casaram com nenhuma empresa (antes sumiam sem aviso).
--  6) RLS: cliente precisa da permissão 'notas_fiscais' (S9); admin respeita o
--     escopo de redes (238). INSERT/DELETE na nota só admin/servidor.
--
-- Idempotente.
-- ============================================================================

-- ─── 1) Colunas novas em nf_manifestacao ─────────────────────────────────────
alter table nf_manifestacao add column if not exists enviada_por          uuid;
alter table nf_manifestacao add column if not exists lancamento_ref       text;        -- ref. informada pela CCI (nº da entrada)
alter table nf_manifestacao add column if not exists lancada_origem       text;        -- manual | erp
alter table nf_manifestacao add column if not exists lancada_conferencia  text;        -- conferida | incompleta | sem
alter table nf_manifestacao add column if not exists status_antes_erp     text;        -- p/ "Reabrir" voltar ao status certo
alter table nf_manifestacao add column if not exists lancada_erp          boolean;     -- null = não verificada
alter table nf_manifestacao add column if not exists lancada_erp_ref      text;        -- nº da compra/entrada no ERP
alter table nf_manifestacao add column if not exists lancada_erp_data     date;
alter table nf_manifestacao add column if not exists lancada_erp_usuario  text;
alter table nf_manifestacao add column if not exists erp_verificada_em    timestamptz;
alter table nf_manifestacao add column if not exists sincronizada_em      timestamptz;
alter table nf_manifestacao add column if not exists dados_origem         jsonb not null default '{}'::jsonb;

alter table nf_manifestacao drop constraint if exists nf_manif_lancada_origem_check;
alter table nf_manifestacao add constraint nf_manif_lancada_origem_check
  check (lancada_origem is null or lancada_origem in ('manual', 'erp'));
alter table nf_manifestacao drop constraint if exists nf_manif_lancada_conferencia_check;
alter table nf_manifestacao add constraint nf_manif_lancada_conferencia_check
  check (lancada_conferencia is null or lancada_conferencia in ('conferida', 'incompleta', 'sem'));

comment on column nf_manifestacao.lancada_origem is 'Como virou lançada: manual (botão da CCI) ou erp (a sincronização achou a entrada no ERP).';
comment on column nf_manifestacao.lancada_conferencia is 'Conferência do cliente quando foi lançada: conferida (enviada), incompleta (em preenchimento/devolvida) ou sem (pendente).';
comment on column nf_manifestacao.lancada_erp is 'A sincronização achou a entrada no ERP? null = ainda não verificada.';
comment on column nf_manifestacao.dados_origem is 'Campos crus da origem (Quality/Autosystem) que não têm coluna própria.';

-- Lançadas antes desta migration: manuais e conferidas.
update nf_manifestacao set lancada_origem = 'manual', lancada_conferencia = 'conferida'
 where status_portal = 'lancada' and lancada_origem is null;

create index if not exists idx_nf_manif_verificar_erp
  on nf_manifestacao(cliente_id, data_emissao) where lancada_erp is not true;

-- ─── 2) Quem pode ver/agir ───────────────────────────────────────────────────
-- Ver a nota de uma empresa: admin dentro do seu escopo de redes (238) OU
-- usuário cliente da empresa COM a permissão 'notas_fiscais'.
create or replace function cci_nf_pode_ver_cliente(p_cliente uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select case
    when cci_is_admin() then exists (
      select 1 from clientes c
       where c.id = p_cliente
         and cci_acesso_ve_empresa(cci_admin_acesso(), c.id, c.chave_api_id, c.as_rede_id))
    else cci_tem_permissao('notas_fiscais') and cci_pode_ver_cliente(p_cliente)
  end
$$;
revoke execute on function cci_nf_pode_ver_cliente(uuid) from public;
grant  execute on function cci_nf_pode_ver_cliente(uuid) to authenticated, service_role;

-- Agir como CCI (lançar/devolver/reabrir): admin com 'notas_fiscais' que vê a empresa.
create or replace function cci_nf_admin_pode(p_cliente uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_is_admin()
     and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
     and cci_nf_pode_ver_cliente(p_cliente)
$$;
revoke execute on function cci_nf_admin_pode(uuid) from public;
grant  execute on function cci_nf_admin_pode(uuid) to authenticated, service_role;

-- Filhas (produto/arquivo/evento) seguem a nota.
create or replace function cci_pode_ver_manifestacao(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from nf_manifestacao m where m.id = p_id and cci_nf_pode_ver_cliente(m.cliente_id)
  )
$$;

-- ─── 3) Histórico ────────────────────────────────────────────────────────────
create table if not exists nf_manifestacao_evento (
  id uuid primary key default gen_random_uuid(),
  nf_manifestacao_id uuid not null references nf_manifestacao(id) on delete cascade,
  tipo text not null,          -- sincronizada | enviada | trazida_de_volta | lancada | lancada_erp | devolvida | reaberta
  usuario_id uuid,
  usuario_nome text,
  detalhe jsonb not null default '{}'::jsonb,
  criado_em timestamptz not null default now()
);
create index if not exists idx_nf_evento_nota on nf_manifestacao_evento(nf_manifestacao_id, criado_em);

alter table nf_manifestacao_evento enable row level security;
revoke all on nf_manifestacao_evento from anon;
drop policy if exists nf_evento_sel on nf_manifestacao_evento;
create policy nf_evento_sel on nf_manifestacao_evento
  for select using (cci_pode_ver_manifestacao(nf_manifestacao_id));
-- Sem INSERT/UPDATE/DELETE: só as RPCs (SECURITY DEFINER) gravam.

create or replace function nf_registrar_evento(p_nf uuid, p_tipo text, p_detalhe jsonb default '{}'::jsonb)
returns void language sql security definer set search_path = public as $$
  insert into nf_manifestacao_evento (nf_manifestacao_id, tipo, usuario_id, usuario_nome, detalhe)
  values (p_nf, p_tipo, cci_jwt_usuario_id(), cci_usuario_atual_nome(), coalesce(p_detalhe, '{}'::jsonb));
$$;
revoke execute on function nf_registrar_evento(uuid, text, jsonb) from public, anon, authenticated;

-- ─── 4) Guarda: nada de mudar status/carimbos por UPDATE direto ──────────────
-- As RPCs ligam o flag 'cci.nf_rpc' (local à transação); o servidor
-- (service_role) também passa. O cliente só pode: pendente → em_preenchimento e
-- editar observação/motivo sem boleto enquanto a nota está com ele.
create or replace function nf_rpc_liberado()
returns boolean language sql stable as $$
  select coalesce(current_setting('cci.nf_rpc', true), '') = '1'
      or coalesce(auth.jwt() ->> 'role', '') = 'service_role'
$$;

create or replace function nf_manifestacao_guarda()
returns trigger language plpgsql as $$
begin
  if nf_rpc_liberado() then return new; end if;

  if new.cliente_id is distinct from old.cliente_id
     or new.chave_documento is distinct from old.chave_documento then
    raise exception 'Não é permitido alterar a empresa ou a chave da nota';
  end if;

  if new.status_portal is distinct from old.status_portal
     and not (old.status_portal = 'pendente' and new.status_portal = 'em_preenchimento') then
    raise exception 'Use os botões da tela para mudar a situação da nota (enviar, lançar, devolver)';
  end if;

  if (new.enviada_em, new.enviada_por, new.lancada_em, new.lancada_por, new.lancamento_ref,
      new.lancada_origem, new.lancada_conferencia, new.status_antes_erp,
      new.devolvida_em, new.devolvida_por,
      new.motivo_devolucao, new.motivo_devol_nf, new.motivo_devol_boleto,
      new.lancada_erp, new.lancada_erp_ref, new.lancada_erp_data, new.lancada_erp_usuario, new.erp_verificada_em)
     is distinct from
     (old.enviada_em, old.enviada_por, old.lancada_em, old.lancada_por, old.lancamento_ref,
      old.lancada_origem, old.lancada_conferencia, old.status_antes_erp,
      old.devolvida_em, old.devolvida_por,
      old.motivo_devolucao, old.motivo_devol_nf, old.motivo_devol_boleto,
      old.lancada_erp, old.lancada_erp_ref, old.lancada_erp_data, old.lancada_erp_usuario, old.erp_verificada_em) then
    raise exception 'Estes campos são gravados só pelas ações da CCI';
  end if;

  if old.status_portal in ('enviada', 'lancada') then
    raise exception 'Esta nota já está com a CCI e não pode ser alterada';
  end if;
  return new;
end $$;

drop trigger if exists trg_nf_manifestacao_guarda on nf_manifestacao;
create trigger trg_nf_manifestacao_guarda
  before update on nf_manifestacao
  for each row execute function nf_manifestacao_guarda();

-- Produtos e anexos: travados enquanto a nota está com a CCI; o motivo de
-- devolução do item é só da CCI.
create or replace function nf_manifestacao_filha_guarda()
returns trigger language plpgsql as $$
declare
  v_nf uuid;
  v_status text;
begin
  if nf_rpc_liberado() then
    return case when tg_op = 'DELETE' then old else new end;
  end if;
  -- Admin apagando (inclusive o cascade de apagar a nota): segue.
  if tg_op = 'DELETE' and cci_is_admin() then return old; end if;

  v_nf := case when tg_op = 'DELETE' then old.nf_manifestacao_id else new.nf_manifestacao_id end;
  select status_portal into v_status from nf_manifestacao where id = v_nf;
  -- nota já apagada (cascade) → deixa seguir
  if v_status in ('enviada', 'lancada') then
    raise exception 'Esta nota já está com a CCI e não pode ser alterada';
  end if;

  if tg_table_name = 'nf_manifestacao_produto' then
    if tg_op = 'INSERT' and new.motivo_devolucao is not null then
      raise exception 'O motivo de devolução é preenchido só pela CCI';
    elsif tg_op = 'UPDATE' and new.motivo_devolucao is distinct from old.motivo_devolucao then
      raise exception 'O motivo de devolução é preenchido só pela CCI';
    end if;
  end if;
  return case when tg_op = 'DELETE' then old else new end;
end $$;

drop trigger if exists trg_nf_produto_guarda on nf_manifestacao_produto;
create trigger trg_nf_produto_guarda
  before insert or update or delete on nf_manifestacao_produto
  for each row execute function nf_manifestacao_filha_guarda();

drop trigger if exists trg_nf_arquivo_guarda on nf_manifestacao_arquivo;
create trigger trg_nf_arquivo_guarda
  before insert or update or delete on nf_manifestacao_arquivo
  for each row execute function nf_manifestacao_filha_guarda();

-- ─── 5) RLS ──────────────────────────────────────────────────────────────────
alter table nf_manifestacao enable row level security;
drop policy if exists "nf_manifestacao_tenant" on nf_manifestacao;
drop policy if exists nf_manif_sel on nf_manifestacao;
drop policy if exists nf_manif_upd on nf_manifestacao;
drop policy if exists nf_manif_ins on nf_manifestacao;
drop policy if exists nf_manif_del on nf_manifestacao;
create policy nf_manif_sel on nf_manifestacao for select using (cci_nf_pode_ver_cliente(cliente_id));
create policy nf_manif_upd on nf_manifestacao for update
  using (cci_nf_pode_ver_cliente(cliente_id)) with check (cci_nf_pode_ver_cliente(cliente_id));
create policy nf_manif_ins on nf_manifestacao for insert with check (cci_is_admin() and cci_nf_pode_ver_cliente(cliente_id));
create policy nf_manif_del on nf_manifestacao for delete using (cci_is_admin() and cci_nf_pode_ver_cliente(cliente_id));
-- (produto/arquivo continuam com nf_produto_tenant / nf_arquivo_tenant da 121,
--  que chamam cci_pode_ver_manifestacao — redefinida acima.)

-- ─── 6) RPCs de transição (tela) ─────────────────────────────────────────────

-- Cliente envia para a CCI (também reenvia uma devolvida).
create or replace function nf_enviar(p_id uuid)
returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare
  n nf_manifestacao;
  v_itens int; v_sem_dest int; v_nf int; v_bol int;
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if n.status_portal not in ('pendente', 'em_preenchimento', 'devolvida') then
    raise exception 'Esta nota não pode ser enviada agora (situação: %)', n.status_portal;
  end if;

  select count(*), count(*) filter (where tipo_destinacao is null)
    into v_itens, v_sem_dest from nf_manifestacao_produto where nf_manifestacao_id = p_id;
  select count(*) filter (where tipo = 'nota_fiscal'), count(*) filter (where tipo = 'boleto')
    into v_nf, v_bol from nf_manifestacao_arquivo where nf_manifestacao_id = p_id;

  if v_itens = 0 then raise exception 'Cadastre ao menos 1 produto'; end if;
  if v_sem_dest > 0 then
    raise exception '% produto(s) sem destinação definida (estoque ou uso e consumo).', v_sem_dest;
  end if;
  if v_nf = 0 then raise exception 'Anexe ao menos 1 arquivo de Nota Fiscal'; end if;
  if v_bol = 0 and coalesce(trim(n.motivo_sem_boleto), '') = '' then
    raise exception 'Anexe pelo menos um boleto ou informe o motivo da ausência (ex: "paga em dinheiro").';
  end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao_produto set motivo_devolucao = null
   where nf_manifestacao_id = p_id and motivo_devolucao is not null;
  update nf_manifestacao set
    status_portal = 'enviada', enviada_em = now(), enviada_por = cci_jwt_usuario_id(),
    motivo_devolucao = null, motivo_devol_nf = null, motivo_devol_boleto = null
   where id = p_id returning * into n;

  perform nf_registrar_evento(p_id, 'enviada',
    jsonb_build_object('reenvio', (select count(*) > 0 from nf_manifestacao_evento
                                     where nf_manifestacao_id = p_id and tipo = 'devolvida')));
  return n;
end $$;

-- Cliente desfaz o envio (ex.: anexou a foto errada) enquanto a CCI não lançou.
create or replace function nf_trazer_de_volta(p_id uuid, p_motivo text default null)
returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare n nf_manifestacao;
begin
  if cci_is_admin() then
    raise exception 'A CCI usa "Devolver" para pedir correção ao cliente';
  end if;
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if n.status_portal <> 'enviada' then
    raise exception 'Só dá para trazer de volta uma nota que está aguardando a CCI';
  end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao set status_portal = 'em_preenchimento', enviada_em = null, enviada_por = null
   where id = p_id returning * into n;
  perform nf_registrar_evento(p_id, 'trazida_de_volta',
    case when nullif(trim(p_motivo), '') is null then '{}'::jsonb
         else jsonb_build_object('motivo', trim(p_motivo)) end);
  return n;
end $$;

-- CCI marca como lançada (depois de lançar no ERP).
create or replace function nf_lancar(p_id uuid, p_lancamento_ref text default null)
returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare n nf_manifestacao;
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if not cci_nf_admin_pode(n.cliente_id) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) pode lançar';
  end if;
  if n.status_portal <> 'enviada' then raise exception 'Só notas enviadas pelo cliente podem ser lançadas'; end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao_produto set motivo_devolucao = null
   where nf_manifestacao_id = p_id and motivo_devolucao is not null;
  update nf_manifestacao set
    status_portal = 'lancada', lancada_em = now(), lancada_por = cci_jwt_usuario_id(),
    lancamento_ref = nullif(trim(p_lancamento_ref), ''),
    lancada_origem = 'manual', lancada_conferencia = 'conferida', status_antes_erp = null,
    motivo_devolucao = null, motivo_devol_nf = null, motivo_devol_boleto = null
   where id = p_id returning * into n;

  perform nf_registrar_evento(p_id, 'lancada',
    case when n.lancamento_ref is null then '{}'::jsonb
         else jsonb_build_object('lancamento_ref', n.lancamento_ref) end);
  return n;
end $$;

-- CCI devolve para correção. p_motivos: [{ "produto_id": "...", "motivo": "..." }]
create or replace function nf_devolver(
  p_id uuid,
  p_motivos jsonb default '[]'::jsonb,
  p_motivo_nf text default null,
  p_motivo_boleto text default null
) returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare
  n nf_manifestacao;
  v_itens int;
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if not cci_nf_admin_pode(n.cliente_id) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) pode devolver';
  end if;
  if n.status_portal <> 'enviada' then raise exception 'Só notas enviadas pelo cliente podem ser devolvidas'; end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao_produto set motivo_devolucao = null
   where nf_manifestacao_id = p_id and motivo_devolucao is not null;
  update nf_manifestacao_produto p set motivo_devolucao = trim(m.motivo)
    from jsonb_to_recordset(coalesce(p_motivos, '[]'::jsonb)) as m(produto_id uuid, motivo text)
   where p.id = m.produto_id and p.nf_manifestacao_id = p_id and coalesce(trim(m.motivo), '') <> '';
  get diagnostics v_itens = row_count;

  if v_itens = 0 and coalesce(trim(p_motivo_nf), '') = '' and coalesce(trim(p_motivo_boleto), '') = '' then
    raise exception 'Aponte o motivo em ao menos um item, na Nota Fiscal ou nos Boletos';
  end if;

  update nf_manifestacao set
    status_portal = 'devolvida', devolvida_em = now(), devolvida_por = cci_jwt_usuario_id(),
    motivo_devolucao = null,
    motivo_devol_nf = nullif(trim(p_motivo_nf), ''),
    motivo_devol_boleto = nullif(trim(p_motivo_boleto), '')
   where id = p_id returning * into n;

  perform nf_registrar_evento(p_id, 'devolvida', jsonb_build_object(
    'itens', v_itens, 'motivo_nf', n.motivo_devol_nf, 'motivo_boleto', n.motivo_devol_boleto));
  return n;
end $$;

-- CCI desfaz um lançamento. Lançada pelo ERP volta para o status de antes; a
-- sincronização não a lança de novo (ela já consta como "no ERP").
create or replace function nf_reabrir(p_id uuid)
returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare n nf_manifestacao;
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if not cci_nf_admin_pode(n.cliente_id) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) pode reabrir';
  end if;
  if n.status_portal <> 'lancada' then raise exception 'Só notas lançadas podem ser reabertas'; end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao set
    status_portal = case when lancada_origem = 'erp' then coalesce(status_antes_erp, 'enviada') else 'enviada' end,
    lancada_em = null, lancada_por = null, lancamento_ref = null,
    lancada_origem = null, lancada_conferencia = null, status_antes_erp = null
   where id = p_id returning * into n;
  perform nf_registrar_evento(p_id, 'reaberta', jsonb_build_object('voltou_para', n.status_portal));
  return n;
end $$;

revoke execute on function nf_enviar(uuid)                           from public, anon;
revoke execute on function nf_trazer_de_volta(uuid, text)            from public, anon;
revoke execute on function nf_lancar(uuid, text)                     from public, anon;
revoke execute on function nf_devolver(uuid, jsonb, text, text)      from public, anon;
revoke execute on function nf_reabrir(uuid)                          from public, anon;
grant  execute on function nf_enviar(uuid)                           to authenticated;
grant  execute on function nf_trazer_de_volta(uuid, text)            to authenticated;
grant  execute on function nf_lancar(uuid, text)                     to authenticated;
grant  execute on function nf_devolver(uuid, jsonb, text, text)      to authenticated;
grant  execute on function nf_reabrir(uuid)                          to authenticated;

-- ─── 7) RPCs do servidor (Edge nf-manifestacao-sync, service_role) ───────────

-- Upsert da sincronização. Nota nova entra como 'pendente'; a existente só
-- atualiza dados da ORIGEM (nunca o trabalho do cliente nem o status).
-- p_rows: [{ cliente_id, empresa_codigo, chave, cnpj_fornecedor, razao_social_fornecedor,
--            data_emissao, valor, situacao_manifestacao, manifestacao_codigo, compra_codigo,
--            codigo_quality, protocolo_manifestacao, motivo_manifestacao, dados_origem }]
create or replace function nf_sync_upsert(p_rows jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  v_novas int := 0;
  v_atualizadas int := 0;
begin
  perform set_config('cci.nf_rpc', '1', true);
  with dados as (
    select distinct on (r.cliente_id, r.chave) r.*
      from jsonb_to_recordset(coalesce(p_rows, '[]'::jsonb)) as r(
        cliente_id uuid, empresa_codigo int, chave text, cnpj_fornecedor text, razao_social_fornecedor text,
        data_emissao date, valor numeric, situacao_manifestacao int, manifestacao_codigo int,
        compra_codigo int, codigo_quality int, protocolo_manifestacao text, motivo_manifestacao text,
        dados_origem jsonb)
      join clientes c on c.id = r.cliente_id
     where coalesce(r.chave, '') <> ''
     order by r.cliente_id, r.chave
  ), up as (
    insert into nf_manifestacao as n (
      cliente_id, empresa_codigo, chave_documento, cnpj_fornecedor, razao_social_fornecedor,
      data_emissao, valor, situacao_manifestacao, manifestacao_codigo, compra_codigo,
      codigo_quality, protocolo_manifestacao, motivo_manifestacao, dados_origem,
      status_portal, sincronizada_em)
    select d.cliente_id, d.empresa_codigo, d.chave, d.cnpj_fornecedor, d.razao_social_fornecedor,
           d.data_emissao, d.valor, d.situacao_manifestacao, d.manifestacao_codigo, d.compra_codigo,
           d.codigo_quality, d.protocolo_manifestacao, d.motivo_manifestacao, coalesce(d.dados_origem, '{}'::jsonb),
           'pendente', now()
      from dados d
    on conflict (cliente_id, chave_documento) do update set
      -- A manifestação não "volta": 0 vindo da origem não apaga uma já registrada.
      situacao_manifestacao = case
        when coalesce(excluded.situacao_manifestacao, 0) = 0 and coalesce(n.situacao_manifestacao, 0) <> 0
          then n.situacao_manifestacao
        else coalesce(excluded.situacao_manifestacao, n.situacao_manifestacao) end,
      empresa_codigo          = coalesce(n.empresa_codigo, excluded.empresa_codigo),
      cnpj_fornecedor         = coalesce(n.cnpj_fornecedor, excluded.cnpj_fornecedor),
      razao_social_fornecedor = coalesce(n.razao_social_fornecedor, excluded.razao_social_fornecedor),
      data_emissao            = coalesce(n.data_emissao, excluded.data_emissao),
      valor                   = coalesce(excluded.valor, n.valor),
      manifestacao_codigo     = coalesce(excluded.manifestacao_codigo, n.manifestacao_codigo),
      compra_codigo           = coalesce(excluded.compra_codigo, n.compra_codigo),
      codigo_quality          = coalesce(excluded.codigo_quality, n.codigo_quality),
      protocolo_manifestacao  = coalesce(excluded.protocolo_manifestacao, n.protocolo_manifestacao),
      motivo_manifestacao     = coalesce(excluded.motivo_manifestacao, n.motivo_manifestacao),
      dados_origem            = n.dados_origem || excluded.dados_origem,
      sincronizada_em         = now()
    returning n.id, (xmax = 0) as inserida
  ), ev as (
    insert into nf_manifestacao_evento (nf_manifestacao_id, tipo)
    select id, 'sincronizada' from up where inserida
    returning 1
  )
  select count(*) filter (where inserida), count(*) filter (where not inserida)
    into v_novas, v_atualizadas from up;

  return jsonb_build_object('novas', v_novas, 'atualizadas', v_atualizadas);
end $$;
revoke execute on function nf_sync_upsert(jsonb) from public, anon, authenticated;
grant  execute on function nf_sync_upsert(jsonb) to service_role;

-- Grava a situação no ERP e LANÇA as notas que já têm entrada.
-- p_lancadas: [{ id, ref, usuario, data_entrada }]; p_nao: ids verificados sem entrada.
create or replace function nf_marcar_erp(p_lancadas jsonb, p_nao uuid[])
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_sim int := 0;
  v_nao int := 0;
  v_lancadas int := 0;
  v_conf text;
begin
  perform set_config('cci.nf_rpc', '1', true);

  update nf_manifestacao n set
    lancada_erp = true,
    lancada_erp_ref = coalesce(nullif(trim(l.ref), ''), n.lancada_erp_ref),
    lancada_erp_usuario = coalesce(nullif(trim(l.usuario), ''), n.lancada_erp_usuario),
    lancada_erp_data = coalesce(l.data_entrada, n.lancada_erp_data),
    erp_verificada_em = now()
    from jsonb_to_recordset(coalesce(p_lancadas, '[]'::jsonb))
         as l(id uuid, ref text, usuario text, data_entrada date)
   where n.id = l.id;
  get diagnostics v_sim = row_count;

  update nf_manifestacao set lancada_erp = false, erp_verificada_em = now()
   where id = any(coalesce(p_nao, '{}')) and lancada_erp is not true;
  get diagnostics v_nao = row_count;

  for r in
    select n.id, n.status_portal, n.lancada_erp_ref
      from nf_manifestacao n
     where n.id in (select (e->>'id')::uuid from jsonb_array_elements(coalesce(p_lancadas, '[]'::jsonb)) e)
       and n.status_portal <> 'lancada'
       for update
  loop
    v_conf := case r.status_portal
                when 'enviada'  then 'conferida'
                when 'pendente' then 'sem'
                else 'incompleta'                       -- em_preenchimento ou devolvida
              end;
    update nf_manifestacao set
      status_portal = 'lancada', lancada_em = now(), lancada_por = null,
      lancamento_ref = coalesce(lancamento_ref, r.lancada_erp_ref),
      lancada_origem = 'erp', lancada_conferencia = v_conf, status_antes_erp = r.status_portal
     where id = r.id;
    insert into nf_manifestacao_evento (nf_manifestacao_id, tipo, detalhe)
    values (r.id, 'lancada_erp',
            jsonb_build_object('ref', r.lancada_erp_ref, 'conferencia', v_conf, 'status_anterior', r.status_portal));
    v_lancadas := v_lancadas + 1;
  end loop;

  return jsonb_build_object('no_erp', v_sim, 'fora_do_erp', v_nao, 'lancadas_agora', v_lancadas);
end $$;
revoke execute on function nf_marcar_erp(jsonb, uuid[]) from public, anon, authenticated;
grant  execute on function nf_marcar_erp(jsonb, uuid[]) to service_role;

-- ─── 8) Situação da sincronização por rede ───────────────────────────────────
create table if not exists nf_manifestacao_sync_rede (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid unique references chaves_api(id) on delete cascade,
  as_rede_id   uuid unique references as_rede(id)    on delete cascade,
  automatico boolean not null default false,       -- entra no pg_cron de hora em hora
  em_andamento_desde timestamptz,                   -- trava contra duas sincronizações juntas
  ultimo_sync_em timestamptz,
  ultimo_ok boolean,
  mensagem text,
  novas int, atualizadas int, lancadas_erp int, ignoradas int,
  nao_atribuidas jsonb not null default '[]'::jsonb, -- notas sem empresa correspondente (até 200)
  atualizado_em timestamptz not null default now(),
  constraint nf_sync_rede_xor check ((chave_api_id is null) <> (as_rede_id is null))
);

alter table nf_manifestacao_sync_rede enable row level security;
revoke all on nf_manifestacao_sync_rede from anon;
drop policy if exists nf_sync_rede_sel on nf_manifestacao_sync_rede;
create policy nf_sync_rede_sel on nf_manifestacao_sync_rede for select using (
  (cci_is_admin() and cci_admin_ve_rede(chave_api_id, as_rede_id))
  or (cci_tem_permissao('notas_fiscais') and cci_rede_bate(chave_api_id, as_rede_id)));
-- Escrita: Edge (service_role) e a RPC abaixo.

create or replace function nf_sync_definir_automatico(p_chave_api_id uuid, p_as_rede_id uuid, p_ligado boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not (cci_is_admin() and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
          and cci_admin_ve_rede(p_chave_api_id, p_as_rede_id)) then
    raise exception 'Sem permissão para alterar a sincronização desta rede';
  end if;
  if (p_chave_api_id is null) = (p_as_rede_id is null) then
    raise exception 'Informe a rede Webposto OU a Autosystem';
  end if;
  if p_chave_api_id is not null then
    insert into nf_manifestacao_sync_rede (chave_api_id, automatico) values (p_chave_api_id, p_ligado)
    on conflict (chave_api_id) do update set automatico = excluded.automatico, atualizado_em = now();
  else
    insert into nf_manifestacao_sync_rede (as_rede_id, automatico) values (p_as_rede_id, p_ligado)
    on conflict (as_rede_id) do update set automatico = excluded.automatico, atualizado_em = now();
  end if;
end $$;
revoke execute on function nf_sync_definir_automatico(uuid, uuid, boolean) from public, anon;
grant  execute on function nf_sync_definir_automatico(uuid, uuid, boolean) to authenticated;

-- Redes que já usam a manifestação (têm nota) começam com a automática ligada.
insert into nf_manifestacao_sync_rede (chave_api_id, automatico)
select distinct c.chave_api_id, true
  from nf_manifestacao m join clientes c on c.id = m.cliente_id
 where c.chave_api_id is not null
on conflict (chave_api_id) do nothing;
insert into nf_manifestacao_sync_rede (as_rede_id, automatico)
select distinct c.as_rede_id, true
  from nf_manifestacao m join clientes c on c.id = m.cliente_id
 where c.as_rede_id is not null and c.chave_api_id is null
on conflict (as_rede_id) do nothing;

-- ─── 9) Notificação: não avisar lançamento automático nem reabertura ─────────
create or replace function nf_notificar_status()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_num text;
  v_empresa text;
  v_forn text := coalesce(nullif(new.razao_social_fornecedor, ''), 'fornecedor');
begin
  if new.status_portal is not distinct from old.status_portal then return new; end if;
  -- Reabertura (lancada → …) e lançamento achado no ERP não geram aviso.
  if old.status_portal = 'lancada' then return new; end if;
  if new.status_portal = 'lancada' and new.lancada_origem = 'erp' then return new; end if;

  v_num := case when length(coalesce(new.chave_documento, '')) = 44
                then 'NF ' || ltrim(substr(new.chave_documento, 26, 9), '0') else 'Nota' end;
  select nome into v_empresa from clientes where id = new.cliente_id;

  if new.status_portal = 'enviada' then
    perform cci_notificar(
      array(select cci_admins_com_permissao('notas_fiscais')),
      'Nota enviada pelo cliente',
      format('%s enviou a %s de %s (%s) para lançamento.', coalesce(v_empresa, 'Cliente'), v_num, v_forn, cci_fmt_brl(new.valor)),
      'info',
      '/admin/fiscal/manifestacao/' || new.id);
  elsif new.status_portal = 'devolvida' then
    perform cci_notificar(
      array(select cci_usuarios_da_empresa(new.cliente_id, 'notas_fiscais')),
      'Nota devolvida para correção',
      format('%s de %s: %s', v_num, v_forn, coalesce(nullif(new.motivo_devol_nf, ''), nullif(new.motivo_devol_boleto, ''), 'veja os itens marcados pela CCI.')),
      'aviso',
      cci_prefixo_cliente(new.cliente_id) || '/financeiro/notas-fiscais/' || new.id);
  elsif new.status_portal = 'lancada' then
    perform cci_notificar(
      array(select cci_usuarios_da_empresa(new.cliente_id, 'notas_fiscais')),
      'Nota lançada pela CCI',
      format('%s de %s (%s) foi lançada no sistema.', v_num, v_forn, cci_fmt_brl(new.valor)),
      'sucesso',
      cci_prefixo_cliente(new.cliente_id) || '/financeiro/notas-fiscais/' || new.id);
  end if;
  return new;
exception when others then
  raise warning 'nf_notificar_status: %', sqlerrm; -- notificar nunca bloqueia a nota
  return new;
end $$;

-- ─── 10) Tempo real do histórico e da situação da sincronização ──────────────
do $$
declare t text;
begin
  foreach t in array array['nf_manifestacao_evento', 'nf_manifestacao_sync_rede'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;

-- ─── 11) pg_cron: sincronização automática de hora em hora ───────────────────
-- Dispara a Edge uma vez por rede com "automática" ligada (pg_net é assíncrono;
-- cada rede roda numa execução separada da função).
create or replace function cci_nf_sync_disparar()
returns int language plpgsql security definer set search_path = public as $$
declare
  c_url constant text := 'https://tyfqqezwekzycfmhehfk.supabase.co/functions/v1/nf-manifestacao-sync';
  v_key text;
  r record;
  v_qtd int := 0;
begin
  select decrypted_secret into v_key from vault.decrypted_secrets where name = 'service_role_key';
  if v_key is null then
    raise warning 'cci_nf_sync_disparar: service_role_key ausente no vault';
    return 0;
  end if;
  for r in
    select s.chave_api_id, s.as_rede_id
      from nf_manifestacao_sync_rede s
      left join chaves_api ca on ca.id = s.chave_api_id
      left join as_rede    ar on ar.id = s.as_rede_id
     where s.automatico
       and coalesce(ca.ativo, ar.ativo, true)
       and (s.em_andamento_desde is null or s.em_andamento_desde < now() - interval '10 minutes')
  loop
    perform net.http_post(
      url := c_url,
      headers := jsonb_build_object('Content-Type', 'application/json', 'Authorization', 'Bearer ' || v_key),
      body := jsonb_build_object('chave_api_id', r.chave_api_id, 'as_rede_id', r.as_rede_id, 'origem', 'cron'),
      timeout_milliseconds := 300000);
    v_qtd := v_qtd + 1;
  end loop;
  return v_qtd;
end $$;
revoke execute on function cci_nf_sync_disparar() from public, anon, authenticated;

do $$
begin
  if exists (select 1 from cron.job where jobname = 'nf_manifestacao_sync') then
    perform cron.unschedule('nf_manifestacao_sync');
  end if;
  -- minuto 17 de cada hora, das 06h às 22h de Brasília (09–01 UTC)
  perform cron.schedule('nf_manifestacao_sync', '17 0,1,9-23 * * *', 'select public.cci_nf_sync_disparar()');
end $$;
