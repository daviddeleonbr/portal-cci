-- ============================================================================
-- 263_nf_manifestacao_fase3_xml
--
-- Manifestação de Notas — Fase 3 do porte do NotaOK: XML da nota (DECISIONS D32).
--
--  1) nf_manifestacao_xml_item: os itens do XML (cProd, EAN, descrição, unidade,
--     quantidade, valores), ligados a um item conferido (produto_id) com o FATOR
--     (quantas unidades vêm em 1 unidade do XML — ex.: 1 CX = 12 un) e "Não veio".
--  2) nf_produto_vinculo (por rede): produto do fornecedor (CNPJ + cProd) → produto
--     do ERP (código + fator). Gravado quando a CCI liga um item à mão; na próxima
--     nota desse fornecedor a ligação é automática.
--  3) Ligação automática (nf_xml_ligar), nesta ordem: vínculo da rede → sugestão do
--     ERP (Autosystem: produto_fornec, gravada pela Edge nf-xml) → código de barras
--     do XML = código lido na conferência. Roda ao importar o XML e sempre que o
--     cliente adiciona/corrige um produto.
--  4) Regra da rede conferencia_xml (desligada por padrão): o cliente vê a lista de
--     itens da nota (sem a quantidade — conferência cega), confere ou marca "Não
--     veio"; nf_enviar só aceita com todo item do XML conferido ou "Não veio".
--
-- Quem importa o XML: a CCI (qualquer situação até lançar) ou o cliente enquanto a
-- nota está com ele. Escrita só por RPC. Depende da 262. Idempotente.
-- ============================================================================

-- ─── 1) Colunas ─────────────────────────────────────────────────────────────
alter table nf_manifestacao add column if not exists xml_importado_em timestamptz;
alter table nf_manifestacao add column if not exists xml_origem text;
alter table nf_manifestacao drop constraint if exists nf_manif_xml_origem_check;
alter table nf_manifestacao add constraint nf_manif_xml_origem_check
  check (xml_origem is null or xml_origem in ('erp', 'anexo', 'arquivo', 'sefaz'));

alter table nf_regras_rede add column if not exists conferencia_xml boolean not null default false;
comment on column nf_regras_rede.conferencia_xml is 'Cliente confere pela lista de itens do XML (quantidade escondida); envia só com tudo conferido ou "Não veio".';

-- ─── 2) Itens do XML ────────────────────────────────────────────────────────
create table if not exists nf_manifestacao_xml_item (
  id uuid primary key default gen_random_uuid(),
  nf_manifestacao_id uuid not null references nf_manifestacao(id) on delete cascade,
  n_item int not null,
  codigo_fornecedor text,
  ean text,
  ean_trib text,
  descricao text,
  ncm text,
  cfop text,
  unidade text,
  quantidade numeric(14,4) not null default 0,
  valor_unitario numeric(16,6) not null default 0,
  valor_total numeric(14,2) not null default 0,
  produto_id uuid references nf_manifestacao_produto(id) on delete set null,
  fator numeric(14,4) not null default 1 check (fator > 0),
  vinculo_origem text check (vinculo_origem in ('manual', 'de_para', 'erp', 'ean', 'cliente')),
  nao_veio boolean not null default false,
  sugestao_codigo text,           -- Autosystem: produto do ERP vinculado ao cProd (produto_fornec)
  sugestao_descricao text,
  sugestao_fator numeric(14,4),
  criado_em timestamptz not null default now(),
  unique (nf_manifestacao_id, n_item)
);
create index if not exists idx_nf_xml_item_nf on nf_manifestacao_xml_item(nf_manifestacao_id);
create index if not exists idx_nf_xml_item_produto on nf_manifestacao_xml_item(produto_id);

alter table nf_manifestacao_xml_item enable row level security;
revoke all on nf_manifestacao_xml_item from anon;
drop policy if exists nf_xml_item_sel on nf_manifestacao_xml_item;
create policy nf_xml_item_sel on nf_manifestacao_xml_item
  for select using (cci_pode_ver_manifestacao(nf_manifestacao_id));
-- Escrita só pelas RPCs abaixo.

