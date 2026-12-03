-- 248 — Segurança: fecha funções SECURITY DEFINER que estavam executáveis
-- por anon/authenticated e tira o vazamento entre redes da view de vendas.
--
-- Por quê: as migrations 107/108/110/128/219 fizeram `revoke ... from public`,
-- mas o Supabase dá EXECUTE pra anon/authenticated por default privileges em
-- toda função nova — o revoke de public não tira isso. Checado no banco em
-- 03/12/2026 (has_function_privilege): todas abaixo estavam com anon = true.
--
-- Quem chama cada uma (conferido no código e no pg_proc antes de fechar):
--   - cci_definir_senha / cci_verificar_senha → só Edge Functions auth-*
--     (cliente com SERVICE_ROLE_KEY).
--   - as_rede_crypto_key/encrypt/decrypt → só outras funções SECURITY DEFINER
--     (rodam como dono, não precisam do grant).
--   - cci_webposto_dispara_worker → só webposto-sync-vendas-batch (service_role).
--   - cci_notificar / cci_usuarios_da_empresa / cci_admins_com_permissao → só
--     triggers e funções SECURITY DEFINER (bpo_cp_*, nf_notificar_status,
--     oc_notificar, cci_pendencia_*, cci_tarefas_avisos_enviar).
--   - as_rede_set_credenciais / as_rede_create_full → tela de redes do admin
--     (autosystemService) → continuam pra authenticated, mas com checagem de admin.
--   - as_rede_get_credenciais → Edge Functions autosystem-* (service_role) e a
--     edição de rede em Clientes.jsx (admin) → passa a devolver vazio pros demais.
--   - verificar_status_cron_nf → tela Notas Fiscais (admin).
--   - v_cci_webposto_vendas_validas → lida pelas RPCs SECURITY INVOKER
--     cci_webposto_combustiveis_overview / _kpis_periodo / _pares_carrinho.
--     A view roda como dona e pulava a RLS de cci_webposto_venda*: qualquer
--     um (até anon) lia vendas de todas as redes.

-- ---------------------------------------------------------------------------
-- 1) Só service_role: senha, cripto do as_rede, disparo de worker, notificação
-- ---------------------------------------------------------------------------
revoke execute on function cci_definir_senha(uuid, text)               from public, anon, authenticated;
revoke execute on function cci_verificar_senha(text, text)             from public, anon, authenticated;
revoke execute on function as_rede_crypto_key()                        from public, anon, authenticated;
revoke execute on function as_rede_encrypt(text)                       from public, anon, authenticated;
revoke execute on function as_rede_decrypt(text)                       from public, anon, authenticated;
revoke execute on function cci_webposto_dispara_worker(text, text, uuid, int, date, date, text, uuid)
                                                                       from public, anon, authenticated;
revoke execute on function cci_notificar(uuid[], text, text, text, text) from public, anon, authenticated;
revoke execute on function cci_usuarios_da_empresa(uuid, text)         from public, anon, authenticated;
revoke execute on function cci_admins_com_permissao(text)              from public, anon, authenticated;

grant execute on function cci_definir_senha(uuid, text)                to service_role;
grant execute on function cci_verificar_senha(text, text)              to service_role;
grant execute on function as_rede_crypto_key()                         to service_role;
grant execute on function as_rede_encrypt(text)                        to service_role;
grant execute on function as_rede_decrypt(text)                        to service_role;
grant execute on function cci_webposto_dispara_worker(text, text, uuid, int, date, date, text, uuid)
                                                                       to service_role;
grant execute on function cci_notificar(uuid[], text, text, text, text) to service_role;
grant execute on function cci_usuarios_da_empresa(uuid, text)          to service_role;
grant execute on function cci_admins_com_permissao(text)               to service_role;

