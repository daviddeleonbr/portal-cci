-- ============================================================================
-- 273_bpo_cobranca_admin_n3
--
-- Correção da 272: a regra de acesso da cobrança do BPO exigia a permissão
-- 'contratos' gravada no usuário. O admin N3 tem TODAS as permissões de admin
-- pela regra do portal (src/lib/auth.js › expandirSessaoAdmin), mas elas não
-- ficam gravadas em cci_usuarios_sistema.permissoes nem vão no token — a tela
-- abria e o banco recusava a gravação ("new row violates row-level security").
--
-- cci_cobranca_pode passa a aceitar: admin N3 (claim cci_nivel_admin = 3, que vem
-- do banco no login) OU admin com a permissão 'contratos'. O escopo de redes do
-- admin continua valendo.
--
-- Idempotente. Depende da 272.
-- ============================================================================

create or replace function cci_cobranca_pode(p_cliente uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_is_admin()
     and (coalesce(cci_nivel_admin(), 1) = 3
          or coalesce((auth.jwt() -> 'cci_permissoes') ? 'contratos', false))
     and exists (select 1 from clientes c
                  where c.id = p_cliente
                    and cci_acesso_ve_empresa(cci_admin_acesso(), c.id, c.chave_api_id, c.as_rede_id))
$$;
revoke execute on function cci_cobranca_pode(uuid) from public, anon;
grant  execute on function cci_cobranca_pode(uuid) to authenticated, service_role;
