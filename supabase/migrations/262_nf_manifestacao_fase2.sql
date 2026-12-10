-- ============================================================================
-- 262_nf_manifestacao_fase2
--
-- Manifestação de Notas — Fase 2 do porte do NotaOK (DECISIONS D31):
--
--  1) Quem está lançando: nf_iniciar_lancamento (Começar / Assumir). Some quando
--     a nota sai de "aguardando" sem ser lançada; o lançamento achado no ERP vai
--     em nome de quem começou. O cliente não traz de volta uma nota que a CCI já
--     começou a lançar.
--  2) Item: validade e observação; quantidade de itens da nota informada pelo
--     cliente (itens_informados).
--  3) Embalagem lembrada por rede (código de barras → caixa com N unidades).
--  4) Regras por rede (nf_regras_rede, com auditoria):
--       travar_itens_incompletos  só envia se os itens conferidos = informados;
--       exigir_produto_erp        item de estoque precisa do código do ERP
--                                 (fora do catálogo = "Produto novo").
--     As duas começam DESLIGADAS (nada muda até a CCI ligar).
--
-- Depende da 261. Idempotente.
-- ============================================================================

-- ─── 1) Colunas ─────────────────────────────────────────────────────────────
alter table nf_manifestacao add column if not exists lancamento_iniciado_por      uuid;
alter table nf_manifestacao add column if not exists lancamento_iniciado_por_nome text;
alter table nf_manifestacao add column if not exists lancamento_iniciado_em       timestamptz;
alter table nf_manifestacao add column if not exists itens_informados             int;
alter table nf_manifestacao drop constraint if exists nf_manif_itens_informados_faixa;
alter table nf_manifestacao add constraint nf_manif_itens_informados_faixa
  check (itens_informados is null or itens_informados between 1 and 999);
comment on column nf_manifestacao.lancamento_iniciado_por is 'Quem da CCI clicou em "Começar lançamento" (vira quem lançou quando o ERP confirma).';
comment on column nf_manifestacao.itens_informados is 'Quantos itens (linhas de produto) a nota tem, segundo o cliente.';

alter table nf_manifestacao_produto add column if not exists validade   date;
alter table nf_manifestacao_produto add column if not exists observacao text;
comment on column nf_manifestacao_produto.validade is 'Validade do produto (só mês/ano → último dia do mês).';
comment on column nf_manifestacao_produto.observacao is 'Observação do cliente sobre o item (ex.: produto novo a cadastrar).';

-- ─── 2) Guarda: as colunas de "quem está lançando" são só das RPCs ───────────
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
      new.lancada_erp, new.lancada_erp_ref, new.lancada_erp_data, new.lancada_erp_usuario, new.erp_verificada_em,
      new.lancamento_iniciado_por, new.lancamento_iniciado_por_nome, new.lancamento_iniciado_em)
     is distinct from
     (old.enviada_em, old.enviada_por, old.lancada_em, old.lancada_por, old.lancamento_ref,
      old.lancada_origem, old.lancada_conferencia, old.status_antes_erp,
      old.devolvida_em, old.devolvida_por,
      old.motivo_devolucao, old.motivo_devol_nf, old.motivo_devol_boleto,
      old.lancada_erp, old.lancada_erp_ref, old.lancada_erp_data, old.lancada_erp_usuario, old.erp_verificada_em,
      old.lancamento_iniciado_por, old.lancamento_iniciado_por_nome, old.lancamento_iniciado_em) then
    raise exception 'Estes campos são gravados só pelas ações da CCI';
  end if;

  if old.status_portal in ('enviada', 'lancada') then
    raise exception 'Esta nota já está com a CCI e não pode ser alterada';
  end if;
  return new;
end $$;

-- Saiu de "aguardando" sem ser lançada (devolvida, trazida de volta, reaberta): limpa.
create or replace function nf_manifestacao_limpa_iniciado()
returns trigger language plpgsql as $$
begin
  if new.status_portal is distinct from old.status_portal and new.status_portal not in ('enviada', 'lancada') then
    new.lancamento_iniciado_por := null;
    new.lancamento_iniciado_por_nome := null;
    new.lancamento_iniciado_em := null;
  end if;
  return new;
end $$;
-- (Roda antes da guarda — ordem alfabética —, mas só mexe nessas colunas quando o
--  status muda, e status só muda pelas RPCs ou pendente → em_preenchimento, em que
--  elas já estão vazias.)
drop trigger if exists trg_nf_manif_limpa_iniciado on nf_manifestacao;
create trigger trg_nf_manif_limpa_iniciado
  before update of status_portal on nf_manifestacao
  for each row execute function nf_manifestacao_limpa_iniciado();