-- ─── 3) Vínculos da rede (de-para) ──────────────────────────────────────────
create table if not exists nf_produto_vinculo (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid references chaves_api(id) on delete cascade,
  as_rede_id   uuid references as_rede(id)    on delete cascade,
  cnpj_fornecedor text not null,
  codigo_fornecedor text not null,
  codigo_erp text not null,
  descricao_erp text,
  fator numeric(14,4) not null default 1 check (fator > 0),
  atualizado_em timestamptz not null default now(),
  atualizado_por_nome text,
  constraint nf_produto_vinculo_xor check ((chave_api_id is null) <> (as_rede_id is null))
);
create unique index if not exists uq_nf_produto_vinculo_wp on nf_produto_vinculo(chave_api_id, cnpj_fornecedor, codigo_fornecedor) where chave_api_id is not null;
create unique index if not exists uq_nf_produto_vinculo_as on nf_produto_vinculo(as_rede_id, cnpj_fornecedor, codigo_fornecedor)   where as_rede_id is not null;
comment on table nf_produto_vinculo is 'De-para por rede: produto do fornecedor (CNPJ + cProd do XML) → produto do ERP, com o fator para unidades.';

alter table nf_produto_vinculo enable row level security;
revoke all on nf_produto_vinculo from anon;
drop policy if exists nf_produto_vinculo_sel on nf_produto_vinculo;
create policy nf_produto_vinculo_sel on nf_produto_vinculo for select
  using ((cci_is_admin() and cci_admin_ve_rede(chave_api_id, as_rede_id)) or cci_rede_bate(chave_api_id, as_rede_id));

-- ─── 4) Guarda: colunas do XML só pelas RPCs ────────────────────────────────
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
      new.lancamento_iniciado_por, new.lancamento_iniciado_por_nome, new.lancamento_iniciado_em,
      new.xml_importado_em, new.xml_origem)
     is distinct from
     (old.enviada_em, old.enviada_por, old.lancada_em, old.lancada_por, old.lancamento_ref,
      old.lancada_origem, old.lancada_conferencia, old.status_antes_erp,
      old.devolvida_em, old.devolvida_por,
      old.motivo_devolucao, old.motivo_devol_nf, old.motivo_devol_boleto,
      old.lancada_erp, old.lancada_erp_ref, old.lancada_erp_data, old.lancada_erp_usuario, old.erp_verificada_em,
      old.lancamento_iniciado_por, old.lancamento_iniciado_por_nome, old.lancamento_iniciado_em,
      old.xml_importado_em, old.xml_origem) then
    raise exception 'Estes campos são gravados só pelas ações da CCI';
  end if;

  if old.status_portal in ('enviada', 'lancada') then
    raise exception 'Esta nota já está com a CCI e não pode ser alterada';
  end if;
  return new;
end $$;

-- ─── 5) Quem mexe no XML ────────────────────────────────────────────────────
-- CCI (admin com notas_fiscais) até a nota ser lançada; cliente só enquanto ela
-- está com ele.
create or replace function nf_xml_pode_mexer(n nf_manifestacao)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_nf_pode_ver_cliente(n.cliente_id) and (
    (cci_nf_admin_pode(n.cliente_id) and n.status_portal <> 'lancada')
    or (not cci_is_admin() and n.status_portal in ('pendente', 'em_preenchimento', 'devolvida')))
$$;
revoke execute on function nf_xml_pode_mexer(nf_manifestacao) from public, anon, authenticated;

-- Só dígitos, sem zeros à esquerda (UPC de 12 × EAN-13 com zero é o mesmo código).
create or replace function nf_gtin(p text) returns text language sql immutable as $$
  select nullif(ltrim(regexp_replace(coalesce(p, ''), '\D', '', 'g'), '0'), '')
$$;

-- ─── 6) Ligação automática ──────────────────────────────────────────────────
create or replace function nf_xml_ligar(p_nf uuid)
returns int language plpgsql security definer set search_path = public as $$
declare
  n nf_manifestacao; c clientes; x record; v record; alvo uuid; qtd int := 0;
  v_cnpj text; v_emb int;
