-- ============================================================================
-- 275_bpo_cobranca_titulos
--
-- Cobrança do BPO: títulos a pagar lançados pela CCI SEM nota de entrada
-- vinculada (DECISIONS D40). As notas de revenda/consumo já são cobradas pela
-- nota (274); os demais títulos (energia, água, folha, serviços...) a CCI escolhe
-- um a um quais cobrar.
--
--  1) bpo_cobranca_termo.preco_titulo: preço por título cobrado.
--  2) bpo_cobranca_titulo: títulos sem nota lidos da auditoria do Webposto pela
--     Edge bpo-titulos-cci (inclusão de "Título Pagar" sem a linha "Nota de
--     Entrada"), chave = Referência do título na empresa. Só o servidor grava os
--     dados; a CCI só muda `cobrar` (grant de coluna), carimbado pelo banco.
--  3) bpo_cobranca_titulos(cliente, de, ate): títulos lançados no período (dia da
--     inclusão, Brasília) por usuário da CCI da rede (bpo_cobranca_usuario_cci) e
--     não excluídos no ERP.
--
-- Idempotente. Depende da 272–274.
-- ============================================================================

alter table bpo_cobranca_termo add column if not exists preco_titulo numeric(12,2) not null default 0;
do $$ begin
  alter table bpo_cobranca_termo add constraint bpo_cobranca_termo_preco_titulo check (preco_titulo >= 0);
exception when duplicate_object then null; end $$;

create table if not exists bpo_cobranca_titulo (
  id uuid primary key default gen_random_uuid(),
  cliente_id uuid not null references clientes(id) on delete cascade,
  referencia text not null,                 -- "Referência" do título no Webposto (por empresa)
  numero text,
  parcela text,
  parcelas text,
  fornecedor text,
  plano_conta text,
  descricao text,
  valor numeric(14,2),
  data_movimento date,
  vencimento date,
  lancado_por text,                         -- usuário do ERP que incluiu o título
  lancado_em timestamptz not null,
  excluido_erp_em timestamptz,              -- título excluído no ERP depois (não cobra)
  cobrar boolean not null default false,    -- escolha da CCI
  cobrar_alterado_em timestamptz,
  cobrar_alterado_por_nome text,
  sincronizado_em timestamptz not null default now(),
  unique (cliente_id, referencia)
);
create index if not exists bpo_cobranca_titulo_periodo_idx on bpo_cobranca_titulo (cliente_id, lancado_em);
comment on table bpo_cobranca_titulo is 'Títulos a pagar lançados sem nota de entrada (auditoria do Webposto). A CCI marca quais cobrar no demonstrativo do BPO.';

-- Quem mudou a escolha (pelo banco). O servidor (service_role) grava sem carimbo.
create or replace function bpo_cobranca_titulo_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.cobrar is distinct from old.cobrar and coalesce(auth.role(), '') <> 'service_role' then
    new.cobrar_alterado_em := now();
    new.cobrar_alterado_por_nome := cci_usuario_atual_nome();
  end if;
  return new;
end $$;
drop trigger if exists trg_bpo_cobranca_titulo_carimbo on bpo_cobranca_titulo;
create trigger trg_bpo_cobranca_titulo_carimbo before update on bpo_cobranca_titulo
  for each row execute function bpo_cobranca_titulo_carimbo();

alter table bpo_cobranca_titulo enable row level security;
revoke all on bpo_cobranca_titulo from public, anon, authenticated;   -- o Supabase dá ALL por padrão
grant select on bpo_cobranca_titulo to authenticated;
grant update (cobrar) on bpo_cobranca_titulo to authenticated;      -- só a escolha; os dados vêm do ERP

drop policy if exists bpo_cobranca_titulo_sel on bpo_cobranca_titulo;
create policy bpo_cobranca_titulo_sel on bpo_cobranca_titulo for select using (cci_cobranca_pode(cliente_id));
drop policy if exists bpo_cobranca_titulo_upd on bpo_cobranca_titulo;
create policy bpo_cobranca_titulo_upd on bpo_cobranca_titulo for update
  using (cci_cobranca_pode(cliente_id)) with check (cci_cobranca_pode(cliente_id));

-- Títulos do período lançados por usuário da CCI e não excluídos no ERP.
create or replace function bpo_cobranca_titulos(p_cliente uuid, p_de date, p_ate date)
returns table (id uuid, referencia text, numero text, parcela text, parcelas text, fornecedor text, plano_conta text,
               descricao text, valor numeric, data_movimento date, vencimento date, lancado_por text,
               data_lancamento date, cobrar boolean, cobrar_alterado_por_nome text)
language sql stable security definer set search_path = public as $$
  select t.id, t.referencia, t.numero, t.parcela, t.parcelas, t.fornecedor, t.plano_conta, t.descricao, t.valor,
         t.data_movimento, t.vencimento, t.lancado_por, (t.lancado_em at time zone 'America/Sao_Paulo')::date,
         t.cobrar, t.cobrar_alterado_por_nome
    from bpo_cobranca_titulo t
    join clientes c on c.id = t.cliente_id
   where t.cliente_id = p_cliente
     and cci_cobranca_pode(p_cliente)
     and t.excluido_erp_em is null
     and (t.lancado_em at time zone 'America/Sao_Paulo')::date between p_de and p_ate
     and exists (select 1 from bpo_cobranca_usuario_cci k
                  where k.usuario_norm = cci_norm_usuario(t.lancado_por)
                    and (k.chave_api_id = c.chave_api_id or k.as_rede_id = c.as_rede_id))
   order by t.lancado_em, t.referencia
$$;
revoke execute on function bpo_cobranca_titulos(uuid, date, date) from public, anon;
grant  execute on function bpo_cobranca_titulos(uuid, date, date) to authenticated;

-- ============================================================================
-- ROLLBACK:
--   drop function bpo_cobranca_titulos(uuid, date, date);
--   drop table bpo_cobranca_titulo; drop function bpo_cobranca_titulo_carimbo();
--   alter table bpo_cobranca_termo drop column preco_titulo;
-- ============================================================================
