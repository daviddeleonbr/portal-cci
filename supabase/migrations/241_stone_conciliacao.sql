-- ============================================================
-- 241 — Stone Conciliação (API de parceiros conciliadores) — SÓ admin N3
--
-- A CCI vira "parceira conciliadora" da Stone: pede consentimento ao lojista
-- (por CNPJ), recebe usuário/senha pelo webhook quando ele aprova e baixa o
-- "Extrato da Agenda Stone" (XML, um arquivo por StoneCode por dia) com as
-- vendas, cancelamentos, liquidações e pagamentos. A cópia local alimenta a
-- conciliação de cartões (BPO › Diagnosticar) sem precisar de arquivo.
--
-- Doc: https://conciliacao.stone.com.br/reference/overview-da-api-parceiros-conciliadores
--
--  - stone_config            : dados NÃO secretos da parceria (1 linha).
--  - stone_estabelecimentos  : 1 por pedido de consentimento (CNPJ do lojista).
--  - stone_tokens            : cache do JWT (24h) — só service_role (sem policy).
--  - stone_arquivos          : 1 por (identificador, dia) baixado.
--  - stone_transacoes / stone_liquidacoes / stone_eventos / stone_pagamentos:
--    o conteúdo do arquivo, regravado a cada download (idempotente).
--  - Segredos no Vault: client_secret da parceria, token do webhook e a senha
--    (cifrada como a Stone manda) de cada consentimento. Só a Edge Function lê.
--
-- Leitura: só admin N3 (cci_is_admin_n3). Escrita: só Edge Function
-- (service_role ignora RLS) — não há policy de escrita.
-- ============================================================

create extension if not exists supabase_vault;

-- Admin nível 3 (mesmo idioma das migrations 188/207).
create or replace function cci_is_admin_n3()
returns boolean language sql stable
as $$
  select cci_is_admin() and coalesce(cci_nivel_admin(), 0) = 3;
$$;

-- ─── Configuração da parceria (sem segredos) ──────────────────────
create table if not exists stone_config (
  id               smallint primary key default 1 check (id = 1),
  client_id        text,
  layout           text not null default '2.2' check (layout in ('2.2', '2.4', '2.5')),
  tem_client_secret boolean not null default false,
  tem_webhook_token boolean not null default false,
  ultimo_teste_em  timestamptz,
  ultimo_teste_ok  boolean,
  ultimo_teste_msg text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);

drop trigger if exists trg_stone_config_updated on stone_config;
create trigger trg_stone_config_updated before update on stone_config
  for each row execute function update_updated_at();

-- ─── Estabelecimentos / consentimentos ────────────────────────────
-- status: solicitado (pedido enviado, Stone ainda não mandou webhook) | pending |
--         accepted | active (1º token gerado) | denied | revoked | erro
create table if not exists stone_estabelecimentos (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid references clientes(id) on delete set null, -- empresa do portal
  nome             text,
  documento        text not null check (documento ~ '^[0-9]{11,14}$'), -- CNPJ/CPF só dígitos
  affiliation_code text,             -- StoneCode usado no pedido (credenciais antigas)
  -- Unidades a baixar. Um consentimento vale p/ TODOS os StoneCodes do documento.
  stone_codes      text[] not null default '{}',
  -- Credenciais novas (a partir de set/2026) podem vir sem StoneCode:
  payment_profile_id text,
  poi_types        text[] not null default '{}', -- POS, MicroPOS, TEF, Link, TapOnPhone...
  consent_id       text unique,
  consent_user_id  text,
  status           text not null default 'solicitado'
                   check (status in ('solicitado','pending','accepted','active','denied','revoked','erro')),
  username         text,
  tem_senha        boolean not null default false,
  solicitado_em    timestamptz,
  aceito_em        timestamptz,
  ativado_em       timestamptz,
  desativado_em    timestamptz,
  ultimo_evento    jsonb,            -- último webhook (SEM a senha)
  ultimo_evento_em timestamptz,
  erro             text,
  ultimo_download_em timestamptz,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now()
);
create index if not exists ix_stone_estab_cliente on stone_estabelecimentos (cliente_id);
create index if not exists ix_stone_estab_documento on stone_estabelecimentos (documento);

drop trigger if exists trg_stone_estab_updated on stone_estabelecimentos;
create trigger trg_stone_estab_updated before update on stone_estabelecimentos
  for each row execute function update_updated_at();