begin
  select * into n from nf_manifestacao where id = p_nf;
  if n.id is null then return 0; end if;
  select * into c from clientes where id = n.cliente_id;
  v_cnpj := regexp_replace(coalesce(n.cnpj_fornecedor, ''), '\D', '', 'g');
  -- (Não liga o flag cci.nf_rpc: roda também no trigger do produto, numa
  --  transação do cliente; só grava em nf_manifestacao_xml_item, que não tem guarda.)

  for x in select * from nf_manifestacao_xml_item
            where nf_manifestacao_id = p_nf and produto_id is null and not nao_veio order by n_item loop
    alvo := null;

    -- 1) vínculo gravado pela rede para este fornecedor + código
    select * into v from nf_produto_vinculo pv
     where pv.cnpj_fornecedor = v_cnpj and pv.codigo_fornecedor = x.codigo_fornecedor
       and ((c.chave_api_id is not null and pv.chave_api_id = c.chave_api_id)
         or (c.as_rede_id   is not null and pv.as_rede_id   = c.as_rede_id))
     limit 1;
    if found then
      select p.id into alvo from nf_manifestacao_produto p
       where p.nf_manifestacao_id = p_nf and trim(p.codigo_interno) = v.codigo_erp
         and not exists (select 1 from nf_manifestacao_xml_item o where o.produto_id = p.id)
       order by p.ordem limit 1;
      if alvo is not null then
        update nf_manifestacao_xml_item set produto_id = alvo, fator = v.fator, vinculo_origem = 'de_para' where id = x.id;
        qtd := qtd + 1; continue;
      end if;
    end if;

    -- 2) sugestão do ERP (Autosystem: produto_fornec)
    if x.sugestao_codigo is not null then
      select p.id into alvo from nf_manifestacao_produto p
       where p.nf_manifestacao_id = p_nf and trim(p.codigo_interno) = x.sugestao_codigo
         and not exists (select 1 from nf_manifestacao_xml_item o where o.produto_id = p.id)
       order by p.ordem limit 1;
      if alvo is not null then
        update nf_manifestacao_xml_item set produto_id = alvo, fator = coalesce(x.sugestao_fator, 1), vinculo_origem = 'erp' where id = x.id;
        qtd := qtd + 1; continue;
      end if;
    end if;

    -- 3) código de barras do XML = código lido na conferência
    select p.id into alvo from nf_manifestacao_produto p
     where p.nf_manifestacao_id = p_nf and nf_gtin(p.codigo_barras) is not null
       and nf_gtin(p.codigo_barras) in (nf_gtin(x.ean), nf_gtin(x.ean_trib))
       and not exists (select 1 from nf_manifestacao_xml_item o where o.produto_id = p.id)
     order by p.ordem limit 1;
    if alvo is not null then
      -- Leu o código da UNIDADE (cEANTrib) e o XML vem em caixa (cEAN diferente):
      -- usa a embalagem que a rede lembrou para esse código, se houver.
      v_emb := null;
      if nf_gtin(x.ean) is distinct from nf_gtin(x.ean_trib) then
        select e.unidades into v_emb from nf_produto_embalagem e
         where nf_gtin(e.codigo_barras) = nf_gtin(x.ean)
           and ((c.chave_api_id is not null and e.chave_api_id = c.chave_api_id)
             or (c.as_rede_id   is not null and e.as_rede_id   = c.as_rede_id))
         limit 1;
      end if;
      update nf_manifestacao_xml_item set produto_id = alvo, fator = coalesce(v_emb, 1), vinculo_origem = 'ean' where id = x.id;
      qtd := qtd + 1;
    end if;
  end loop;
  return qtd;
end $$;
revoke execute on function nf_xml_ligar(uuid) from public, anon, authenticated;

-- Produto novo ou com código alterado → tenta ligar ao XML na hora.
create or replace function nf_produto_religar_xml()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from nf_manifestacao_xml_item where nf_manifestacao_id = new.nf_manifestacao_id) then
    perform nf_xml_ligar(new.nf_manifestacao_id);
  end if;
  return null;
end $$;
drop trigger if exists trg_nf_produto_religar_xml on nf_manifestacao_produto;
create trigger trg_nf_produto_religar_xml
  after insert or update of codigo_barras, codigo_interno on nf_manifestacao_produto
  for each row execute function nf_produto_religar_xml();

