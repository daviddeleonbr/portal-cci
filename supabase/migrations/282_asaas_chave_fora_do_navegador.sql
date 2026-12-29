-- ============================================================================
-- 282 — A chave do Asaas não chega mais ao navegador (DECISIONS D47)
--
-- O Asaas invalida a chave usada a partir de um navegador. As chamadas passaram
-- para a Edge asaas-proxy; aqui a leitura de api_key sai do navegador, como já é
-- em configuracoes_ia (249): SELECT por coluna + coluna gerada `tem_chave`.
-- INSERT/UPDATE seguem (a tela grava a chave, só não a lê de volta) e as Edges
-- leem via service_role.
--
-- ⚠ Coluna nova nesta tabela precisa de
--   `grant select (col) on configuracoes_asaas to authenticated`.
-- Publicar a Edge asaas-proxy ANTES e o frontend 1.75.2 logo DEPOIS.
-- Idempotente.
-- ============================================================================
alter table configuracoes_asaas
  add column if not exists tem_chave boolean
  generated always as (coalesce(api_key, '') <> '') stored;

do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'configuracoes_asaas'
     and column_name <> 'api_key';
  execute 'revoke select on public.configuracoes_asaas from anon, authenticated';
  execute format('grant select (%s) on public.configuracoes_asaas to authenticated', v_cols);
end $$;

-- ============================================================================
-- ROLLBACK: grant select on configuracoes_asaas to authenticated;
--   alter table configuracoes_asaas drop column tem_chave;
-- ============================================================================
