-- 249 — Segurança: pendências médias do levantamento de 03/12/2026
-- (docs/DEVELOPMENT_STATUS.md §5.2). Continua a 248.
--
--   1) Mix de produtos (as_rede_/chave_api_produto_mix_*): SECURITY DEFINER
--      sem checagem — qualquer um lia/gravava a classificação de qualquer rede.
--      Agora: admin ou a própria rede (o cliente usa nas Configurações e nos
--      dashboards, sempre com a rede da sessão → nada muda pra ele).
--   2) ofx_correlacao_criar/excluir: SECURITY DEFINER sem checagem, contornava
--      a RLS admin-only da tabela. Agora: só admin.
--   3) mascara_dre_rede / mascara_fluxo_rede: policy `using(true) with check(true)`
--      (153). Agora: leitura pra quem está logado (o filtro de máscaras do
--      cliente precisa ver as restrições de TODAS as redes pra saber se uma
--      máscara é "livre" ou "restrita a outra rede"); escrita só admin.
--   4) Buckets extratos-bancarios, nfs-manifestacao, outras-contas: policies
--      só por bucket_id (qualquer um, até anon, listava/baixava/apagava).
--      Agora: pela empresa na pasta do arquivo (mesma regra das tabelas).
--   5) cci_usuarios_sistema.senha_hash: o `revoke select (senha_hash)` não tinha
--      efeito porque authenticated tinha SELECT na tabela inteira. Agora:
--      SELECT por coluna, sem senha_hash. ⚠ Coluna nova nessa tabela precisa
--      de `grant select (col) on cci_usuarios_sistema to authenticated`.
--   6) configuracoes_ia.api_key: chegava ao navegador do admin (e era copiada
--      pro localStorage). Agora: SELECT por coluna sem api_key + coluna gerada
--      `tem_chave`. A chave continua gravável pela tela de Configurações
--      (UPDATE/INSERT seguem) e o ia-proxy lê via service_role.

-- ---------------------------------------------------------------------------
-- 1) Mix de produtos
-- ---------------------------------------------------------------------------
create or replace function as_rede_produto_mix_listar(p_rede_id uuid)
returns setof as_rede_produto_mix
language sql
stable
security definer
set search_path = public
as $$
  select * from as_rede_produto_mix
   where rede_id = p_rede_id
     and (cci_is_admin() or p_rede_id = cci_jwt_as_rede_id())
$$;

