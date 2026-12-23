-- ============================================================================
-- 276_bpo_cobranca_titulo_servico
--
-- Cobrança do BPO: a CCI marca, em cada título sem nota de entrada, se era o
-- lançamento de um SERVIÇO. No demonstrativo os títulos cobrados se dividem em
-- "Notas de serviços lançados" (marcados) e "Outras contas" (os demais).
--
-- Mesma regra do `cobrar` (275): só a CCI muda (grant de coluna + RLS da 275),
-- carimbado pelo banco; a Edge bpo-titulos-cci não envia a coluna no upsert,
-- então a escolha fica ao reler o Webposto.
-- Idempotente. Depende da 275.
-- ============================================================================

alter table bpo_cobranca_titulo add column if not exists servico boolean not null default false;
alter table bpo_cobranca_titulo add column if not exists servico_alterado_em timestamptz;
alter table bpo_cobranca_titulo add column if not exists servico_alterado_por_nome text;
comment on column bpo_cobranca_titulo.servico is 'Marcado pela CCI: o título era lançamento de serviço ("Notas de serviços lançados"); senão vai para "Outras contas".';

create or replace function bpo_cobranca_titulo_carimbo()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') <> 'service_role' then
    if new.cobrar is distinct from old.cobrar then
      new.cobrar_alterado_em := now();
      new.cobrar_alterado_por_nome := cci_usuario_atual_nome();
    end if;
    if new.servico is distinct from old.servico then
      new.servico_alterado_em := now();
      new.servico_alterado_por_nome := cci_usuario_atual_nome();
    end if;
  end if;
  return new;
end $$;

grant update (servico) on bpo_cobranca_titulo to authenticated;

-- ============================================================================
-- ROLLBACK:
--   revoke update (servico) on bpo_cobranca_titulo from authenticated;
--   alter table bpo_cobranca_titulo drop column servico, drop column servico_alterado_em,
--     drop column servico_alterado_por_nome;
--   (e recriar bpo_cobranca_titulo_carimbo() como na 275)
-- ============================================================================
