-- 260_caixa_adm_conciliacao_cliente.sql
-- ============================================================
-- Caixa Administrativo no PORTAL DO CLIENTE (Webposto): o usuário com a permissão
-- 'caixa_administrativo' concilia as entradas (sangrias) com as saídas
-- (depósitos/transferências) das contas caixa da própria rede.
--
-- Regras (RLS, além da policy de admin da 252, que fica como está):
--   - só cliente (cci_tipo = 'cliente') com a permissão 'caixa_administrativo';
--   - só a própria rede (chave_api_id do JWT) e só as empresas liberadas para ele
--     (empresas_permitidas — cci_webposto_empresas_liberadas);
--   - vê as conciliações da CCI e do cliente; cria conciliação marcada como do
--     cliente; DESFAZ só as feitas pelo cliente (as da CCI, só a CCI desfaz).
-- Quem fez: coluna nova criado_por_tipo (default = tipo do JWT; as antigas = admin).
-- A RPC cci_caixa_adm_conciliar (SECURITY INVOKER) passa a valer para o cliente
-- pela RLS, sem mudança. Desfazer = delete do cabeçalho (cascade nos itens).
-- Idempotente. Rollback no fim.
-- ============================================================

alter table public.cci_caixa_adm_conciliacao
  add column if not exists criado_por_tipo text default public.cci_jwt_tipo();
update public.cci_caixa_adm_conciliacao set criado_por_tipo = 'admin' where criado_por_tipo is null;

-- Cliente com a permissão, na própria rede e numa empresa liberada para ele.
create or replace function public.cci_caixa_adm_cliente_pode(p_chave_api_id uuid, p_empresa_codigo bigint)
returns boolean language sql stable set search_path = public as $$
  select coalesce(public.cci_jwt_tipo() = 'cliente', false)
     and coalesce((auth.jwt() -> 'cci_permissoes') ? 'caixa_administrativo', false)
     and p_chave_api_id = public.cci_jwt_chave_api_id()
     and public.cci_webposto_empresas_liberadas(p_chave_api_id, array[p_empresa_codigo::int])
$$;
revoke execute on function public.cci_caixa_adm_cliente_pode(uuid, bigint) from public, anon;
grant execute on function public.cci_caixa_adm_cliente_pode(uuid, bigint) to authenticated, service_role;

-- Cabeçalho
drop policy if exists cci_caixa_adm_conciliacao_cliente_sel on public.cci_caixa_adm_conciliacao;
create policy cci_caixa_adm_conciliacao_cliente_sel on public.cci_caixa_adm_conciliacao
  for select using (public.cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo));

drop policy if exists cci_caixa_adm_conciliacao_cliente_ins on public.cci_caixa_adm_conciliacao;
create policy cci_caixa_adm_conciliacao_cliente_ins on public.cci_caixa_adm_conciliacao
  for insert with check (
    public.cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo)
    and criado_por_tipo = 'cliente'
    and criado_por = public.cci_jwt_usuario_id());

drop policy if exists cci_caixa_adm_conciliacao_cliente_del on public.cci_caixa_adm_conciliacao;
create policy cci_caixa_adm_conciliacao_cliente_del on public.cci_caixa_adm_conciliacao
  for delete using (
    public.cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo)
    and criado_por_tipo = 'cliente');

-- Itens (o delete vem pelo cascade do cabeçalho)
drop policy if exists cci_caixa_adm_conciliacao_item_cliente_sel on public.cci_caixa_adm_conciliacao_item;
create policy cci_caixa_adm_conciliacao_item_cliente_sel on public.cci_caixa_adm_conciliacao_item
  for select using (public.cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo));

drop policy if exists cci_caixa_adm_conciliacao_item_cliente_ins on public.cci_caixa_adm_conciliacao_item;
create policy cci_caixa_adm_conciliacao_item_cliente_ins on public.cci_caixa_adm_conciliacao_item
  for insert with check (
    public.cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo)
    and exists (
      select 1 from public.cci_caixa_adm_conciliacao c
       where c.id = conciliacao_id
         and c.chave_api_id = cci_caixa_adm_conciliacao_item.chave_api_id
         and c.empresa_codigo = cci_caixa_adm_conciliacao_item.empresa_codigo
         and c.criado_por_tipo = 'cliente'));

-- Rótulo da permissão nova do cliente (lista da 226; sem ela o aviso diria "outra área do portal").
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

-- ============================================================
-- ROLLBACK:
--   drop policy cci_caixa_adm_conciliacao_item_cliente_ins on public.cci_caixa_adm_conciliacao_item;
--   drop policy cci_caixa_adm_conciliacao_item_cliente_sel on public.cci_caixa_adm_conciliacao_item;
--   drop policy cci_caixa_adm_conciliacao_cliente_del on public.cci_caixa_adm_conciliacao;
--   drop policy cci_caixa_adm_conciliacao_cliente_ins on public.cci_caixa_adm_conciliacao;
--   drop policy cci_caixa_adm_conciliacao_cliente_sel on public.cci_caixa_adm_conciliacao;
--   drop function public.cci_caixa_adm_cliente_pode(uuid, bigint);
--   alter table public.cci_caixa_adm_conciliacao drop column criado_por_tipo;
-- ============================================================