create or replace function as_rede_produto_mix_salvar(p_rede_id uuid, p_classificacoes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec jsonb;
begin
  if not (cci_is_admin() or p_rede_id = cci_jwt_as_rede_id()) then
    raise exception 'Sem permissão para alterar o MIX desta rede.' using errcode = '42501';
  end if;
  delete from as_rede_produto_mix where rede_id = p_rede_id;
  if jsonb_array_length(coalesce(p_classificacoes, '[]'::jsonb)) = 0 then
    return;
  end if;
  for v_rec in select * from jsonb_array_elements(p_classificacoes)
  loop
    insert into as_rede_produto_mix (rede_id, produto_codigo, produto_nome, tipo)
    values (
      p_rede_id,
      (v_rec->>'produto_codigo')::bigint,
      v_rec->>'produto_nome',
      v_rec->>'tipo'
    )
    on conflict (rede_id, produto_codigo) do update
      set produto_nome = excluded.produto_nome,
          tipo         = excluded.tipo,
          updated_at   = now();
  end loop;
end$$;

create or replace function chave_api_produto_mix_listar(p_chave_api_id uuid)
returns setof chave_api_produto_mix
language sql
stable
security definer
set search_path = public
as $$
  select * from chave_api_produto_mix
   where chave_api_id = p_chave_api_id
     and (cci_is_admin() or p_chave_api_id = cci_jwt_chave_api_id())
$$;

create or replace function chave_api_produto_mix_salvar(p_chave_api_id uuid, p_classificacoes jsonb)
returns void
language plpgsql
security definer
set search_path = public
as $$
declare
  v_rec jsonb;
begin
  if not (cci_is_admin() or p_chave_api_id = cci_jwt_chave_api_id()) then
    raise exception 'Sem permissão para alterar o MIX desta rede.' using errcode = '42501';
  end if;
  delete from chave_api_produto_mix where chave_api_id = p_chave_api_id;
  if jsonb_array_length(coalesce(p_classificacoes, '[]'::jsonb)) = 0 then
    return;
  end if;
  for v_rec in select * from jsonb_array_elements(p_classificacoes)
  loop
    insert into chave_api_produto_mix (chave_api_id, produto_codigo, produto_nome, tipo)
    values (
      p_chave_api_id,
      (v_rec->>'produto_codigo')::bigint,
      v_rec->>'produto_nome',
      v_rec->>'tipo'
    )
    on conflict (chave_api_id, produto_codigo) do update
      set produto_nome = excluded.produto_nome,
          tipo         = excluded.tipo,
          updated_at   = now();
  end loop;
end$$;

revoke execute on function as_rede_produto_mix_listar(uuid)          from public, anon;
revoke execute on function as_rede_produto_mix_salvar(uuid, jsonb)   from public, anon;
revoke execute on function chave_api_produto_mix_listar(uuid)        from public, anon;
revoke execute on function chave_api_produto_mix_salvar(uuid, jsonb) from public, anon;
grant  execute on function as_rede_produto_mix_listar(uuid)          to authenticated, service_role;
grant  execute on function as_rede_produto_mix_salvar(uuid, jsonb)   to authenticated, service_role;
grant  execute on function chave_api_produto_mix_listar(uuid)        to authenticated, service_role;
grant  execute on function chave_api_produto_mix_salvar(uuid, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 2) Correlação OFX — só admin
-- ---------------------------------------------------------------------------
create or replace function ofx_correlacao_excluir(p_id uuid)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if not cci_is_admin() then
    raise exception 'Apenas administradores podem excluir correlações.' using errcode = '42501';
  end if;
  delete from ofx_correlacao where id = p_id;
end$$;

create or replace function ofx_correlacao_criar(
  p_chave_api_id uuid, p_cliente_id uuid, p_conta_codigo bigint, p_tipo text,
  p_valor_total numeric, p_label text, p_observacao text, p_criado_por uuid,
  p_itens_ofx jsonb, p_itens_sistema jsonb
) returns uuid
language plpgsql
security definer
set search_path = public
as $$
declare
  v_id    uuid;
  v_item  jsonb;
begin
  if not cci_is_admin() then
    raise exception 'Apenas administradores podem criar correlações.' using errcode = '42501';
  end if;

  insert into ofx_correlacao (
    chave_api_id, cliente_id, conta_codigo, tipo, valor_total,
    label, observacao, criado_por
  ) values (
    p_chave_api_id, p_cliente_id, p_conta_codigo, p_tipo, p_valor_total,
    p_label, p_observacao, p_criado_por
  ) returning id into v_id;

  for v_item in select * from jsonb_array_elements(coalesce(p_itens_ofx, '[]'::jsonb))
  loop
    insert into ofx_correlacao_item (
      correlacao_id, lado, fitid, valor, data, tipo, descricao
    ) values (
      v_id, 'ofx',
      v_item->>'fitid',
      (v_item->>'valor')::numeric,
      (v_item->>'data')::date,
      v_item->>'tipo',
      v_item->>'descricao'
    );
  end loop;

  for v_item in select * from jsonb_array_elements(coalesce(p_itens_sistema, '[]'::jsonb))
  loop
    insert into ofx_correlacao_item (
      correlacao_id, lado, movimento_codigo, valor, data, tipo, descricao, documento
    ) values (
      v_id, 'sistema',
      (v_item->>'movimento_codigo')::bigint,
      (v_item->>'valor')::numeric,
      (v_item->>'data')::date,
      v_item->>'tipo',
      v_item->>'descricao',
      v_item->>'documento'
    );
  end loop;

  return v_id;
end$$;

revoke execute on function ofx_correlacao_excluir(uuid) from public, anon;
revoke execute on function ofx_correlacao_criar(uuid, uuid, bigint, text, numeric, text, text, uuid, jsonb, jsonb) from public, anon;
grant  execute on function ofx_correlacao_excluir(uuid) to authenticated, service_role;
grant  execute on function ofx_correlacao_criar(uuid, uuid, bigint, text, numeric, text, text, uuid, jsonb, jsonb) to authenticated, service_role;

-- ---------------------------------------------------------------------------
-- 3) Máscaras por rede — leitura logado, escrita admin
-- ---------------------------------------------------------------------------
drop policy if exists "Allow all for mascara_dre_rede"   on mascara_dre_rede;
drop policy if exists "Allow all for mascara_fluxo_rede" on mascara_fluxo_rede;

create policy mascara_dre_rede_sel on mascara_dre_rede
  for select using (cci_jwt_tipo() is not null);
create policy mascara_dre_rede_mod on mascara_dre_rede
  for all using (cci_is_admin()) with check (cci_is_admin());

create policy mascara_fluxo_rede_sel on mascara_fluxo_rede
  for select using (cci_jwt_tipo() is not null);
create policy mascara_fluxo_rede_mod on mascara_fluxo_rede
  for all using (cci_is_admin()) with check (cci_is_admin());

revoke all on mascara_dre_rede   from anon;
revoke all on mascara_fluxo_rede from anon;

