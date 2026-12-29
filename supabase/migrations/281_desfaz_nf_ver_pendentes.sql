-- ============================================================================
-- 281 — Desfaz a 280 (permissão "ver as notas pendentes sem escanear")
--
-- Pedido do David em 29/12/2026: todo usuário do cliente com 'notas_fiscais'
-- volta a ver as notas pendentes das empresas dele. As definições abaixo são as
-- que valiam antes da 280 (261, 234 e 260). A 280 fica no repositório porque já
-- foi aplicada em produção.
--
-- Aplicar DEPOIS de publicar o frontend 1.75.1 (o 1.75.0 chama nf_abrir_por_chave).
-- Idempotente.
-- ============================================================================

-- ─── 0) Tira a chave de quem a recebeu ───────────────────────────────────────
-- Antes de trocar os rótulos: o aviso "seus acessos mudaram" usa o nome dela.
update cci_usuarios_sistema
   set permissoes = array_remove(permissoes, 'notas_fiscais_ver_pendentes')
 where 'notas_fiscais_ver_pendentes' = any(permissoes);
update cci_perfis_permissao
   set permissoes = array_remove(permissoes, 'notas_fiscais_ver_pendentes')
 where 'notas_fiscais_ver_pendentes' = any(permissoes);

-- ─── 1) RLS da nota e das filhas (261) ───────────────────────────────────────
drop policy if exists nf_manif_sel on nf_manifestacao;
drop policy if exists nf_manif_upd on nf_manifestacao;
create policy nf_manif_sel on nf_manifestacao for select using (cci_nf_pode_ver_cliente(cliente_id));
create policy nf_manif_upd on nf_manifestacao for update
  using (cci_nf_pode_ver_cliente(cliente_id)) with check (cci_nf_pode_ver_cliente(cliente_id));

create or replace function cci_pode_ver_manifestacao(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from nf_manifestacao m where m.id = p_id and cci_nf_pode_ver_cliente(m.cliente_id)
  )
$$;

-- ─── 2) Concessão de permissões (234) ────────────────────────────────────────
create or replace function cci_validar_concessao(
  p_novas text[], p_antigas text[], p_alvo_tipo text,
  p_emp_nova uuid[], p_emp_antiga uuid[], p_emp_mudou boolean)
returns void language plpgsql stable set search_path = public as $$
declare
  v_admin boolean := cci_is_admin();
  v_nivel smallint := cci_nivel_admin();
  v_minhas jsonb := coalesce(auth.jwt() -> 'cci_permissoes', '[]'::jsonb);
  v_minhas_emp uuid[] := cci_jwt_empresas();
  v_falta text[];
begin
  -- Permissões acrescentadas que quem chama não tem.
  -- N3 tem tudo; admin gerindo cliente concede do catálogo de cliente.
  if not (v_admin and (v_nivel = 3 or p_alvo_tipo = 'cliente')) then
    select array_agg(k) into v_falta
      from unnest(coalesce(p_novas, '{}')) k
     where not (k = any(coalesce(p_antigas, '{}')))
       and not (v_minhas ? k);
    if v_falta is not null then
      raise exception 'Você não pode conceder permissões que não tem: %', array_to_string(v_falta, ', ');
    end if;
  end if;

  -- Empresas: só para cliente restrito (admin vê todas).
  if not v_admin and v_minhas_emp is not null and p_emp_mudou
     and p_emp_nova is distinct from p_emp_antiga then
    if p_emp_nova is null then
      raise exception 'Você só pode liberar as empresas a que tem acesso.';
    end if;
    if exists (select 1 from unnest(p_emp_nova) e
                where not (e = any(v_minhas_emp))
                  and not (e = any(coalesce(p_emp_antiga, '{}')))) then
      raise exception 'Você só pode liberar as empresas a que tem acesso.';
    end if;
  end if;
end
$$;
revoke execute on function cci_validar_concessao(text[], text[], text, uuid[], uuid[], boolean) from public;

-- ─── 3) Rótulos do aviso de acessos (260) ────────────────────────────────────
CREATE OR REPLACE FUNCTION public.cci_permissao_rotulo(p_tipo text, p_chave text)
 RETURNS text
 LANGUAGE sql
 STABLE
