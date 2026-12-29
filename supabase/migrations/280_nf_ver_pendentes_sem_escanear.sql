-- ============================================================================
-- 280 — Notas pendentes só com a permissão "ver sem escanear" (DECISIONS D46)
--
-- Permissão nova do CLIENTE: 'notas_fiscais_ver_pendentes'. Ninguém a recebe
-- aqui: o padrão é NÃO ter, e só admin N2/N3 da CCI concede.
--
--  1) Sem ela, o usuário com 'notas_fiscais' não vê as notas PENDENTES (as que
--     ninguém começou) nem os itens/anexos/histórico delas. Vê a nota depois de
--     ler a chave de acesso do DANFE (44 dígitos): nf_abrir_por_chave registra a
--     leitura em nf_manifestacao_leitura e a RLS passa a mostrar a nota SÓ para
--     quem leu. As demais situações (preenchendo, enviada, lançada, devolvida)
--     continuam visíveis para todos com 'notas_fiscais'.
--  2) cci_validar_concessao: o gerente do cliente não concede esta permissão,
--     nem se ele próprio a tiver (as outras ele repassa).
--  3) Rótulo da permissão no aviso "seus acessos mudaram".
--
-- Aplicar ANTES de publicar o frontend 1.75.0 (ele chama nf_abrir_por_chave).
-- Idempotente.
-- ============================================================================

-- ─── 1) Quem leu a chave de qual nota ────────────────────────────────────────
create table if not exists nf_manifestacao_leitura (
  nf_manifestacao_id uuid not null references nf_manifestacao(id) on delete cascade,
  usuario_id         uuid not null references cci_usuarios_sistema(id) on delete cascade,
  lida_em            timestamptz not null default now(),
  primary key (nf_manifestacao_id, usuario_id)
);
create index if not exists idx_nf_leitura_usuario on nf_manifestacao_leitura(usuario_id);
comment on table nf_manifestacao_leitura is 'Nota pendente liberada para o usuário que leu a chave do DANFE (migration 280). Escrita só por nf_abrir_por_chave.';

-- Sem policies: ninguém lê nem grava direto, só as funções abaixo.
alter table nf_manifestacao_leitura enable row level security;
revoke all on nf_manifestacao_leitura from public, anon, authenticated;

-- A nota pendente aparece para quem chama? (a empresa é conferida à parte)
create or replace function cci_nf_ve_pendente(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_tem_permissao('notas_fiscais_ver_pendentes')          -- admin passa aqui
      or exists (select 1 from nf_manifestacao_leitura l
                  where l.nf_manifestacao_id = p_id and l.usuario_id = cci_jwt_usuario_id())
$$;
revoke execute on function cci_nf_ve_pendente(uuid) from public, anon;
grant  execute on function cci_nf_ve_pendente(uuid) to authenticated, service_role;

-- ─── 2) RLS da nota e das filhas ─────────────────────────────────────────────
drop policy if exists nf_manif_sel on nf_manifestacao;
drop policy if exists nf_manif_upd on nf_manifestacao;
create policy nf_manif_sel on nf_manifestacao for select
  using (cci_nf_pode_ver_cliente(cliente_id) and (status_portal <> 'pendente' or cci_nf_ve_pendente(id)));
create policy nf_manif_upd on nf_manifestacao for update
  using (cci_nf_pode_ver_cliente(cliente_id) and (status_portal <> 'pendente' or cci_nf_ve_pendente(id)))
  with check (cci_nf_pode_ver_cliente(cliente_id));

-- Produtos, anexos, histórico, itens do XML e SEFAZ seguem a nota.
create or replace function cci_pode_ver_manifestacao(p_id uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from nf_manifestacao m
     where m.id = p_id
       and cci_nf_pode_ver_cliente(m.cliente_id)
       and (m.status_portal <> 'pendente' or cci_nf_ve_pendente(m.id))
  )
$$;

-- ─── 3) Abrir a nota pela chave do DANFE ─────────────────────────────────────
-- Quem tem o papel na mão tem a chave: ler libera a nota para esse usuário.
-- Só nas empresas dele e com 'notas_fiscais'. Não achou = nenhuma linha.
create or replace function nf_abrir_por_chave(p_chave text)
returns table (id uuid, status_portal text, cliente_id uuid)
language plpgsql security definer set search_path = public as $$
#variable_conflict use_column
declare
  v_chave text := regexp_replace(coalesce(p_chave, ''), '[^0-9]', '', 'g');
  n nf_manifestacao;
begin
  if length(v_chave) <> 44 then return; end if;
  select m.* into n from nf_manifestacao m
   where m.chave_documento = v_chave and cci_nf_pode_ver_cliente(m.cliente_id)
   order by m.created_at limit 1;
  if n.id is null then return; end if;

  if n.status_portal = 'pendente' and not cci_nf_ve_pendente(n.id) then
    insert into nf_manifestacao_leitura (nf_manifestacao_id, usuario_id)
    values (n.id, cci_jwt_usuario_id())
    on conflict do nothing;
  end if;
  return query select n.id, n.status_portal::text, n.cliente_id;
end $$;
revoke execute on function nf_abrir_por_chave(text) from public, anon;
grant  execute on function nf_abrir_por_chave(text) to authenticated;

-- ─── 4) Só a CCI concede (234 + regra das permissões reservadas) ─────────────
create or replace function cci_validar_concessao(
  p_novas text[], p_antigas text[], p_alvo_tipo text,
  p_emp_nova uuid[], p_emp_antiga uuid[], p_emp_mudou boolean)
returns void language plpgsql stable set search_path = public as $$
declare
  v_admin boolean := cci_is_admin();
  v_nivel smallint := cci_nivel_admin();
  v_minhas jsonb := coalesce(auth.jwt() -> 'cci_permissoes', '[]'::jsonb);
  v_minhas_emp uuid[] := cci_jwt_empresas();
  -- Espelha `soCci` em PERMISSOES_CLIENTE (usuariosSistemaService.js).
  v_so_cci text[] := array['notas_fiscais_ver_pendentes'];
  v_falta text[];
begin
  -- Reservadas à CCI: o gerente do cliente não acrescenta nem se tiver.
  if not v_admin and exists (
    select 1 from unnest(coalesce(p_novas, '{}')) k
     where k = any(v_so_cci) and not (k = any(coalesce(p_antigas, '{}')))
  ) then
    raise exception 'Só a CCI pode liberar a permissão de ver as notas pendentes sem escanear.';
  end if;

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

-- ─── 5) Rótulo no aviso de acessos (lista da 260 + a nova) ───────────────────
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
    ('notas_fiscais_ver_pendentes', 'Notas Fiscais · ver as pendentes sem escanear'),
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

-- ============================================================================
-- ROLLBACK: recriar nf_manif_sel/nf_manif_upd e cci_pode_ver_manifestacao da
--   261 (só cci_nf_pode_ver_cliente), cci_validar_concessao da 234 e
--   cci_permissao_rotulo da 260; drop function nf_abrir_por_chave(text);
--   drop function cci_nf_ve_pendente(uuid); drop table nf_manifestacao_leitura;
-- ============================================================================