-- ---------------------------------------------------------------------------
-- 4) Storage — por empresa na pasta do arquivo
--    extratos-bancarios: {chave_api_id}/{cliente_id}/... → empresa = pasta 2
--    nfs-manifestacao:   {cliente_id}/{nf_id}/...       → empresa = pasta 1
--    outras-contas:      {cliente_id}/{conta_id}/...    → empresa = pasta 1
--    (conferido em 03/12/2026: todos os objetos existentes seguem o padrão)
-- ---------------------------------------------------------------------------
create or replace function cci_storage_empresa_visivel(p_name text, p_pasta int)
returns boolean
language plpgsql
stable
security definer
set search_path = public
as $$
declare v_cli uuid;
begin
  begin
    v_cli := split_part(p_name, '/', p_pasta)::uuid;
  exception when others then
    return cci_is_admin();   -- caminho fora do padrão: só admin
  end;
  return cci_pode_ver_cliente(v_cli);
end $$;

revoke execute on function cci_storage_empresa_visivel(text, int) from public, anon;
grant  execute on function cci_storage_empresa_visivel(text, int) to authenticated, service_role;

drop policy if exists extratos_bancarios_all          on storage.objects;
drop policy if exists "nfs-manifestacao read"         on storage.objects;
drop policy if exists "nfs-manifestacao insert"       on storage.objects;
drop policy if exists "nfs-manifestacao update"       on storage.objects;
drop policy if exists "nfs-manifestacao delete"       on storage.objects;
drop policy if exists "outras-contas read"            on storage.objects;
drop policy if exists "outras-contas insert"          on storage.objects;
drop policy if exists "outras-contas update"          on storage.objects;
drop policy if exists "outras-contas delete"          on storage.objects;

-- extratos: cliente só lê os da própria empresa (a tabela extratos_bancarios
-- já é escrita só por admin); upload/troca/exclusão só admin.
create policy extratos_sel on storage.objects for select to authenticated
  using (bucket_id = 'extratos-bancarios' and cci_storage_empresa_visivel(name, 2));
create policy extratos_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'extratos-bancarios' and cci_is_admin());
create policy extratos_upd on storage.objects for update to authenticated
  using (bucket_id = 'extratos-bancarios' and cci_is_admin())
  with check (bucket_id = 'extratos-bancarios' and cci_is_admin());
create policy extratos_del on storage.objects for delete to authenticated
  using (bucket_id = 'extratos-bancarios' and cci_is_admin());

-- nfs-manifestacao e outras-contas: cliente sobe/baixa/apaga anexos das
-- próprias empresas (como já fazia pelas tabelas nf_manifestacao_arquivo /
-- outra_conta_arquivo, que são tenant).
create policy nfs_manif_sel on storage.objects for select to authenticated
  using (bucket_id = 'nfs-manifestacao' and cci_storage_empresa_visivel(name, 1));
create policy nfs_manif_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'nfs-manifestacao' and cci_storage_empresa_visivel(name, 1));
create policy nfs_manif_upd on storage.objects for update to authenticated
  using (bucket_id = 'nfs-manifestacao' and cci_storage_empresa_visivel(name, 1))
  with check (bucket_id = 'nfs-manifestacao' and cci_storage_empresa_visivel(name, 1));
create policy nfs_manif_del on storage.objects for delete to authenticated
  using (bucket_id = 'nfs-manifestacao' and cci_storage_empresa_visivel(name, 1));

create policy outras_contas_sel on storage.objects for select to authenticated
  using (bucket_id = 'outras-contas' and cci_storage_empresa_visivel(name, 1));
create policy outras_contas_ins on storage.objects for insert to authenticated
  with check (bucket_id = 'outras-contas' and cci_storage_empresa_visivel(name, 1));
create policy outras_contas_upd on storage.objects for update to authenticated
  using (bucket_id = 'outras-contas' and cci_storage_empresa_visivel(name, 1))
  with check (bucket_id = 'outras-contas' and cci_storage_empresa_visivel(name, 1));
create policy outras_contas_del on storage.objects for delete to authenticated
  using (bucket_id = 'outras-contas' and cci_storage_empresa_visivel(name, 1));

-- ---------------------------------------------------------------------------
-- 5) cci_usuarios_sistema — SELECT por coluna, sem senha_hash
-- ---------------------------------------------------------------------------
do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'cci_usuarios_sistema'
     and column_name not in ('senha_hash', 'senha');
  execute 'revoke select on public.cci_usuarios_sistema from anon, authenticated';
  execute format('grant select (%s) on public.cci_usuarios_sistema to authenticated', v_cols);
end $$;

-- ---------------------------------------------------------------------------
-- 6) configuracoes_ia — api_key some do navegador
-- ---------------------------------------------------------------------------
alter table configuracoes_ia
  add column if not exists tem_chave boolean
  generated always as (coalesce(api_key, '') <> '') stored;

do $$
declare v_cols text;
begin
  select string_agg(quote_ident(column_name), ', ' order by ordinal_position)
    into v_cols
    from information_schema.columns
   where table_schema = 'public' and table_name = 'configuracoes_ia'
     and column_name <> 'api_key';
  execute 'revoke select on public.configuracoes_ia from anon, authenticated';
  execute format('grant select (%s) on public.configuracoes_ia to authenticated', v_cols);
end $$;