-- ─── 3) Começar / assumir o lançamento ──────────────────────────────────────
create or replace function nf_iniciar_lancamento(p_id uuid, p_assumir boolean default false)
returns jsonb language plpgsql security definer set search_path = public as $$
declare
  n nf_manifestacao;
  v_eu uuid := cci_jwt_usuario_id();
  v_nome text := cci_usuario_atual_nome();
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Nota não encontrada'; end if;
  if not cci_nf_admin_pode(n.cliente_id) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) lança notas';
  end if;
  if n.status_portal <> 'enviada' then raise exception 'Só notas aguardando lançamento podem ser começadas'; end if;

  if n.lancamento_iniciado_por = v_eu then
    return jsonb_build_object('iniciado_por', v_eu, 'nome', v_nome, 'ja_era', true);
  end if;
  if n.lancamento_iniciado_por is not null and not coalesce(p_assumir, false) then
    return jsonb_build_object('iniciado_por', n.lancamento_iniciado_por, 'nome', n.lancamento_iniciado_por_nome, 'de_outro', true);
  end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao set lancamento_iniciado_por = v_eu, lancamento_iniciado_por_nome = v_nome,
         lancamento_iniciado_em = now()
   where id = p_id;
  perform nf_registrar_evento(p_id,
    case when n.lancamento_iniciado_por is null then 'lancamento_iniciado' else 'lancamento_assumido' end,
    case when n.lancamento_iniciado_por is null then '{}'::jsonb
         else jsonb_build_object('de', n.lancamento_iniciado_por_nome) end);
  return jsonb_build_object('iniciado_por', v_eu, 'nome', v_nome);
end $$;
revoke execute on function nf_iniciar_lancamento(uuid, boolean) from public, anon;
grant  execute on function nf_iniciar_lancamento(uuid, boolean) to authenticated;

-- Trazer de volta: não depois que a CCI começou a lançar.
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
  if n.lancamento_iniciado_por is not null then
    raise exception '% já começou a lançar esta nota. Peça à CCI para devolver', coalesce(n.lancamento_iniciado_por_nome, 'A CCI');
  end if;

  perform set_config('cci.nf_rpc', '1', true);
  update nf_manifestacao set status_portal = 'em_preenchimento', enviada_em = null, enviada_por = null
   where id = p_id returning * into n;
  perform nf_registrar_evento(p_id, 'trazida_de_volta',
    case when nullif(trim(p_motivo), '') is null then '{}'::jsonb
         else jsonb_build_object('motivo', trim(p_motivo)) end);
  return n;
end $$;

-- Lançada pelo ERP: em nome de quem começou o lançamento.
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
    select n.id, n.status_portal, n.lancada_erp_ref, n.lancamento_iniciado_por, n.lancamento_iniciado_por_nome
      from nf_manifestacao n
     where n.id in (select (e->>'id')::uuid from jsonb_array_elements(coalesce(p_lancadas, '[]'::jsonb)) e)
       and n.status_portal <> 'lancada'
       for update
  loop
    v_conf := case r.status_portal
                when 'enviada'  then 'conferida'
                when 'pendente' then 'sem'
                else 'incompleta'
              end;
    update nf_manifestacao set
      status_portal = 'lancada', lancada_em = now(), lancada_por = r.lancamento_iniciado_por,
      lancamento_ref = coalesce(lancamento_ref, r.lancada_erp_ref),
      lancada_origem = 'erp', lancada_conferencia = v_conf, status_antes_erp = r.status_portal
     where id = r.id;
    insert into nf_manifestacao_evento (nf_manifestacao_id, tipo, usuario_id, usuario_nome, detalhe)
    values (r.id, 'lancada_erp', r.lancamento_iniciado_por, r.lancamento_iniciado_por_nome,
            jsonb_build_object('ref', r.lancada_erp_ref, 'conferencia', v_conf, 'status_anterior', r.status_portal));
    v_lancadas := v_lancadas + 1;
  end loop;

  return jsonb_build_object('no_erp', v_sim, 'fora_do_erp', v_nao, 'lancadas_agora', v_lancadas);
end $$;

-- ─── 4) Embalagem lembrada por rede ─────────────────────────────────────────
create table if not exists nf_produto_embalagem (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid references chaves_api(id) on delete cascade,
  as_rede_id   uuid references as_rede(id)    on delete cascade,
  codigo_barras text not null,
  embalagem_tipo text not null default 'caixa',
  unidades int not null check (unidades between 2 and 10000),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  constraint nf_produto_embalagem_xor check ((chave_api_id is null) <> (as_rede_id is null))
);
create unique index if not exists uq_nf_produto_embalagem_wp on nf_produto_embalagem(chave_api_id, codigo_barras) where chave_api_id is not null;
create unique index if not exists uq_nf_produto_embalagem_as on nf_produto_embalagem(as_rede_id, codigo_barras)   where as_rede_id is not null;
comment on table nf_produto_embalagem is 'Unidades por embalagem de cada produto (código de barras), lembradas pela rede.';