-- ---------------------------------------------------------------------------
-- 2) as_rede_set_credenciais / as_rede_create_full — só admin ou service_role
--    (antes: qualquer um trocava IP/URL do ERP de qualquer rede)
-- ---------------------------------------------------------------------------
create or replace function as_rede_set_credenciais(
  p_id uuid,
  p_ip text default null, p_porta integer default null, p_banco text default null,
  p_usuario text default null, p_senha text default null, p_tipo text default null,
  p_https_url text default null, p_https_token text default null
) returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not (cci_is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Apenas administradores podem alterar a conexão da rede.'
      using errcode = '42501';
  end if;

  update as_rede set
    conexao_ip_enc          = case when p_ip          is null then conexao_ip_enc          else as_rede_encrypt(p_ip) end,
    conexao_porta_enc       = case when p_porta       is null then conexao_porta_enc       else as_rede_encrypt(p_porta::text) end,
    conexao_banco_enc       = case when p_banco       is null then conexao_banco_enc       else as_rede_encrypt(p_banco) end,
    conexao_usuario_enc     = case when p_usuario     is null then conexao_usuario_enc     else as_rede_encrypt(p_usuario) end,
    conexao_senha_enc       = case when p_senha       is null then conexao_senha_enc       else as_rede_encrypt(p_senha) end,
    conexao_https_url_enc   = case when p_https_url   is null then conexao_https_url_enc   else as_rede_encrypt(p_https_url) end,
    conexao_https_token_enc = case when p_https_token is null then conexao_https_token_enc else as_rede_encrypt(p_https_token) end,
    tipo_conexao            = coalesce(p_tipo, tipo_conexao),
    updated_at              = now()
  where id = p_id;
end$$;

create or replace function as_rede_create_full(
  p_nome text, p_slug text, p_ativo boolean default true,
  p_ip text default null, p_porta integer default null, p_banco text default null,
  p_usuario text default null, p_senha text default null, p_tipo text default 'tcp',
  p_https_url text default null, p_https_token text default null
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare v_id uuid;
begin
  if not (cci_is_admin() or coalesce(auth.role(), '') = 'service_role') then
    raise exception 'Apenas administradores podem cadastrar redes.'
      using errcode = '42501';
  end if;

  insert into as_rede (nome, slug, ativo, tipo_conexao)
    values (p_nome, p_slug, coalesce(p_ativo, true), coalesce(p_tipo, 'tcp'))
    returning id into v_id;
  perform as_rede_set_credenciais(
    v_id, p_ip, p_porta, p_banco, p_usuario, p_senha,
    p_tipo, p_https_url, p_https_token
  );
  return v_id;
end$$;

revoke execute on function as_rede_set_credenciais(uuid, text, integer, text, text, text, text, text, text)
  from public, anon;
revoke execute on function as_rede_create_full(text, text, boolean, text, integer, text, text, text, text, text, text)
  from public, anon;
grant execute on function as_rede_set_credenciais(uuid, text, integer, text, text, text, text, text, text)
  to authenticated, service_role;
grant execute on function as_rede_create_full(text, text, boolean, text, integer, text, text, text, text, text, text)
  to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) as_rede_get_credenciais — só admin ou service_role (demais: sem linhas)
--    Mesmo corpo da 098; só o filtro do chamador no WHERE é novo.
-- ---------------------------------------------------------------------------
create or replace function as_rede_get_credenciais(p_id uuid)
returns table(
  id uuid, nome text, slug text, tipo_conexao text,
  conexao_ip text, conexao_porta integer, conexao_banco text, conexao_usuario text,
  conexao_senha text, conexao_https_url text, conexao_https_token text
)
language sql
stable
security definer
set search_path = public
as $$
  select
    r.id,
    r.nome,
    r.slug,
    coalesce(r.tipo_conexao, 'tcp') as tipo_conexao,
    as_rede_decrypt(r.conexao_ip_enc) as conexao_ip,
    nullif(as_rede_decrypt(r.conexao_porta_enc), '')::integer as conexao_porta,
    as_rede_decrypt(r.conexao_banco_enc) as conexao_banco,
    as_rede_decrypt(r.conexao_usuario_enc) as conexao_usuario,
    -- Senha + token: só pra service_role (edges). Admin no navegador: null.
    case when auth.role() = 'service_role'
      then as_rede_decrypt(r.conexao_senha_enc)
      else null
    end as conexao_senha,
    -- URL: completa pra service_role; mascarada pro admin.
    case when auth.role() = 'service_role'
      then as_rede_decrypt(r.conexao_https_url_enc)
      else as_rede_mascarar_url(as_rede_decrypt(r.conexao_https_url_enc))
    end as conexao_https_url,
    case when auth.role() = 'service_role'
      then as_rede_decrypt(r.conexao_https_token_enc)
      else null
    end as conexao_https_token
  from as_rede r
  where r.id = p_id
    and (coalesce(auth.role(), '') = 'service_role' or cci_is_admin())
$$;

revoke execute on function as_rede_get_credenciais(uuid) from public, anon;
grant  execute on function as_rede_get_credenciais(uuid) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 4) verificar_status_cron_nf — tela admin; tira de anon
-- ---------------------------------------------------------------------------
revoke execute on function verificar_status_cron_nf() from public, anon;
grant  execute on function verificar_status_cron_nf() to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 5) v_cci_webposto_vendas_validas — filtra pela rede do chamador
--    Mesma regra da RLS de cci_webposto_venda* (admin vê tudo; cliente só a
--    sua chave_api), mais service_role. Os `(select ...)` viram initplan:
--    avaliados uma vez por consulta, não por linha (as RPCs varrem muita linha).
--    Colunas iguais às da 074/133 → CREATE OR REPLACE mantém grants e as RPCs.
-- ---------------------------------------------------------------------------
create or replace view v_cci_webposto_vendas_validas as
 select i.chave_api_id,
    i.empresa_codigo,
    i.venda_codigo,
    i.item_sequencia,
    i.produto_codigo,
    i.data,
    i.quantidade,
    i.total_venda,
    i.total_custo,
    i.total_acrescimo,
    i.total_desconto,
    i.icms_valor,
    i.valor_pis,
    i.valor_cofins,
    i.valor_cbs,
    i.valor_ibs,
    v.raw ->> 'funcionarioCodigo'::text as funcionario_codigo
   from cci_webposto_venda_item i
     join cci_webposto_venda v
       on v.chave_api_id = i.chave_api_id
      and v.empresa_codigo = i.empresa_codigo
      and v.venda_codigo = i.venda_codigo
  where v.cancelada = 'N'::bpchar
    and (
      (select cci_is_admin())
      or (select coalesce(auth.role(), '') = 'service_role')
      or i.chave_api_id = (select cci_jwt_chave_api_id())
    );

revoke select on v_cci_webposto_vendas_validas from anon;
