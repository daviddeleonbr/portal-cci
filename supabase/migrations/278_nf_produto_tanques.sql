-- ============================================================================
-- 278_nf_produto_tanques
--
-- Combustível na nota fiscal (DECISIONS D43): o recebedor informa quantos litros
-- entraram em cada tanque da unidade; a CCI vê a divisão para lançar no ERP.
--
--   tanques = [{ "codigo": "102", "nome": "TANQUE 02", "capacidade": 15000, "litros": 6000 }, ...]
--
-- Traz todos os tanques daquele combustível (litros 0 = não recebeu). null = item sem
-- tanque. A `quantidade` do item é sempre a soma dos litros — o banco calcula.
-- RLS e trava da nota enviada/lançada: as que a tabela já tem (121 e 261).
-- Idempotente.
-- ============================================================================

alter table nf_manifestacao_produto add column if not exists tanques jsonb;
comment on column nf_manifestacao_produto.tanques is 'Combustível: [{codigo, nome, capacidade, litros}] por tanque da unidade; quantidade = soma dos litros. null = sem tanque.';

create or replace function nf_produto_tanques()
returns trigger language plpgsql set search_path = public as $$
declare t jsonb; v_litros numeric; v_total numeric := 0;
begin
  if new.tanques is null or new.tanques = 'null'::jsonb then
    new.tanques := null;
    return new;
  end if;
  if jsonb_typeof(new.tanques) <> 'array' or jsonb_array_length(new.tanques) not between 1 and 50 then
    raise exception 'Lista de tanques inválida';
  end if;
  for t in select * from jsonb_array_elements(new.tanques) loop
    if coalesce(trim(t->>'codigo'), '') = '' or jsonb_typeof(t->'litros') is distinct from 'number' then
      raise exception 'Tanque sem código ou sem litros';
    end if;
    v_litros := (t->>'litros')::numeric;
    if v_litros < 0 then raise exception 'Os litros do tanque não podem ser negativos'; end if;
    v_total := v_total + v_litros;
  end loop;
  if v_total <= 0 then raise exception 'Informe quantos litros entraram em pelo menos um tanque'; end if;
  new.quantidade := v_total;
  new.embalagem_qtd := null; new.embalagem_tipo := null; new.unidades_por_embalagem := null;
  return new;
end $$;
revoke execute on function nf_produto_tanques() from public, anon, authenticated;

-- Os triggers BEFORE rodam em ordem alfabética: guarda → tanques → valor_da_nota
-- (o valor unitário usa a quantidade já somada).
drop trigger if exists trg_nf_produto_tanques on nf_manifestacao_produto;
create trigger trg_nf_produto_tanques
  before insert or update of tanques, quantidade on nf_manifestacao_produto
  for each row execute function nf_produto_tanques();

drop trigger if exists trg_nf_produto_valor_da_nota on nf_manifestacao_produto;
create trigger trg_nf_produto_valor_da_nota
  before update of quantidade, tanques on nf_manifestacao_produto
  for each row execute function nf_produto_valor_da_nota();
