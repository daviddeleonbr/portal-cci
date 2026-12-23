-- ============================================================================
-- 274_bpo_cobranca_usuario_cci
--
-- Cobrança do BPO: só entram as notas lançadas POR USUÁRIO DA CCI (DECISIONS D39).
--
-- O portal sabia que a nota tinha entrada no sistema de gestão, mas não quem a
-- lançou — o demonstrativo cobrava também as lançadas pela equipe do cliente.
-- Agora:
--  1) bpo_cobranca_usuario_cci: por rede, os usuários do sistema de gestão que
--     são da CCI (o nome como aparece no Webposto / Autosystem).
--  2) bpo_cobranca_notas passa a devolver `lancado_por` e `da_cci`:
--       - quem lançou no ERP = nf_manifestacao.lancada_erp_usuario (gravado pela
--         Edge nf-usuario-lancamento: auditoria da Quality / lancto do Autosystem);
--         é da CCI se o nome está na lista da rede;
--       - nota marcada como lançada à mão no portal, sem usuário do ERP: é da CCI
--         se quem marcou é admin da CCI;
--       - sem quem lançou identificado: não é cobrada.
--  3) bpo_cobranca_usuarios_erp(rede): usuários vistos nas notas da rede (para
--     marcar quais são da CCI) + os já cadastrados.
--
-- Idempotente. Depende da 272/273 (cobrança) e da 238 (escopo do admin).
-- ============================================================================

-- Nome de usuário para comparar: sem acento, minúsculo, espaços simples.
create or replace function cci_norm_usuario(p text)
returns text language sql immutable as $$
  select nullif(trim(regexp_replace(lower(translate(coalesce(p, ''),
           'ÁÀÂÃÄÉÈÊËÍÌÎÏÓÒÔÕÖÚÙÛÜÇÑáàâãäéèêëíìîïóòôõöúùûüçñ',
           'AAAAAEEEEIIIIOOOOOUUUUCNaaaaaeeeeiiiiooooouuuucn')), '\s+', ' ', 'g')), '')
$$;

-- Admin N3 ou com 'contratos', que enxergue a rede (mesma regra de cci_cobranca_pode, por rede).
create or replace function cci_cobranca_pode_rede(p_chave uuid, p_as uuid)
returns boolean language sql stable security definer set search_path = public as $$
  select cci_is_admin()
     and (coalesce(cci_nivel_admin(), 1) = 3
          or coalesce((auth.jwt() -> 'cci_permissoes') ? 'contratos', false))
     and (p_chave is null) <> (p_as is null)
     and cci_admin_ve_rede(p_chave, p_as)
$$;
revoke execute on function cci_cobranca_pode_rede(uuid, uuid) from public, anon;
grant  execute on function cci_cobranca_pode_rede(uuid, uuid) to authenticated, service_role;

-- ─── 1) Usuários da CCI no sistema de gestão, por rede ──────────────────────
create table if not exists bpo_cobranca_usuario_cci (
  id uuid primary key default gen_random_uuid(),
  chave_api_id uuid references chaves_api(id) on delete cascade,
  as_rede_id   uuid references as_rede(id)    on delete cascade,
  usuario text not null check (length(trim(usuario)) between 1 and 120),
  usuario_norm text not null,                 -- cci_norm_usuario(usuario), pelo trigger
  criado_em timestamptz not null default now(),
  criado_por_nome text,
  constraint bpo_cobranca_usuario_cci_rede check ((chave_api_id is null) <> (as_rede_id is null))
);
create unique index if not exists bpo_cobranca_usuario_cci_uk
  on bpo_cobranca_usuario_cci (coalesce(chave_api_id, as_rede_id), usuario_norm);
comment on table bpo_cobranca_usuario_cci is 'Usuários do sistema de gestão (Webposto/Autosystem) que são da CCI, por rede. A cobrança do BPO só conta notas lançadas por eles.';

create or replace function bpo_cobranca_usuario_cci_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  new.usuario := trim(regexp_replace(coalesce(new.usuario, ''), '\s+', ' ', 'g'));
  new.usuario_norm := cci_norm_usuario(new.usuario);
  if new.usuario_norm is null then raise exception 'Informe o nome do usuário'; end if;
  new.criado_em := now();
  new.criado_por_nome := cci_usuario_atual_nome();
  return new;
end $$;
drop trigger if exists trg_bpo_cobranca_usuario_cci_carimbo on bpo_cobranca_usuario_cci;
create trigger trg_bpo_cobranca_usuario_cci_carimbo before insert on bpo_cobranca_usuario_cci
  for each row execute function bpo_cobranca_usuario_cci_carimbo();

alter table bpo_cobranca_usuario_cci enable row level security;
revoke all on bpo_cobranca_usuario_cci from public, anon, authenticated;   -- o Supabase dá ALL por padrão
grant select, insert, delete on bpo_cobranca_usuario_cci to authenticated; -- sem UPDATE: troca = remove e inclui

