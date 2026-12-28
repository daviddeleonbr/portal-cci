-- ============================================================================
-- 277_nf_envio_com_certificado
--
-- Envio da nota à CCI quando a empresa tem certificado A1 (DECISIONS D42):
-- o recebedor lê a chave, dá a Ciência e os itens vêm da SEFAZ na ordem da nota. Ele
-- toca em cada item, acha o produto do ERP pelo código de barras e informa a
-- quantidade; depois fotografa a nota e o boleto e envia.
--
--  1) nf_manifestacao_xml_item: unidade/quantidade TRIBUTÁVEIS (uTrib/qTrib — quantas
--     unidades vêm na caixa) e valor_nota (quanto o item pesa no total da nota).
--  2) nf_certificado_da_nota(nf): o cliente pergunta só "tem certificado válido?"
--     (nf_certificado continua visível só para a CCI).
--  3) nf_xml_ligar_item ganha o fator.
--  4) Valor unitário do produto = valor do item na nota ÷ quantidade recebida.
--  5) nf_enviar: com certificado e itens carregados, todo item precisa estar
--     conferido ou "Não veio" (antes só com a regra conferencia_xml).
--
-- A Ciência pelo cliente é liberada na Edge nf-sefaz. Depende da 271. Idempotente.
-- ============================================================================

-- ─── 1) Colunas do XML ──────────────────────────────────────────────────────
alter table nf_manifestacao_xml_item add column if not exists unidade_trib text;
alter table nf_manifestacao_xml_item add column if not exists quantidade_trib numeric(14,4);
alter table nf_manifestacao_xml_item add column if not exists valor_nota numeric(14,2);
comment on column nf_manifestacao_xml_item.valor_nota is 'Quanto o item pesa no total da nota: produtos − desconto + frete, seguro, outras, IPI e ST.';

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
                                        ncm, cfop, unidade, quantidade, valor_unitario, valor_total,
                                        unidade_trib, quantidade_trib, valor_nota)
  select p_nf, (i->>'n_item')::int, nullif(trim(i->>'codigo_fornecedor'), ''),
         nullif(regexp_replace(coalesce(i->>'ean', ''), '\D', '', 'g'), ''),
         nullif(regexp_replace(coalesce(i->>'ean_trib', ''), '\D', '', 'g'), ''),
         left(i->>'descricao', 300), left(i->>'ncm', 10), left(i->>'cfop', 6), left(i->>'unidade', 10),
         coalesce((i->>'quantidade')::numeric, 0), coalesce((i->>'valor_unitario')::numeric, 0),
         coalesce((i->>'valor_total')::numeric, 0),
         nullif(left(i->>'unidade_trib', 10), ''), nullif((i->>'quantidade_trib')::numeric, 0),
         (i->>'valor_nota')::numeric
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

-- ─── 2) A empresa tem certificado válido? ───────────────────────────────────
create or replace function nf_tem_certificado_valido(p_cliente_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from clientes c
      join nf_certificado k on k.raiz = left(regexp_replace(coalesce(c.cnpj, ''), '\D', '', 'g'), 8)
     where c.id = p_cliente_id and k.validade > now())
$$;
revoke execute on function nf_tem_certificado_valido(uuid) from public, anon, authenticated;

create or replace function nf_certificado_da_nota(p_nf uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select coalesce((select cci_nf_pode_ver_cliente(n.cliente_id) and nf_tem_certificado_valido(n.cliente_id)
                     from nf_manifestacao n where n.id = p_nf), false)
$$;
revoke execute on function nf_certificado_da_nota(uuid) from public, anon;
grant  execute on function nf_certificado_da_nota(uuid) to authenticated;

-- ─── 3) Ligar o produto conferido ao item da nota, com o fator ──────────────
-- p_fator: unidades em 1 unidade da nota (1 CX = 12), para a CCI comparar as quantidades.
drop function if exists nf_xml_ligar_item(uuid, uuid);
create or replace function nf_xml_ligar_item(p_xml_item uuid, p_produto uuid, p_fator numeric default null)
returns void language plpgsql security definer set search_path = public as $$
declare x nf_manifestacao_xml_item; n nf_manifestacao;
begin
  select * into x from nf_manifestacao_xml_item where id = p_xml_item;
  select * into n from nf_manifestacao where id = x.nf_manifestacao_id;
  if x.id is null or n.id is null or not cci_nf_pode_ver_cliente(n.cliente_id) then raise exception 'Item não encontrado'; end if;
  if not nf_xml_pode_mexer(n) then raise exception 'A nota não está em conferência'; end if;
  if coalesce(p_fator, 1) <= 0 then raise exception 'O fator precisa ser maior que zero'; end if;
  if p_produto is not null and not exists (select 1 from nf_manifestacao_produto where id = p_produto and nf_manifestacao_id = n.id) then
    raise exception 'Item conferido não encontrado nesta nota';
  end if;
  if p_produto is not null then
    update nf_manifestacao_xml_item set produto_id = null, vinculo_origem = null, fator = 1
     where nf_manifestacao_id = n.id and produto_id = p_produto and id <> p_xml_item;
  end if;
  update nf_manifestacao_xml_item set produto_id = p_produto,
         vinculo_origem = case when p_produto is null then null else 'cliente' end,
         fator = case when p_produto is null then 1 else coalesce(p_fator, fator) end,
         nao_veio = case when p_produto is null then nao_veio else false end
   where id = p_xml_item;
