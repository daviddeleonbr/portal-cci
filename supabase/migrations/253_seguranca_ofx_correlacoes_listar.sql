-- ============================================================================
-- 253 — Fecha ofx_correlacoes_listar (resíduo da 249)
-- ============================================================================
-- A 249 fechou ofx_correlacao_criar/excluir (SECURITY DEFINER sem checagem),
-- mas esqueceu a irmã de LEITURA: ofx_correlacoes_listar (046) continuava
-- SECURITY DEFINER, sem search_path, sem checar o chamador e com EXECUTE
-- default pra anon/authenticated. Resultado: qualquer um com a anon key (que
-- vai no bundle) lia o extrato conciliado (descrição, valor, documento) de
-- qualquer empresa passando p_cliente_id + p_conta_codigo — contornando a RLS
-- de ofx_correlacao/ofx_correlacao_item (120: admin-only).
--
-- Agora: mesmo padrão da 249 — só admin, search_path fixo, revoke de
-- public/anon. Assinatura e retorno idênticos (o front não muda).
-- ============================================================================

create or replace function ofx_correlacoes_listar(
  p_cliente_id uuid,
  p_conta_codigo bigint
) returns table (
  id           uuid,
  tipo         text,
  valor_total  numeric,
  label        text,
  observacao   text,
  criado_em    timestamptz,
  itens        jsonb
)
language plpgsql
security definer
stable
set search_path = public
as $$
begin
  if not cci_is_admin() then
    raise exception 'Apenas administradores podem listar correlações.' using errcode = '42501';
  end if;

  return query
  select c.id, c.tipo, c.valor_total, c.label, c.observacao, c.criado_em,
    coalesce(jsonb_agg(jsonb_build_object(
      'id',               i.id,
      'lado',             i.lado,
      'fitid',            i.fitid,
      'movimento_codigo', i.movimento_codigo,
      'valor',            i.valor,
      'data',             to_char(i.data, 'YYYY-MM-DD'),
      'tipo',             i.tipo,
      'descricao',        i.descricao,
      'documento',        i.documento
    ) order by i.data) filter (where i.id is not null), '[]'::jsonb) as itens
  from ofx_correlacao c
  left join ofx_correlacao_item i on i.correlacao_id = c.id
  where c.cliente_id = p_cliente_id
    and c.conta_codigo = p_conta_codigo
  group by c.id
  order by c.criado_em desc;
end$$;

revoke execute on function ofx_correlacoes_listar(uuid, bigint) from public, anon;
grant  execute on function ofx_correlacoes_listar(uuid, bigint) to authenticated, service_role;