-- ─── 7) RPCs da tela ────────────────────────────────────────────────────────
-- p_itens: [{ n_item, codigo_fornecedor, ean, ean_trib, descricao, ncm, cfop,
--             unidade, quantidade, valor_unitario, valor_total }]
create or replace function nf_xml_importar(p_nf uuid, p_chave text, p_itens jsonb, p_origem text default 'arquivo')
returns jsonb language plpgsql security definer set search_path = public as $$
declare n nf_manifestacao; v_lig int; v_qtd int;
begin
  select * into n from nf_manifestacao where id = p_nf for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Nota não encontrada'; end if;
  if not nf_xml_pode_mexer(n) then
    raise exception 'Os itens do XML não podem ser alterados agora (a nota já está com a CCI ou foi lançada)';
  end if;
  if coalesce(p_origem, '') not in ('erp', 'anexo', 'arquivo', 'sefaz') then raise exception 'Origem do XML inválida'; end if;
  if regexp_replace(coalesce(p_chave, ''), '\D', '', 'g') <> regexp_replace(coalesce(n.chave_documento, ''), '\D', '', 'g') then
    raise exception 'Este XML é de outra nota (a chave de acesso não confere).';
  end if;
  if jsonb_typeof(p_itens) <> 'array' or jsonb_array_length(p_itens) = 0 then
    raise exception 'O XML não tem itens.';
  end if;
  v_qtd := jsonb_array_length(p_itens);

  perform set_config('cci.nf_rpc', '1', true);
  delete from nf_manifestacao_xml_item where nf_manifestacao_id = p_nf;
  insert into nf_manifestacao_xml_item (nf_manifestacao_id, n_item, codigo_fornecedor, ean, ean_trib, descricao,
                                        ncm, cfop, unidade, quantidade, valor_unitario, valor_total)
  select p_nf, (i->>'n_item')::int, nullif(trim(i->>'codigo_fornecedor'), ''),
         nullif(regexp_replace(coalesce(i->>'ean', ''), '\D', '', 'g'), ''),
         nullif(regexp_replace(coalesce(i->>'ean_trib', ''), '\D', '', 'g'), ''),
         left(i->>'descricao', 300), left(i->>'ncm', 10), left(i->>'cfop', 6), left(i->>'unidade', 10),
         coalesce((i->>'quantidade')::numeric, 0), coalesce((i->>'valor_unitario')::numeric, 0),
         coalesce((i->>'valor_total')::numeric, 0)
    from jsonb_array_elements(p_itens) i
  on conflict (nf_manifestacao_id, n_item) do nothing;

  update nf_manifestacao set xml_importado_em = now(), xml_origem = p_origem,
         status_portal = case when status_portal = 'pendente' and not cci_is_admin() then 'em_preenchimento' else status_portal end
   where id = p_nf;
  v_lig := nf_xml_ligar(p_nf);
  perform nf_registrar_evento(p_nf, 'xml_importado',
    jsonb_build_object('itens', v_qtd, 'ligados', v_lig, 'origem', p_origem));
  return jsonb_build_object('itens', v_qtd, 'ligados', v_lig);
end $$;