drop policy if exists bpo_cobranca_usuario_cci_sel on bpo_cobranca_usuario_cci;
create policy bpo_cobranca_usuario_cci_sel on bpo_cobranca_usuario_cci for select using (cci_cobranca_pode_rede(chave_api_id, as_rede_id));
drop policy if exists bpo_cobranca_usuario_cci_ins on bpo_cobranca_usuario_cci;
create policy bpo_cobranca_usuario_cci_ins on bpo_cobranca_usuario_cci for insert with check (cci_cobranca_pode_rede(chave_api_id, as_rede_id));
drop policy if exists bpo_cobranca_usuario_cci_del on bpo_cobranca_usuario_cci;
create policy bpo_cobranca_usuario_cci_del on bpo_cobranca_usuario_cci for delete using (cci_cobranca_pode_rede(chave_api_id, as_rede_id));

-- ─── 2) Notas lançadas no período, com quem lançou ──────────────────────────
-- Muda o tipo de retorno (2 colunas novas): precisa recriar. Passa a security
-- definer porque lê o nome de quem marcou a nota no portal (cci_usuarios_sistema);
-- a porta é cci_cobranca_pode — sem ela não devolve linha nenhuma.
drop function if exists bpo_cobranca_notas(uuid, date, date);
create function bpo_cobranca_notas(p_cliente uuid, p_de date, p_ate date)
returns table (id uuid, chave_documento text, razao_social_fornecedor text, cnpj_fornecedor text,
               valor numeric, data_emissao date, data_lancamento date, lancada_origem text,
               excluida boolean, motivo_exclusao text, lancado_por text, da_cci boolean)
language sql stable security definer set search_path = public as $$
  select m.id, m.chave_documento, m.razao_social_fornecedor, m.cnpj_fornecedor, m.valor, m.data_emissao,
         coalesce(m.lancada_erp_data, (m.lancada_em at time zone 'America/Sao_Paulo')::date),
         m.lancada_origem, x.nf_manifestacao_id is not null, x.motivo,
         coalesce(nullif(trim(m.lancada_erp_usuario), ''), case when m.lancada_origem = 'manual' then u.nome end),
         case
           when nullif(trim(m.lancada_erp_usuario), '') is not null then exists (
             select 1 from bpo_cobranca_usuario_cci k
              where k.usuario_norm = cci_norm_usuario(m.lancada_erp_usuario)
                and (k.chave_api_id = c.chave_api_id or k.as_rede_id = c.as_rede_id))
           when m.lancada_origem = 'manual' then coalesce(u.tipo = 'admin', false)
           else false
         end
    from nf_manifestacao m
    join clientes c on c.id = m.cliente_id
    left join bpo_cobranca_nota_excluida x on x.nf_manifestacao_id = m.id
    left join cci_usuarios_sistema u on u.id = m.lancada_por
   where m.cliente_id = p_cliente
     and cci_cobranca_pode(p_cliente)
     and m.status_portal = 'lancada'
     and coalesce(m.lancada_erp_data, (m.lancada_em at time zone 'America/Sao_Paulo')::date) between p_de and p_ate
   order by 7, m.id
$$;
revoke execute on function bpo_cobranca_notas(uuid, date, date) from public, anon;
grant  execute on function bpo_cobranca_notas(uuid, date, date) to authenticated;

-- ─── 3) Usuários do ERP vistos nas notas da rede + os cadastrados ───────────
create or replace function bpo_cobranca_usuarios_erp(p_chave uuid, p_as uuid)
returns table (usuario text, notas bigint, ultima date, cadastro_id uuid)
language sql stable security definer set search_path = public as $$
  with vistos as (
    select cci_norm_usuario(m.lancada_erp_usuario) as norm, max(trim(m.lancada_erp_usuario)) as usuario,
           count(*) as notas, max(coalesce(m.lancada_erp_data, (m.lancada_em at time zone 'America/Sao_Paulo')::date)) as ultima
      from nf_manifestacao m
      join clientes c on c.id = m.cliente_id
     where ((p_chave is not null and c.chave_api_id = p_chave) or (p_as is not null and c.as_rede_id = p_as))
       and m.status_portal = 'lancada'
       and cci_norm_usuario(m.lancada_erp_usuario) is not null
     group by 1
  ), cad as (
    select k.id, k.usuario, k.usuario_norm as norm
      from bpo_cobranca_usuario_cci k
     where (p_chave is not null and k.chave_api_id = p_chave) or (p_as is not null and k.as_rede_id = p_as)
  )
  select coalesce(cad.usuario, vistos.usuario), coalesce(vistos.notas, 0), vistos.ultima, cad.id
    from vistos full join cad on cad.norm = vistos.norm
   where cci_cobranca_pode_rede(p_chave, p_as)
   order by (cad.id is null), coalesce(vistos.notas, 0) desc, 1
$$;
revoke execute on function bpo_cobranca_usuarios_erp(uuid, uuid) from public, anon;
grant  execute on function bpo_cobranca_usuarios_erp(uuid, uuid) to authenticated;

-- ============================================================================
-- ROLLBACK:
--   drop function bpo_cobranca_usuarios_erp(uuid, uuid);
--   drop function bpo_cobranca_notas(uuid, date, date);   -- e recriar a da 272
--   drop table bpo_cobranca_usuario_cci; drop function bpo_cobranca_usuario_cci_carimbo();
--   drop function cci_cobranca_pode_rede(uuid, uuid); drop function cci_norm_usuario(text);
-- ============================================================================
