-- 251_boavista_eextrato.sql
-- ============================================================
-- Integração Boa Vista e-extrato (Web Services v9) para o Diagnóstico de
-- cartões (BPO › Conciliação de caixas › Diagnosticar › API Boa Vista).
--
-- Uma configuração por rede (Webposto = chave_api_id, Autosystem = as_rede_id).
-- As credenciais (chaveAcesso/chaveSecreta) NUNCA vão ao navegador:
--   - SELECT só por coluna (sem chave_acesso/chave_secreta) e só admin (RLS);
--   - INSERT/UPDATE/DELETE só pela Edge Function `boavista-eextrato`
--     (service_role), que também é quem chama a API da Boa Vista.
-- `lojas` = { "<cliente_id>": "<codigoLoja no e-extrato>" } para filtrar a
-- empresa na consulta.
-- ============================================================

create table if not exists public.boavista_eextrato_config (
  id            uuid primary key default gen_random_uuid(),
  chave_api_id  uuid references public.chaves_api(id) on delete cascade,
  as_rede_id    uuid references public.as_rede(id) on delete cascade,
  chave_acesso  text,
  chave_secreta text,
  url_base      text not null default 'https://integracao.eextrato.com.br/conciliador/rest',
  lojas         jsonb not null default '{}'::jsonb,
  ativo         boolean not null default true,
  tem_credencial boolean generated always as (
    coalesce(chave_acesso, '') <> '' and coalesce(chave_secreta, '') <> ''
  ) stored,
  ultimo_teste_em  timestamptz,
  ultimo_teste_ok  boolean,
  ultimo_teste_msg text,
  criado_em     timestamptz not null default now(),
  atualizado_em timestamptz not null default now(),
  atualizado_por uuid,
  constraint boavista_eextrato_config_rede_xor
    check ((chave_api_id is not null) <> (as_rede_id is not null)),
  -- Só o domínio da Boa Vista (evita SSRF: a função faz POST com as credenciais).
  constraint boavista_eextrato_config_url_ok
    check (url_base ~ '^https://([a-z0-9-]+\.)*eextrato\.com\.br(/|$)')
);

create unique index if not exists boavista_eextrato_config_chave_api_uk
  on public.boavista_eextrato_config (chave_api_id) where chave_api_id is not null;
create unique index if not exists boavista_eextrato_config_as_rede_uk
  on public.boavista_eextrato_config (as_rede_id) where as_rede_id is not null;

alter table public.boavista_eextrato_config enable row level security;

drop policy if exists boavista_eextrato_config_admin_select on public.boavista_eextrato_config;
create policy boavista_eextrato_config_admin_select on public.boavista_eextrato_config
  for select using (cci_is_admin());

-- Sem policy de escrita: o navegador não grava (só a função, via service_role).
revoke all on public.boavista_eextrato_config from anon, authenticated;

do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'boavista_eextrato_config'
     and column_name not in ('chave_acesso', 'chave_secreta');
  execute format('grant select (%s) on public.boavista_eextrato_config to authenticated', v_cols);
end $$;

grant all on public.boavista_eextrato_config to service_role;