end $$;
revoke execute on function nf_xml_ligar_item(uuid, uuid, numeric) from public, anon;
grant  execute on function nf_xml_ligar_item(uuid, uuid, numeric) to authenticated;

-- ─── 4) Valor unitário pela nota ────────────────────────────────────────────
-- valor unitário = valor do item na nota ÷ quantidade recebida (em unidades). Vale para
-- toda ligação (cliente, CCI ou automática) e é refeito quando a quantidade muda.
create or replace function nf_valor_item_nota(x nf_manifestacao_xml_item)
returns numeric language sql immutable as $$ select coalesce(x.valor_nota, x.valor_total, 0) $$;

create or replace function nf_produto_valor_da_nota()
returns trigger language plpgsql security definer set search_path = public as $$
declare x nf_manifestacao_xml_item;
begin
  select * into x from nf_manifestacao_xml_item where produto_id = new.id limit 1;
  if x.id is not null and new.quantidade > 0 then
    new.valor_unitario := round(nf_valor_item_nota(x) / new.quantidade, 4);
  end if;
  return new;
end $$;
drop trigger if exists trg_nf_produto_valor_da_nota on nf_manifestacao_produto;
create trigger trg_nf_produto_valor_da_nota
  before update of quantidade on nf_manifestacao_produto
  for each row execute function nf_produto_valor_da_nota();

create or replace function nf_xml_item_valor_no_produto()
returns trigger language plpgsql security definer set search_path = public as $$
declare v_flag text := current_setting('cci.nf_rpc', true);
begin
  -- A CCI também liga itens com a nota já enviada, quando o produto está travado:
  -- o flag vale só para estes dois updates do valor.
  perform set_config('cci.nf_rpc', '1', true);
  if old.produto_id is not null and old.produto_id is distinct from new.produto_id then
    update nf_manifestacao_produto set valor_unitario = 0 where id = old.produto_id;
  end if;
  if new.produto_id is not null then
    update nf_manifestacao_produto set valor_unitario = round(nf_valor_item_nota(new) / quantidade, 4)
     where id = new.produto_id and quantidade > 0;
  end if;
  perform set_config('cci.nf_rpc', coalesce(v_flag, ''), true);
  return null;
end $$;
drop trigger if exists trg_nf_xml_item_valor on nf_manifestacao_xml_item;
create trigger trg_nf_xml_item_valor
  after update of produto_id on nf_manifestacao_xml_item
  for each row when (old.produto_id is distinct from new.produto_id)
  execute function nf_xml_item_valor_no_produto();
revoke execute on function nf_produto_valor_da_nota()     from public, anon, authenticated;
revoke execute on function nf_xml_item_valor_no_produto() from public, anon, authenticated;

-- ─── 5) Envio ───────────────────────────────────────────────────────────────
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
  -- Regra da rede, ou empresa com certificado A1 (277: a conferência é pela lista da
  -- nota). Na devolvida o cliente só vê o que a CCI marcou, então não trava pelo resto.
  if n.xml_importado_em is not null and (coalesce(rg.conferencia_xml, false)
       or (n.status_portal <> 'devolvida' and nf_tem_certificado_valido(n.cliente_id))) then
    select count(*) into v_xml_pend from nf_manifestacao_xml_item
     where nf_manifestacao_id = p_id and produto_id is null and not nao_veio;
    if v_xml_pend > 0 then
      raise exception '% item(ns) da nota ainda sem conferência. Confira ou marque "Não veio"', v_xml_pend;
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