-- CCI liga (ou desliga, p_produto null) um item do XML a um item conferido e grava
-- o vínculo da rede (quando o item conferido tem código do ERP).
create or replace function nf_xml_vincular(p_xml_item uuid, p_produto uuid, p_fator numeric default 1)
returns void language plpgsql security definer set search_path = public as $$
declare x nf_manifestacao_xml_item; n nf_manifestacao; c clientes; p nf_manifestacao_produto; v_cnpj text;
begin
  select * into x from nf_manifestacao_xml_item where id = p_xml_item;
  select * into n from nf_manifestacao where id = x.nf_manifestacao_id;
  if x.id is null or n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Item não encontrado'; end if;
  if not cci_nf_admin_pode(n.cliente_id) then raise exception 'Só a CCI liga os itens do XML ao ERP'; end if;
  if coalesce(p_fator, 1) <= 0 then raise exception 'O fator precisa ser maior que zero'; end if;

  if p_produto is null then
    update nf_manifestacao_xml_item set produto_id = null, vinculo_origem = null, fator = 1 where id = p_xml_item;
    return;
  end if;
  select * into p from nf_manifestacao_produto where id = p_produto and nf_manifestacao_id = x.nf_manifestacao_id;
  if p.id is null then raise exception 'Item conferido não encontrado nesta nota'; end if;

  -- Um item conferido fica ligado a um só item do XML.
  update nf_manifestacao_xml_item set produto_id = null, vinculo_origem = null, fator = 1
   where nf_manifestacao_id = x.nf_manifestacao_id and produto_id = p_produto and id <> p_xml_item;
  update nf_manifestacao_xml_item set produto_id = p_produto, fator = coalesce(p_fator, 1),
         vinculo_origem = 'manual', nao_veio = false
   where id = p_xml_item;

  v_cnpj := nullif(regexp_replace(coalesce(n.cnpj_fornecedor, ''), '\D', '', 'g'), '');
  if nullif(trim(p.codigo_interno), '') is not null and x.codigo_fornecedor is not null and v_cnpj is not null then
    select * into c from clientes where id = n.cliente_id;
    if c.chave_api_id is not null then
      insert into nf_produto_vinculo (chave_api_id, cnpj_fornecedor, codigo_fornecedor, codigo_erp, descricao_erp, fator, atualizado_por_nome)
      values (c.chave_api_id, v_cnpj, x.codigo_fornecedor, trim(p.codigo_interno), p.descricao, coalesce(p_fator, 1), cci_usuario_atual_nome())
      on conflict (chave_api_id, cnpj_fornecedor, codigo_fornecedor) where chave_api_id is not null do update
        set codigo_erp = excluded.codigo_erp, descricao_erp = excluded.descricao_erp, fator = excluded.fator,
            atualizado_em = now(), atualizado_por_nome = excluded.atualizado_por_nome;
    elsif c.as_rede_id is not null then
      insert into nf_produto_vinculo (as_rede_id, cnpj_fornecedor, codigo_fornecedor, codigo_erp, descricao_erp, fator, atualizado_por_nome)
      values (c.as_rede_id, v_cnpj, x.codigo_fornecedor, trim(p.codigo_interno), p.descricao, coalesce(p_fator, 1), cci_usuario_atual_nome())
      on conflict (as_rede_id, cnpj_fornecedor, codigo_fornecedor) where as_rede_id is not null do update
        set codigo_erp = excluded.codigo_erp, descricao_erp = excluded.descricao_erp, fator = excluded.fator,
            atualizado_em = now(), atualizado_por_nome = excluded.atualizado_por_nome;
    end if;
  end if;
end $$;

-- Cliente liga o produto que acabou de conferir ao item da nota (sem gravar vínculo).
create or replace function nf_xml_ligar_item(p_xml_item uuid, p_produto uuid)
returns void language plpgsql security definer set search_path = public as $$
declare x nf_manifestacao_xml_item; n nf_manifestacao;
begin
  select * into x from nf_manifestacao_xml_item where id = p_xml_item;
  select * into n from nf_manifestacao where id = x.nf_manifestacao_id;
  if x.id is null or n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Item não encontrado'; end if;
  if not nf_xml_pode_mexer(n) then raise exception 'A nota não está em conferência'; end if;
  if p_produto is not null and not exists (select 1 from nf_manifestacao_produto where id = p_produto and nf_manifestacao_id = n.id) then
    raise exception 'Item conferido não encontrado nesta nota';
  end if;
  if p_produto is not null then
    update nf_manifestacao_xml_item set produto_id = null, vinculo_origem = null, fator = 1
     where nf_manifestacao_id = n.id and produto_id = p_produto and id <> p_xml_item;
  end if;
  update nf_manifestacao_xml_item set produto_id = p_produto,
         vinculo_origem = case when p_produto is null then null else 'cliente' end,
         nao_veio = case when p_produto is null then nao_veio else false end
   where id = p_xml_item;
end $$;