-- ─── Cache de token (JWT 24h) — nunca vai ao navegador ──────────────
create table if not exists stone_tokens (
  estabelecimento_id uuid primary key references stone_estabelecimentos(id) on delete cascade,
  token            text not null,
  expira_em        timestamptz not null,
  created_at       timestamptz not null default now()
);

-- ─── Arquivos baixados ────────────────────────────────────────────
-- identificador: StoneCode, ou "paymentProfileId:poiType" (endpoint novo).
create table if not exists stone_arquivos (
  id               uuid primary key default gen_random_uuid(),
  estabelecimento_id uuid references stone_estabelecimentos(id) on delete cascade,
  identificador    text not null,
  data_referencia  date not null,
  layout           text,
  origem           text not null default 'api' check (origem in ('api','upload')),
  status           text not null check (status in ('ok','vazio','erro')),
  http_status      int,
  erro             text,
  qtd_transacoes   int not null default 0,
  qtd_capturas     int not null default 0,
  qtd_cancelamentos int not null default 0,
  total_capturado  numeric(16,2) not null default 0,
  total_liquido_previsto numeric(16,2) not null default 0,
  total_pago       numeric(16,2) not null default 0,
  header           jsonb,
  trailer          jsonb,
  baixado_em       timestamptz not null default now(),
  baixado_por      uuid,
  unique (identificador, data_referencia)
);
create index if not exists ix_stone_arquivos_estab on stone_arquivos (estabelecimento_id, data_referencia);

-- Vendas / cancelamentos (FinancialTransactions).
create table if not exists stone_transacoes (
  id               bigserial primary key,
  arquivo_id       uuid not null references stone_arquivos(id) on delete cascade,
  estabelecimento_id uuid references stone_estabelecimentos(id) on delete cascade,
  identificador    text not null,
  data_referencia  date not null,
  acquirer_transaction_key text not null, -- NSU Stone (chave única da transação)
  initiator_transaction_key text,
  autorizacao      text,             -- IssuerAuthorizationCode (6)
  data_autorizacao timestamptz,      -- AuthorizationDateTime (UTC)
  data_captura     timestamp,        -- CaptureLocalDateTime (hora local)
  capturada        boolean not null default false, -- Events.Captures > 0 (venda do dia)
  cancelada        boolean not null default false, -- Events.Cancellations > 0
  bandeira_id      int,
  bandeira         text,
  tipo_conta       int,              -- AccountType
  modalidade       text,             -- Débito, Crédito, Pré-pago…, Voucher, Boleto
  tipo_parcelamento int,             -- InstallmentType
  parcelamento     text,
  parcelas         int,
  valor_autorizado numeric(16,2),
  valor_capturado  numeric(16,2),
  valor_cancelado  numeric(16,2),
  valor_liquido    numeric(16,6),    -- soma de NetAmount das parcelas
  valor_taxa       numeric(16,6),    -- soma de MdrAmount/SaleFee
  cartao           text,             -- mascarado
  internacional    boolean,
  poi_type         text,
  entry_mode       int,
  fee_type         int,
  external_order_id text,
  eventos          jsonb,
  parcelas_det     jsonb,
  cancelamentos    jsonb
);
create index if not exists ix_stone_tx_estab_data on stone_transacoes (estabelecimento_id, data_captura);
create index if not exists ix_stone_tx_arquivo on stone_transacoes (arquivo_id);
create index if not exists ix_stone_tx_aut on stone_transacoes (autorizacao);

-- Parcelas liquidadas (FinancialTransactionsAccounts) — o que caiu na conta.
create table if not exists stone_liquidacoes (
  id               bigserial primary key,
  arquivo_id       uuid not null references stone_arquivos(id) on delete cascade,
  estabelecimento_id uuid references stone_estabelecimentos(id) on delete cascade,
  identificador    text not null,
  data_referencia  date not null,
  acquirer_transaction_key text not null,
  data_captura     timestamp,
  parcela          int,
  valor_bruto      numeric(16,6),
  valor_liquido    numeric(16,6),
  data_pagamento   date,
  data_pagamento_original date,
  payment_id       text,
  wallet_type_id   int,
  wallet_nature_id int,
  chargeback       jsonb
);
create index if not exists ix_stone_liq_estab_data on stone_liquidacoes (estabelecimento_id, data_pagamento);
create index if not exists ix_stone_liq_atk on stone_liquidacoes (acquirer_transaction_key);