alter table nf_produto_embalagem enable row level security;
revoke all on nf_produto_embalagem from anon;
drop policy if exists nf_produto_embalagem_sel on nf_produto_embalagem;
create policy nf_produto_embalagem_sel on nf_produto_embalagem for select
  using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id));
-- Escrita só pela função abaixo.

create or replace function nf_embalagem_lembrar(p_cliente_id uuid, p_codigo text, p_tipo text, p_unidades int)
returns void language plpgsql security definer set search_path = public as $$
declare
  c clientes;
  v_cod text := nullif(regexp_replace(coalesce(p_codigo, ''), '\D', '', 'g'), '');
  v_tipo text := coalesce(nullif(trim(p_tipo), ''), 'caixa');
begin
  if not cci_nf_pode_ver_cliente(p_cliente_id) then raise exception 'Sem acesso a esta empresa'; end if;
  if v_cod is null or p_unidades is null or p_unidades < 2 or p_unidades > 10000 then return; end if;
  select * into c from clientes where id = p_cliente_id;
  if c.chave_api_id is not null then
    insert into nf_produto_embalagem (chave_api_id, codigo_barras, embalagem_tipo, unidades, atualizado_por)
    values (c.chave_api_id, v_cod, v_tipo, p_unidades, cci_jwt_usuario_id())
    on conflict (chave_api_id, codigo_barras) where chave_api_id is not null
    do update set embalagem_tipo = excluded.embalagem_tipo, unidades = excluded.unidades,
                  atualizado_em = now(), atualizado_por = excluded.atualizado_por;
  elsif c.as_rede_id is not null then
    insert into nf_produto_embalagem (as_rede_id, codigo_barras, embalagem_tipo, unidades, atualizado_por)
    values (c.as_rede_id, v_cod, v_tipo, p_unidades, cci_jwt_usuario_id())
    on conflict (as_rede_id, codigo_barras) where as_rede_id is not null
    do update set embalagem_tipo = excluded.embalagem_tipo, unidades = excluded.unidades,
                  atualizado_em = now(), atualizado_por = excluded.atualizado_por;
  end if;
end $$;
revoke execute on function nf_embalagem_lembrar(uuid, text, text, int) from public, anon;
grant  execute on function nf_embalagem_lembrar(uuid, text, text, int) to authenticated;

-- ─── 5) Regras por rede (com auditoria) ─────────────────────────────────────
create table if not exists nf_regras_rede (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid unique references chaves_api(id) on delete cascade,
  as_rede_id   uuid unique references as_rede(id)    on delete cascade,
  travar_itens_incompletos boolean not null default false,
  exigir_produto_erp       boolean not null default false,
  atualizado_em timestamptz not null default now(),
  atualizado_por_nome text,
  constraint nf_regras_rede_xor check ((chave_api_id is null) <> (as_rede_id is null))
);
comment on table nf_regras_rede is 'Regras da conferência por rede (Manifestação de Notas). Sem linha = tudo desligado.';

alter table nf_regras_rede enable row level security;
revoke all on nf_regras_rede from anon;
drop policy if exists nf_regras_rede_sel on nf_regras_rede;
-- Todos da rede leem (a tela do cliente precisa saber da regra para avisar).
create policy nf_regras_rede_sel on nf_regras_rede for select
  using ((cci_is_admin() and cci_admin_ve_rede(chave_api_id, as_rede_id)) or cci_rede_bate(chave_api_id, as_rede_id));

create table if not exists nf_regras_auditoria (
  id bigint generated always as identity primary key,
  chave_api_id uuid references chaves_api(id) on delete cascade,
  as_rede_id   uuid references as_rede(id)    on delete cascade,
  campo text not null,
  valor_antes text,
  valor_depois text,
  usuario_nome text,
  criado_em timestamptz not null default now()
);
alter table nf_regras_auditoria enable row level security;
revoke all on nf_regras_auditoria from anon;
drop policy if exists nf_regras_auditoria_sel on nf_regras_auditoria;
create policy nf_regras_auditoria_sel on nf_regras_auditoria for select
  using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, as_rede_id));