-- "Não veio" (cliente na conferência ou CCI).
create or replace function nf_xml_nao_veio(p_xml_item uuid, p_nao_veio boolean)
returns void language plpgsql security definer set search_path = public as $$
declare x nf_manifestacao_xml_item; n nf_manifestacao;
begin
  select * into x from nf_manifestacao_xml_item where id = p_xml_item;
  select * into n from nf_manifestacao where id = x.nf_manifestacao_id;
  if x.id is null or n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Item não encontrado'; end if;
  if not nf_xml_pode_mexer(n) then raise exception 'A nota não está em conferência'; end if;
  update nf_manifestacao_xml_item set nao_veio = coalesce(p_nao_veio, false),
         produto_id = case when coalesce(p_nao_veio, false) then null else produto_id end,
         vinculo_origem = case when coalesce(p_nao_veio, false) then null else vinculo_origem end
   where id = p_xml_item;
end $$;

create or replace function nf_xml_religar(p_nf uuid)
returns int language plpgsql security definer set search_path = public as $$
declare n nf_manifestacao;
begin
  select * into n from nf_manifestacao where id = p_nf;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Nota não encontrada'; end if;
  return nf_xml_ligar(p_nf);
end $$;

-- Edge nf-xml (service_role): sugestões do Autosystem por item do XML.
-- p_itens: [{ n_item, codigo, descricao, fator }]
create or replace function nf_xml_sugestoes_erp(p_nf uuid, p_itens jsonb)
returns jsonb language plpgsql security definer set search_path = public as $$
declare v_sug int; v_lig int;
begin
  update nf_manifestacao_xml_item x set sugestao_codigo = s.codigo, sugestao_descricao = s.descricao,
         sugestao_fator = case when coalesce(s.fator, 0) > 0 then s.fator else 1 end
    from jsonb_to_recordset(coalesce(p_itens, '[]'::jsonb)) as s(n_item int, codigo text, descricao text, fator numeric)
   where x.nf_manifestacao_id = p_nf and x.n_item = s.n_item;
  get diagnostics v_sug = row_count;
  v_lig := nf_xml_ligar(p_nf);
  return jsonb_build_object('sugeridos', v_sug, 'ligados', v_lig);
end $$;

revoke execute on function nf_xml_importar(uuid, text, jsonb, text) from public, anon;
revoke execute on function nf_xml_vincular(uuid, uuid, numeric)     from public, anon;
revoke execute on function nf_xml_ligar_item(uuid, uuid)            from public, anon;
revoke execute on function nf_xml_nao_veio(uuid, boolean)           from public, anon;
revoke execute on function nf_xml_religar(uuid)                     from public, anon;
revoke execute on function nf_xml_sugestoes_erp(uuid, jsonb)        from public, anon, authenticated;
grant  execute on function nf_xml_importar(uuid, text, jsonb, text) to authenticated;
grant  execute on function nf_xml_vincular(uuid, uuid, numeric)     to authenticated;
grant  execute on function nf_xml_ligar_item(uuid, uuid)            to authenticated;
grant  execute on function nf_xml_nao_veio(uuid, boolean)           to authenticated;
grant  execute on function nf_xml_religar(uuid)                     to authenticated;
grant  execute on function nf_xml_sugestoes_erp(uuid, jsonb)        to service_role;

-- ─── 8) Regras: agora com a conferência pelo XML ────────────────────────────
drop function if exists nf_regras_salvar(uuid, uuid, boolean, boolean);
create or replace function nf_regras_salvar(p_chave_api_id uuid, p_as_rede_id uuid,
  p_travar_itens boolean, p_exigir_produto_erp boolean, p_conferencia_xml boolean default null)
returns void language plpgsql security definer set search_path = public as $$
declare
  r nf_regras_rede;
  v_nome text := cci_usuario_atual_nome();
  v_xml boolean;
