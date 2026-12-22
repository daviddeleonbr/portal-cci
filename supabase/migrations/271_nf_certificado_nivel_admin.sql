-- ============================================================================
-- 271 · Certificados A1: quem pode incluir/remover, conferido NO BANCO
--
-- Antes (264) a regra "só admin N3" ficava só na Edge nf-sefaz (claim do JWT).
-- Agora as primitivas recebem o id do usuário da sessão e conferem o nível
-- direto em cci_usuarios_sistema (a fonte da verdade, não o claim):
--   nf_certificado_salvar  → admin ativo de nível 2 ou 3
--   nf_certificado_excluir → admin ativo de nível 3
-- Mesma regra de nível do front (nivelAdmin): nivel_admin ou, se nulo,
-- is_master → 3, senão 1.
-- A tabela nf_certificado continua sem escrita pelo PostgREST (RLS só com
-- select); aqui também tiramos os grants de escrita do authenticated.
-- ============================================================================

-- Nível do admin ativo (null se não for admin ativo)
create or replace function cci_nivel_admin_usuario(p_usuario_id uuid)
returns int language sql stable security definer set search_path = public as $$
  select coalesce(u.nivel_admin::int, case when u.is_master then 3 else 1 end)
    from cci_usuarios_sistema u
   where u.id = p_usuario_id and u.tipo = 'admin' and coalesce(u.status, 'ativo') = 'ativo'
$$;
revoke execute on function cci_nivel_admin_usuario(uuid) from public, anon, authenticated;
grant  execute on function cci_nivel_admin_usuario(uuid) to service_role;

-- Assinaturas antigas (sem usuário) deixam de existir
drop function if exists nf_certificado_salvar(text, text, text, timestamptz, text, text, text, text);
drop function if exists nf_certificado_excluir(text);

create or replace function nf_certificado_salvar(
  p_usuario_id uuid,
  p_raiz text, p_cnpj text, p_titular text, p_validade timestamptz, p_uf text,
  p_pfx_b64 text, p_senha text, p_usuario_nome text default null)
returns void language plpgsql security definer set search_path = public, vault as $$
declare
  v_nome text; v_valor text; v_id uuid;
begin
  if coalesce(cci_nivel_admin_usuario(p_usuario_id), 0) not in (2, 3) then
    raise exception 'Só administrador N2 ou N3 cadastra certificados digitais.' using errcode = '42501';
  end if;
  if p_raiz !~ '^\d{8}$' or p_cnpj !~ '^\d{14}$' or left(p_cnpj, 8) <> p_raiz then
    raise exception 'Raiz/CNPJ do certificado inválidos';
  end if;
  if coalesce(p_pfx_b64, '') = '' then raise exception 'Arquivo do certificado vazio'; end if;
  foreach v_nome in array array['nf_cert_pfx_' || p_raiz, 'nf_cert_senha_' || p_raiz] loop
    v_valor := case when v_nome like 'nf_cert_pfx_%' then p_pfx_b64 else coalesce(p_senha, '') end;
    select id into v_id from vault.secrets where name = v_nome;
    if v_id is null then
      perform vault.create_secret(v_valor, v_nome, 'Certificado A1 (Manifestação de Notas) — raiz ' || p_raiz);
    else
      perform vault.update_secret(v_id, v_valor);
    end if;
  end loop;
  insert into nf_certificado (raiz, cnpj, titular, validade, uf, atualizado_em, atualizado_por_nome)
  values (p_raiz, p_cnpj, p_titular, p_validade, upper(coalesce(nullif(trim(p_uf), ''), 'SP')), now(), p_usuario_nome)
  on conflict (raiz) do update set cnpj = excluded.cnpj, titular = excluded.titular, validade = excluded.validade,
    uf = excluded.uf, atualizado_em = now(), atualizado_por_nome = excluded.atualizado_por_nome;
end $$;

create or replace function nf_certificado_excluir(p_usuario_id uuid, p_raiz text)
returns void language plpgsql security definer set search_path = public, vault as $$
begin
  if coalesce(cci_nivel_admin_usuario(p_usuario_id), 0) <> 3 then
    raise exception 'Só administrador N3 remove certificados digitais.' using errcode = '42501';
  end if;
  delete from vault.secrets where name in ('nf_cert_pfx_' || p_raiz, 'nf_cert_senha_' || p_raiz);
  delete from nf_certificado where raiz = p_raiz;
end $$;

-- Primitivas de segredo: NUNCA expor a anon/authenticated (só a Edge Function).
revoke execute on function nf_certificado_salvar(uuid, text, text, text, timestamptz, text, text, text, text) from public, anon, authenticated;
revoke execute on function nf_certificado_excluir(uuid, text) from public, anon, authenticated;
grant  execute on function nf_certificado_salvar(uuid, text, text, text, timestamptz, text, text, text, text) to service_role;
grant  execute on function nf_certificado_excluir(uuid, text) to service_role;

-- Escrita direta na tabela: nunca pelo navegador
revoke insert, update, delete, truncate on nf_certificado from anon, authenticated;
