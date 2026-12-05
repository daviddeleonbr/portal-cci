-- ============================================================================
-- 254 — Gerente cliente não "toma" conta de quem tem mais acesso + troca de
--       senha encerra as sessões abertas
-- ============================================================================
-- 1) cci_pode_gerir_usuario (234): o ramo do GERENTE da rede liberava qualquer
--    outro usuário cliente da mesma rede — inclusive outros gerentes e usuários
--    com acesso a MAIS empresas que ele. Com cci_admin_definir_senha o gerente
--    trocava a senha do alvo e entrava como ele, furando o próprio limite de
--    empresas_permitidas. Agora o gerente só gere quem:
--      a) NÃO tem `gerenciar_usuarios` (gerente não gere gerente);
--      b) se o gerente é restrito a algumas empresas: o alvo também é restrito
--         e todas as empresas do alvo estão entre as do gerente.
--    O ramo ADMIN fica igual.
--
-- 2) cci_admin_definir_senha (234): trocar a senha não revogava os refresh
--    tokens (30 dias) — quem tinha uma sessão aberta continuava entrando.
--    Agora revoga. (O reset por e-mail faz o mesmo na Edge Function auth-reset.)
--
-- Assinaturas e grants iguais aos da 234. Rollback: reaplicar as duas funções
-- da 234.
-- ============================================================================

create or replace function cci_pode_gerir_usuario(p_alvo uuid)
returns boolean language plpgsql stable security definer set search_path = public as $$
declare
  a_tipo   text;
  a_nivel  smallint;
  a_chave  uuid;
  a_rede   uuid;
  a_perms  text[];
  a_emp    uuid[];
  g_emp    uuid[];
  v_nivel  smallint;
begin
  select tipo, nivel_admin, chave_api_id, as_rede_id, permissoes, empresas_permitidas
    into a_tipo, a_nivel, a_chave, a_rede, a_perms, a_emp
    from cci_usuarios_sistema where id = p_alvo;
  if not found then return false; end if;

  if cci_is_admin() then
    v_nivel := cci_nivel_admin();
    if v_nivel is null or v_nivel < 2 then return false; end if;   -- N1/sem-nível não gere
    if a_tipo = 'cliente' then return true; end if;                -- N2/N3 gerem clientes
    if a_nivel = 3 then return false; end if;                      -- ninguém gere N3 (nem self N3)
    if v_nivel = 3 then return true; end if;                       -- N3 gere N1 e N2
    if v_nivel = 2 then return a_nivel = 1; end if;                -- N2 só gere N1
    return false;
  end if;

  -- Gerente da rede: só OUTROS usuários cliente da própria rede, com gerenciar_usuarios.
  if not (
    a_tipo = 'cliente'
    and p_alvo is distinct from cci_jwt_usuario_id()
    and (a_chave = cci_jwt_chave_api_id() or a_rede = cci_jwt_as_rede_id())
    and coalesce((auth.jwt() -> 'cci_permissoes') ? 'gerenciar_usuarios', false)
  ) then
    return false;
  end if;

  -- (a) gerente não gere outro gerente
  if 'gerenciar_usuarios' = any(coalesce(a_perms, '{}')) then return false; end if;

  -- (b) gerente restrito só gere alvo com empresas DENTRO das dele
  g_emp := cci_jwt_empresas();                       -- null = gerente vê todas
  if g_emp is not null then
    if a_emp is null or cardinality(a_emp) = 0 then return false; end if;  -- alvo vê todas
    if not (a_emp <@ g_emp) then return false; end if;
  end if;

  return true;
end
$$;
revoke execute on function cci_pode_gerir_usuario(uuid) from public, anon;
grant  execute on function cci_pode_gerir_usuario(uuid) to authenticated, service_role;

create or replace function cci_admin_definir_senha(p_usuario_id uuid, p_senha text)
returns void language plpgsql security definer set search_path = public, extensions as $$
declare
  v_criador uuid;
  v_hash    text;
begin
  if p_senha is null or length(p_senha) < 6 then
    raise exception 'Senha inválida (mínimo 6 caracteres).';
  end if;
  select criado_por, senha_hash into v_criador, v_hash
    from cci_usuarios_sistema where id = p_usuario_id;
  if not found then raise exception 'Usuário não encontrado.'; end if;

  if not (
    cci_pode_gerir_usuario(p_usuario_id)
    or (v_hash is null and v_criador is not null and v_criador = cci_jwt_usuario_id())
  ) then
    raise exception 'Sem permissão para alterar a senha deste usuário.';
  end if;

  update cci_usuarios_sistema
     set senha_hash = extensions.crypt(p_senha, extensions.gen_salt('bf', 10)),
         updated_at = now()
   where id = p_usuario_id;

  -- Senha nova → encerra as sessões abertas desse usuário.
  update cci_refresh_tokens
     set revoked_at = now()
   where usuario_id = p_usuario_id
     and revoked_at is null;
end
$$;
revoke execute on function cci_admin_definir_senha(uuid, text) from public, anon;
grant  execute on function cci_admin_definir_senha(uuid, text) to authenticated;
