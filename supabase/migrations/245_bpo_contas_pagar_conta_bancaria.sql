-- 245_bpo_contas_pagar_conta_bancaria
-- BPO · Contas a pagar: conta bancária pela qual cada título será pago
-- (um mesmo dia pode ter pagamentos em contas diferentes). Texto livre
-- definido pela CCI na inclusão no banco (ex.: "Sicoob 12345-6"); o cliente
-- vê o pagamento do dia separado por conta. Também nos avulsos (migração 244)
-- — ex.: conta usada pelo proprietário. Só a CCI altera (trigger). Idempotente.

alter table bpo_contas_pagar_status add column if not exists conta_pagamento text;
alter table bpo_contas_pagar_avulsos add column if not exists conta_pagamento text;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'bpo_cp_conta_pagamento_tamanho') then
    alter table bpo_contas_pagar_status add constraint bpo_cp_conta_pagamento_tamanho
      check (conta_pagamento is null or char_length(conta_pagamento) <= 120);
  end if;
  if not exists (select 1 from pg_constraint where conname = 'bpo_cp_avulso_conta_tamanho') then
    alter table bpo_contas_pagar_avulsos add constraint bpo_cp_avulso_conta_tamanho
      check (conta_pagamento is null or char_length(conta_pagamento) <= 120);
  end if;
end $$;

-- Mesmo carimbo da 215, travando também conta_pagamento para o cliente.
create or replace function bpo_contas_pagar_status_carimbo()
returns trigger language plpgsql
as $$
begin
  new.updated_at := now();
  if tg_op = 'INSERT' then
    new.incluida_em := now();
    new.incluida_por_id := cci_jwt_usuario_id();
  else
    if not cci_is_admin() then
      new.cliente_id        := old.cliente_id;
      new.titulo_chave      := old.titulo_chave;
      new.vencimento        := old.vencimento;
      new.valor             := old.valor;
      new.fornecedor        := old.fornecedor;
      new.documento         := old.documento;
      new.observacao        := old.observacao;
      new.data_pagamento    := old.data_pagamento;
      new.conta_pagamento   := old.conta_pagamento;
      new.incluida_em       := old.incluida_em;
      new.incluida_por_id   := old.incluida_por_id;
      new.incluida_por_nome := old.incluida_por_nome;
    end if;
    new.created_at := old.created_at;
  end if;

  if new.status = 'autorizada' then
    if tg_op = 'INSERT' or old.status is distinct from 'autorizada' then
      new.autorizada_em := now();
      new.autorizada_por_id := cci_jwt_usuario_id();
    else
      new.autorizada_em := old.autorizada_em;
      new.autorizada_por_id := old.autorizada_por_id;
      new.autorizada_por_nome := old.autorizada_por_nome;
    end if;
  else
    new.autorizada_em := null;
    new.autorizada_por_id := null;
    new.autorizada_por_nome := null;
  end if;
  return new;
end $$;