begin
  if not (cci_is_admin() and coalesce((auth.jwt() -> 'cci_permissoes') ? 'notas_fiscais', false)
          and cci_admin_ve_rede(p_chave_api_id, p_as_rede_id)) then
    raise exception 'Só a CCI (permissão Manifestação de Notas) altera as regras da rede';
  end if;
  if (p_chave_api_id is null) = (p_as_rede_id is null) then raise exception 'Informe a rede Webposto OU a Autosystem'; end if;

  select * into r from nf_regras_rede
   where chave_api_id is not distinct from p_chave_api_id and as_rede_id is not distinct from p_as_rede_id
   for update;
  v_xml := coalesce(p_conferencia_xml, r.conferencia_xml, false);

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
  if coalesce(r.conferencia_xml, false) is distinct from v_xml then
    insert into nf_regras_auditoria (chave_api_id, as_rede_id, campo, valor_antes, valor_depois, usuario_nome)
    values (p_chave_api_id, p_as_rede_id, 'conferencia_xml', coalesce(r.conferencia_xml, false)::text, v_xml::text, v_nome);
  end if;

  if r.id is null then
    insert into nf_regras_rede (chave_api_id, as_rede_id, travar_itens_incompletos, exigir_produto_erp, conferencia_xml, atualizado_por_nome)
    values (p_chave_api_id, p_as_rede_id, coalesce(p_travar_itens, false), coalesce(p_exigir_produto_erp, false), v_xml, v_nome);
  else
    update nf_regras_rede set travar_itens_incompletos = coalesce(p_travar_itens, false),
           exigir_produto_erp = coalesce(p_exigir_produto_erp, false), conferencia_xml = v_xml,
           atualizado_em = now(), atualizado_por_nome = v_nome
     where id = r.id;
  end if;
end $$;
revoke execute on function nf_regras_salvar(uuid, uuid, boolean, boolean, boolean) from public, anon;
grant  execute on function nf_regras_salvar(uuid, uuid, boolean, boolean, boolean) to authenticated;

-- ─── 9) Envio: com a conferência pelo XML ligada, todo item da nota resolvido ─
create or replace function nf_enviar(p_id uuid)
returns nf_manifestacao language plpgsql security definer set search_path = public as $$
declare
  n nf_manifestacao;
  v_itens int; v_sem_dest int; v_nf int; v_bol int; v_xml_pend int;
  rg nf_regras_rede;
begin
  select * into n from nf_manifestacao where id = p_id for update;
  if n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then
    raise exception 'Nota não encontrada';
  end if;
  if n.status_portal not in ('pendente', 'em_preenchimento', 'devolvida') then
    raise exception 'Esta nota não pode ser enviada agora (situação: %)', n.status_portal;
  end if;
  rg := nf_regras_do_cliente(n.cliente_id);

  select count(*), count(*) filter (where tipo_destinacao is null)
    into v_itens, v_sem_dest from nf_manifestacao_produto where nf_manifestacao_id = p_id;
  select count(*) filter (where tipo = 'nota_fiscal'), count(*) filter (where tipo = 'boleto')
    into v_nf, v_bol from nf_manifestacao_arquivo where nf_manifestacao_id = p_id;

  if v_itens = 0 then raise exception 'Cadastre ao menos 1 produto'; end if;
  if v_sem_dest > 0 then
    raise exception '% produto(s) sem destinação definida (estoque ou uso e consumo).', v_sem_dest;
  end if;
  if coalesce(rg.travar_itens_incompletos, false) then
    if n.itens_informados is null then
      raise exception 'Informe quantos itens tem a nota antes de enviar (regra da rede)';
    end if;
    if v_itens <> n.itens_informados then
      raise exception 'A nota tem % itens e % foram conferidos. Pela regra da rede, só envia com todos os itens', n.itens_informados, v_itens;
    end if;
  end if;
  if coalesce(rg.conferencia_xml, false) and n.xml_importado_em is not null then
    select count(*) into v_xml_pend from nf_manifestacao_xml_item
     where nf_manifestacao_id = p_id and produto_id is null and not nao_veio;
    if v_xml_pend > 0 then
      raise exception '% item(ns) da nota ainda sem conferência. Confira ou marque "Não veio" (regra da rede)', v_xml_pend;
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

-- ─── 10) Tempo real ─────────────────────────────────────────────────────────
do $$
declare t text;
begin
  foreach t in array array['nf_manifestacao_xml_item'] loop
    if not exists (select 1 from pg_publication_tables
                    where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = t) then
      execute format('alter publication supabase_realtime add table public.%I', t);
    end if;
  end loop;
end $$;