-- Eventos financeiros não transacionais (aluguel, ajustes, cessão, antecipação...).
create table if not exists stone_eventos (
  id               bigserial primary key,
  arquivo_id       uuid not null references stone_arquivos(id) on delete cascade,
  estabelecimento_id uuid references stone_estabelecimentos(id) on delete cascade,
  identificador    text not null,
  data_referencia  date not null,
  secao            text not null check (secao in ('previsto','liquidado')), -- FinancialEvents | FinancialEventAccounts
  event_id         text,
  tipo             int,
  tipo_nome        text,
  descricao        text,
  valor            numeric(16,6),
  data_prevista    date,
  data_pagamento   date,
  payment_id       text
);
create index if not exists ix_stone_ev_estab on stone_eventos (estabelecimento_id, data_referencia);

-- Pagamentos (depósitos na conta do lojista) — base da conciliação bancária.
create table if not exists stone_pagamentos (
  id               bigserial primary key,
  arquivo_id       uuid not null references stone_arquivos(id) on delete cascade,
  estabelecimento_id uuid references stone_estabelecimentos(id) on delete cascade,
  identificador    text not null,
  data_referencia  date not null,
  payment_id       text,
  wallet_type_id   int,
  wallet           text,
  valor            numeric(16,2),
  saldo_negativo   numeric(16,2),
  banco            text,
  agencia          text,
  conta            text
);
create index if not exists ix_stone_pag_estab on stone_pagamentos (estabelecimento_id, data_referencia);

-- ─── RLS: leitura só admin N3; escrita só service_role ─────────────
do $$
declare t text;
begin
  foreach t in array array['stone_config','stone_estabelecimentos','stone_arquivos',
                           'stone_transacoes','stone_liquidacoes','stone_eventos','stone_pagamentos'] loop
    execute format('alter table %I enable row level security', t);
    execute format('drop policy if exists %I on %I', t || '_sel_n3', t);
    execute format('create policy %I on %I for select using (cci_is_admin_n3())', t || '_sel_n3', t);
    execute format('revoke all on %I from anon', t);
  end loop;
end $$;

-- Token: RLS ligada e NENHUMA policy → só service_role.
alter table stone_tokens enable row level security;
revoke all on stone_tokens from anon, authenticated;

-- ─── Segredos no Vault ─────────────────────────────────────────────
-- p_nome: 'client_secret' | 'webhook_token' | 'senha:<estabelecimento_id>'
create or replace function stone_set_segredo(p_nome text, p_valor text)
returns void
language plpgsql
security definer
set search_path = public, vault
as $$
declare
  v_nome text := 'stone_' || p_nome;
  v_id uuid;
begin
  if p_nome !~ '^(client_secret|webhook_token|senha:[0-9a-f-]{36})$' then
    raise exception 'Segredo Stone inválido: %', p_nome;
  end if;
  select id into v_id from vault.secrets where name = v_nome;
  if p_valor is null or p_valor = '' then
    if v_id is not null then delete from vault.secrets where id = v_id; end if;
    return;
  end if;
  if v_id is null then
    perform vault.create_secret(p_valor, v_nome, 'Stone Conciliação — ' || p_nome);
  else
    perform vault.update_secret(v_id, p_valor);
  end if;
end;
$$;

create or replace function stone_get_segredo(p_nome text)
returns text
language sql
security definer
stable
set search_path = public, vault
as $$
  select decrypted_secret from vault.decrypted_secrets where name = 'stone_' || p_nome;
$$;

revoke execute on function stone_set_segredo(text, text) from public, anon, authenticated;
revoke execute on function stone_get_segredo(text) from public, anon, authenticated;
grant execute on function stone_set_segredo(text, text) to service_role;
grant execute on function stone_get_segredo(text) to service_role;

-- Remove a senha do Vault junto com o estabelecimento.
create or replace function stone_estab_apagar_senha()
returns trigger
language plpgsql
security definer
set search_path = public, vault
as $$
begin
  delete from vault.secrets where name = 'stone_senha:' || old.id::text;
  return old;
end;
$$;
revoke execute on function stone_estab_apagar_senha() from public, anon, authenticated;

drop trigger if exists trg_stone_estab_apagar_senha on stone_estabelecimentos;
create trigger trg_stone_estab_apagar_senha after delete on stone_estabelecimentos
  for each row execute function stone_estab_apagar_senha();

insert into stone_config (id) values (1) on conflict (id) do nothing;
