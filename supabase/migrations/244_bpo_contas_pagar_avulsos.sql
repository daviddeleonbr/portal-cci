-- 244_bpo_contas_pagar_avulsos
-- BPO · Contas a pagar: contas FORA do ERP, registradas pela CCI no dia de
-- pagamento, para o cliente ver tudo o que passou pelo banco:
--   'dda_nao_pagar'          → boleto que apareceu no DDA mas NÃO será pago
--                              (ex.: boleto de oferta, sem obrigação) — com motivo;
--   'incluida_proprietario'  → pagamento que o próprio proprietário agendou no
--                              banco (não passou pelo lançamento da CCI).
-- dia_pagamento = dia de pagamento a que a conta se refere (agrupa no "Do dia").
--
-- RLS: ver = quem pode ver a empresa. Incluir/alterar/excluir = só CCI (admin).
-- Idempotente.

create table if not exists bpo_contas_pagar_avulsos (
  id               uuid primary key default gen_random_uuid(),
  cliente_id       uuid not null references clientes(id) on delete cascade,
  tipo             text not null,
  dia_pagamento    date not null,
  fornecedor       text not null,
  documento        text,
  vencimento       date,
  valor            numeric not null default 0,
  motivo           text,
  criado_por_id    uuid,
  criado_por_nome  text,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint bpo_cp_avulso_tipo check (tipo in ('dda_nao_pagar', 'incluida_proprietario')),
  constraint bpo_cp_avulso_fornecedor check (char_length(btrim(fornecedor)) between 1 and 200),
  constraint bpo_cp_avulso_motivo check (motivo is null or char_length(motivo) <= 500),
  constraint bpo_cp_avulso_motivo_dda check (tipo <> 'dda_nao_pagar' or char_length(btrim(coalesce(motivo, ''))) > 0)
);

create index if not exists idx_bpo_cp_avulsos_cliente_dia on bpo_contas_pagar_avulsos (cliente_id, dia_pagamento);

-- Carimbos sempre do JWT.
create or replace function bpo_contas_pagar_avulsos_carimbo()
returns trigger language plpgsql
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.criado_por_id := cci_jwt_usuario_id();
  else
    new.created_at := old.created_at;
    new.criado_por_id := old.criado_por_id;
    new.criado_por_nome := old.criado_por_nome;
  end if;
  return new;
end $$;

drop trigger if exists trg_bpo_cp_avulsos_carimbo on bpo_contas_pagar_avulsos;
create trigger trg_bpo_cp_avulsos_carimbo
  before insert or update on bpo_contas_pagar_avulsos
  for each row execute function bpo_contas_pagar_avulsos_carimbo();

alter table bpo_contas_pagar_avulsos enable row level security;
revoke all on bpo_contas_pagar_avulsos from anon;

drop policy if exists bpo_cp_avulsos_sel on bpo_contas_pagar_avulsos;
create policy bpo_cp_avulsos_sel on bpo_contas_pagar_avulsos
  for select using (cci_pode_ver_cliente(cliente_id));

drop policy if exists bpo_cp_avulsos_ins on bpo_contas_pagar_avulsos;
create policy bpo_cp_avulsos_ins on bpo_contas_pagar_avulsos
  for insert with check (cci_is_admin());

drop policy if exists bpo_cp_avulsos_upd on bpo_contas_pagar_avulsos;
create policy bpo_cp_avulsos_upd on bpo_contas_pagar_avulsos
  for update using (cci_is_admin()) with check (cci_is_admin());

drop policy if exists bpo_cp_avulsos_del on bpo_contas_pagar_avulsos;
create policy bpo_cp_avulsos_del on bpo_contas_pagar_avulsos
  for delete using (cci_is_admin());

grant select, insert, update, delete on bpo_contas_pagar_avulsos to authenticated;

-- Tempo real: o cliente vê na hora o que a CCI registrar.
do $$
begin
  if not exists (
    select 1 from pg_publication_tables
     where pubname = 'supabase_realtime' and schemaname = 'public' and tablename = 'bpo_contas_pagar_avulsos'
  ) then
    alter publication supabase_realtime add table public.bpo_contas_pagar_avulsos;
  end if;
end $$;