AS $function$
  select coalesce(
    case when p_tipo = 'admin'
      then (select r from (values
    ('dashboard', 'Dashboard'),
    ('clientes', 'Clientes'),
    ('colaboradores', 'Colaboradores'),
    ('usuarios', 'Usuários do Sistema'),
    ('fornecedores', 'Fornecedores'),
    ('plano_contas', 'Plano de Contas'),
    ('motivos', 'Motivos de Movimentação'),
    ('contas_pagar', 'Contas a Pagar'),
    ('contas_receber', 'Contas a Receber'),
    ('banco_inter', 'Banco Inter'),
    ('tarefas', 'Tarefas'),
    ('fiscal', 'Notas Fiscais e Agendamento'),
    ('notas_fiscais', 'Manifestação de Notas'),
    ('bpo_contas_pagar', 'Contas a pagar'),
    ('bpo_contas_receber', 'Contas a receber'),
    ('outras_contas', 'Outras contas a pagar'),
    ('acessos', 'Acessos'),
    ('parametros', 'Parâmetros'),
    ('relatorios_cliente', 'Relatórios por Cliente'),
    ('relatorios_bi', 'Relatórios de BI'),
    ('analise_ia', 'Análise com IA'),
    ('conciliacao_caixas', 'Conciliação de Caixas'),
    ('lmc', 'LMC · Livro de Movimentação de Combustíveis'),
    ('caixa_administrativo', 'Caixa Administrativo'),
    ('uso_portal', 'Uso do Portal'),
    ('webposto_sync', 'Webposto · Sincronia de vendas')
      ) as a(k, r) where k = p_chave)
      else (select r from (values
    ('dashboard', 'Visão Geral'),
    ('tarefas', 'Minhas tarefas'),
    ('dre', 'DRE'),
    ('fluxo_caixa', 'Fluxo de Caixa'),
    ('relatorios_bi', 'Relatórios de BI'),
    ('comercial_vendas', 'Comercial · Vendas'),
    ('comercial_operacao', 'Comercial · Operação'),
    ('comercial_produtividade', 'Comercial · Produtividade'),
    ('produtividade_rank', 'Rank'),
    ('produtividade_pista', 'Pista'),
    ('produtividade_conveniencia', 'Conveniência'),
    ('comercial_estoques', 'Comercial · Análise de Estoques'),
    ('estoques_automotivos', 'Automotivos'),
    ('estoques_conveniencia', 'Conveniência'),
    ('estoques_combustivel', 'Combustíveis'),
    ('compras', 'Compras · Criar pedidos'),
    ('compras_liberar', 'Compras · Liberar pedidos'),
    ('sangrias', 'Sangrias'),
    ('sangrias_consultar', 'Consultar sangrias'),
    ('fechamento_caixa', 'Fechamento de caixa'),
    ('caixa_administrativo', 'Caixa Administrativo'),
    ('sangrias_tarefa_deposito', 'Sangrias · Criar tarefa de depósito em banco'),
    ('bpo', 'Serviços BPO'),
    ('documentos', 'Documentos'),
    ('financeiro', 'Financeiro'),
    ('notas_fiscais', 'Notas Fiscais'),
    ('bpo_contas_pagar', 'Contas a pagar'),
    ('bpo_contas_pagar_autorizar', 'Contas a pagar · marcar como autorizada no banco'),
    ('bpo_contas_receber', 'Contas a receber'),
    ('outras_contas', 'Outras contas a pagar'),
    ('acessos', 'Acessos'),
    ('lmc', 'LMC · Livro de Movimentação de Combustíveis'),
    ('lmc_editar', 'LMC gerencial · lançar o escritural real e o motivo'),
    ('pendencias', 'Pendências'),
    ('trocar_empresa', 'Alternar entre empresas da rede'),
    ('gerenciar_usuarios', 'Gerenciar usuários da rede'),
    ('configuracoes', 'Configurações de rede')
      ) as c(k, r) where k = p_chave)
    end,
    'outra área do portal');  -- nunca a chave crua
$function$;

-- ─── 4) Remove o que a 280 criou ─────────────────────────────────────────────
drop function if exists nf_abrir_por_chave(text);
drop function if exists cci_nf_ve_pendente(uuid);
drop table if exists nf_manifestacao_leitura;

-- ============================================================================
-- ROLLBACK: reaplicar o conteúdo da 280.
-- ============================================================================
