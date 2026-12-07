-- ============================================================================
-- 255 — Outras contas a pagar: indicar se a conta tem nota fiscal
-- ============================================================================
-- O formulário "Nova conta a pagar" do cliente (BPO › Outras contas) ganha a
-- escolha "Sem nota fiscal" / "Com nota fiscal". Até aqui a tela era só para
-- contas SEM nota; as já enviadas ficam como `false` (= sem nota), que é o que
-- elas eram.
--
-- RLS: a tabela já tem policies por linha (tenant via cliente_id) e grants de
-- tabela — a coluna nova herda, não precisa de grant por coluna.
-- Rollback: alter table outra_conta_pagar drop column tem_nota_fiscal;
-- ============================================================================

alter table outra_conta_pagar
  add column if not exists tem_nota_fiscal boolean not null default false;

comment on column outra_conta_pagar.tem_nota_fiscal is
  'Cliente informou que a conta tem nota fiscal (false = sem nota, o padrão).';
