-- 265_bpo_cp_contas_banco
-- BPO · Contas a pagar: dados da CCI sobre as contas bancárias de pagamento,
-- por rede. A conta é identificada pelo NOME (o mesmo texto gravado em
-- bpo_contas_pagar_status.conta_pagamento — migração 245).
--   saldo / saldo_em / saldo_por_nome: saldo atual informado à mão pela CCI
--     (mostra quanto sobra depois dos pagamentos incluídos).
--   favorita: conta que já vem escolhida ao incluir no banco (1 por rede).
-- RLS: ver = admin ou a própria rede; alterar = só CCI. Idempotente.

create table if not exists bpo_cp_conta_banco (
  id              uuid primary key default gen_random_uuid(),
  chave_api_id    uuid references chaves_api(id) on delete cascade,
  as_rede_id      uuid references as_rede(id)    on delete cascade,
  conta           text not null check (char_length(conta) between 1 and 120),
  saldo           numeric(16,2),
  saldo_em        timestamptz,
  saldo_por_nome  text,
  favorita        boolean not null default false,
  updated_at      timestamptz not null default now(),
  constraint bpo_cp_conta_banco_rede_xor check ((chave_api_id is null) <> (as_rede_id is null))
);

create unique index if not exists uq_bpo_cp_conta_banco_wp
  on bpo_cp_conta_banco (chave_api_id, conta) where chave_api_id is not null;
create unique index if not exists uq_bpo_cp_conta_banco_as
  on bpo_cp_conta_banco (as_rede_id, conta) where as_rede_id is not null;
-- no máximo 1 favorita por rede
create unique index if not exists uq_bpo_cp_conta_banco_fav_wp
  on bpo_cp_conta_banco (chave_api_id) where favorita and chave_api_id is not null;
create unique index if not exists uq_bpo_cp_conta_banco_fav_as
  on bpo_cp_conta_banco (as_rede_id) where favorita and as_rede_id is not null;

create or replace function bpo_cp_conta_banco_carimbo()
returns trigger language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists trg_bpo_cp_conta_banco_carimbo on bpo_cp_conta_banco;
create trigger trg_bpo_cp_conta_banco_carimbo
  before insert or update on bpo_cp_conta_banco
  for each row execute function bpo_cp_conta_banco_carimbo();

alter table bpo_cp_conta_banco enable row level security;
revoke all on bpo_cp_conta_banco from anon;

drop policy if exists bpo_cp_conta_banco_sel on bpo_cp_conta_banco;
create policy bpo_cp_conta_banco_sel on bpo_cp_conta_banco
  for select using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id));

drop policy if exists bpo_cp_conta_banco_ins on bpo_cp_conta_banco;
create policy bpo_cp_conta_banco_ins on bpo_cp_conta_banco
  for insert with check (cci_is_admin());

drop policy if exists bpo_cp_conta_banco_upd on bpo_cp_conta_banco;
create policy bpo_cp_conta_banco_upd on bpo_cp_conta_banco
  for update using (cci_is_admin()) with check (cci_is_admin());

drop policy if exists bpo_cp_conta_banco_del on bpo_cp_conta_banco;
create policy bpo_cp_conta_banco_del on bpo_cp_conta_banco
  for delete using (cci_is_admin());

grant select, insert, update, delete on bpo_cp_conta_banco to authenticated;
