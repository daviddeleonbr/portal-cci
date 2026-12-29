-- ============================================================
-- 279 — Webposto: compraCodigo 0 não é compra (DECISIONS D45)
--
-- A API do Webposto devolve compraCodigo = 0 na nota que ainda não tem compra.
-- A Edge nf-manifestacao-sync lia o 0 como compra e marcava a nota "lançada
-- pelo ERP" (ref '0', sem data de entrada), tirando-a de "Para cobrar".
--
-- Correção de dados: devolve ao status anterior SÓ as notas marcadas por esse
-- engano que ainda estão SEM manifestação. As já manifestadas ficam como estão,
-- para decisão da CCI. Publicar a Edge corrigida ANTES desta migration.
-- Pode rodar de novo: não acha mais nada para corrigir.
-- ============================================================

do $$
declare v_qtd int;
begin
  -- mesma liberação das RPCs da nota (trg_nf_manifestacao_guarda); vale só nesta transação
  perform set_config('cci.nf_rpc', '1', true);

  with alvo as (
    select id, coalesce(status_antes_erp, 'pendente') as voltar
      from nf_manifestacao
     where status_portal = 'lancada'
       and lancada_origem = 'erp'
       and lancada_erp_ref = '0'
       and lancada_erp_data is null
       and compra_codigo = 0
       and situacao_manifestacao = 0
       for update
  ), devolvidas as (
    update nf_manifestacao n set
      status_portal = a.voltar,
      lancada_em = null, lancada_por = null, lancamento_ref = null,
      lancada_origem = null, lancada_conferencia = null, status_antes_erp = null,
      lancada_erp = null, lancada_erp_ref = null, lancada_erp_usuario = null, erp_verificada_em = null,
      compra_codigo = null
      from alvo a
     where n.id = a.id
    returning n.id, n.status_portal
  )
  insert into nf_manifestacao_evento (nf_manifestacao_id, tipo, usuario_id, usuario_nome, detalhe)
  select id, 'reaberta', null, 'Sistema',
         jsonb_build_object('voltou_para', status_portal, 'motivo', 'compra 0 no Webposto não é lançamento (migration 279)')
    from devolvidas;
  get diagnostics v_qtd = row_count;
  raise notice 'Notas devolvidas: %', v_qtd;
end $$;