create or replace function nf_regras_salvar(p_chave_api_id uuid, p_as_rede_id uuid,
  p_travar_itens boolean, p_exigir_produto_erp boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  r nf_regras_rede;
  v_nome text := cci_usuario_atual_nome();
begin
  if not (cci_is_admin() and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
          and cci_admin_ve_rede(p_chave_api_id, p_as_rede_id)) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) altera as regras da rede';
  end if;
  if (p_chave_api_id is null) = (p_as_rede_id is null) then raise exception 'Informe a rede Webposto OU a Autosystem'; end if;

  select * into r from nf_regras_rede
   where chave_api_id is not distinct from p_chave_api_id and as_rede_id is not distinct from p_as_rede_id
   for update;

  if coalesce(r.travar_itens_incompletos, false) is distinct from coalesce(p_travar_itens, false) then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'travar_itens_incompletos',
            coalesce(r.travar_itens_incompletos, false)::text, coalesce(p_travar_itens, false)::text, v_nome);
  end if;
  if coalesce(r.exigir_produto_erp, false) is distinct from coalesce(p_exigir_produto_erp, false) then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'exigir_produto_erp',
            coalesce(r.exigir_produto_erp, false)::text, coalesce(p_exigir_produto_erp, false)::text, v_nome);
  end if;

  if r.id is null then
    insert into nf_regras_rede (chave_api_id, as_rede_id, travar_itens_incompletos, exigir_produto_erp, atualizado_por_nome)
    values (p_chave_api_id, p_as_rede_id, coalesce(p_travar_itens, false), coalesce(p_exigir_produto_erp, false), v_nome);
  else
    update nf_regras_rede set travar_itens_incompletos = coalesce(p_travar_itens, false),
           exigir_produto_erp = coalesce(p_exigir_produto_erp, false),
           atualizado_em = now(), atualizado_por_nome = v_nome
     where id = r.id;
  end if;
end $$;
revoke execute on function nf_regras_salvar(uuid, uuid, boolean, boolean) from public, anon;
grant  execute on function nf_regras_salvar(uuid, uuid, boolean, boolean) to authenticated;

-- Regras que valem para a empresa (sem linha = tudo desligado).
create or replace function nf_regras_do_cliente(p_cliente_id uuid)
returns nf_regras_rede language sql stable security definer set search_path = public as $$
  select r.* from clientes c
    join nf_regras_rede r on (r.chave_api_id = c.chave_api_id or r.as_rede_id = c.as_rede_id)
   where c.id = p_cliente_id
   limit 1
$$;
revoke execute on function nf_regras_do_cliente(uuid) from public, anon, authenticated;

-- ─── 6) Trava: item de estoque com código do ERP (regra exigir_produto_erp) ──
create or replace function nf_produto_exige_erp()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_cliente uuid;
begin
  if nf_rpc_liberado() or cci_is_admin() then return new; end if;   -- CCI corrige itens
  if coalesce(new.tipo_destinacao, 'estoque') <> 'estoque' or coalesce(new.produto_novo, false) then return new; end if;
  if nullif(trim(new.codigo_interno), '') is not null then return new; end if;
  select cliente_id into v_cliente from nf_manifestacao where id = new.nf_manifestacao_id;
  if coalesce((nf_regras_do_cliente(v_cliente)).exigir_produto_erp, false) then
    raise exception 'Produto sem código do ERP. Leia ou busque o produto no catálogo; se ele não existe no ERP, use "Produto novo" (regra da rede).';
  end if;
  return new;
end $$;
drop trigger if exists trg_nf_produto_exige_erp on nf_manifestacao_produto;
create trigger trg_nf_produto_exige_erp
  before insert or update of codigo_interno, tipo_destinacao, produto_novo on nf_manifestacao_produto
  for each row execute function nf_produto_exige_erp();

-- ─── 7) Envio com a trava de itens ──────────────────────────────────────────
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
  if coalesce((nf_regras_do_cliente(n.cliente_id)).travar_itens_incompletos, false) then
    if n.itens_informados is null then
      raise exception 'Informe quantos itens tem a nota antes de enviar (regra da rede)';
    end if;
    if v_itens <> n.itens_informados then
      raise exception 'A nota tem % itens e % foram conferidos. Pela regra da rede, só envia com todos os itens', n.itens_informados, v_itens;
    end if;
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

-- Quantidade de itens alterada (com a trava ligada) → histórico.
create or replace function nf_itens_informados_log()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.itens_informados is not null
     and new.itens_informados is distinct from old.itens_informados
     and coalesce((nf_regras_do_cliente(new.cliente_id)).travar_itens_incompletos, false) then
    insert into nf_manifestacao_evento (nf_manifestacao_id, tipo, usuario_id, usuario_nome, detalhe)
    values (new.id, 'itens_informados_alterado', cci_jwt_usuario_id(), cci_usuario_atual_nome(),
            jsonb_build_object('de', old.itens_informados, 'para', new.itens_informados));
  end if;
  return null;
end $$;
drop trigger if exists trg_nf_itens_informados_log on nf_manifestacao;
create trigger trg_nf_itens_informados_log after update of itens_informados on nf_manifestacao
  for each row execute function nf_itens_informados_log();

-- ─── 8) Tempo real ──────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['nf_regras_rede'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
