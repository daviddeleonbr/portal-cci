# Banco de dados — Portal CCI

> Estado analisado: migrations `001` → `249` (247 arquivos; não existem `024` e `136`), commit `598f41c` + migrations 246–249 (pendências; 248–249 = endurecimento de segurança), 03/12/2026. Atualizações pontuais depois disso: 253 (05/12/2026 — fecha `ofx_correlacoes_listar`, ver Parte C); 254 (05/12/2026 — limite do gerente cliente e revogação de sessões na troca de senha); 261 (10/12/2026 — Manifestação de Notas fase 1: RPCs de status, histórico, sincronização no servidor, ver §8); 262 (10/12/2026 — fase 2: quem está lançando, validade/observação, embalagem lembrada, regras por rede); 263 (10/12/2026 — fase 3: XML da nota, vínculos, conferência pelo XML); 264 (10/12/2026 — fase 4: certificados A1 no Vault e SEFAZ); 265 (11/12/2026 — `bpo_cp_conta_banco`: saldo e favorita das contas de pagamento); 266 (21/12/2026 — NFS-e de serviços: `nfse_documento`, `nfse_evento`, `nfse_sync_empresa`, cron `nfse_sync`); 267 (21/12/2026 — `nf_certificado_uso`, registro de uso do certificado A1); 268 (21/12/2026 — `nf_prazo_alerta` e job `nf-alerta-prazo-manifestacao`, alerta do prazo de manifestação); 269 (21/12/2026 — `nf_fornecedor_combustivel` e prazo de combustível 20/35 dias no alerta); 270 (22/12/2026 — etiquetas das NFS-e: `nfse_etiqueta`, `nfse_documento_etiqueta`); 271 (22/12/2026 — certificados A1: `nf_certificado_salvar(p_usuario_id, …)` exige admin N2/N3 e `nf_certificado_excluir(p_usuario_id, p_raiz)` exige N3, conferido em `cci_usuarios_sistema` por `cci_nivel_admin_usuario(uuid)`; escrita direta em `nf_certificado` revogada do authenticated); 272 (22/12/2026 — cobrança do BPO: `bpo_cobranca_termo`, `bpo_cobranca_conta`, `bpo_cobranca_nota_excluida`, `bpo_cobranca_demonstrativo`, RPC `bpo_cobranca_notas`); 273 (22/12/2026 — `cci_cobranca_pode` aceita admin N3); 274 (22/12/2026 — `bpo_cobranca_usuario_cci`, `bpo_cobranca_notas` com `lancado_por`/`da_cci`, `bpo_cobranca_usuarios_erp`); 275 (22/12/2026 — `bpo_cobranca_titulo`, `bpo_cobranca_termo.preco_titulo`, RPC `bpo_cobranca_titulos`); 276 (22/12/2026 — `bpo_cobranca_titulo.servico` + carimbo, update da coluna pelo authenticated). 279 (29/12/2026 — só dados: 391 notas com `compra_codigo = 0` voltam ao status anterior, D45). 280 (29/12/2026 — `nf_manifestacao_leitura`, `nf_abrir_por_chave`, RLS das notas pendentes, D46). 281 (29/12/2026 — desfaz a 280: remove `nf_manifestacao_leitura`, `nf_abrir_por_chave` e `cci_nf_ve_pendente`, e devolve as definições da 234, 260 e 261). 282 (29/12/2026 — `configuracoes_asaas.api_key` fora do SELECT de `authenticated`, coluna gerada `tem_chave`, D47). 283 (30/12/2026 — `chaves_api.modo_quality`, D48). 284 (30/12/2026 — `quality_uso`, `quality_uso_dia`, `quality_uso_registrar`, `quality_uso_relatorio`, `quality_uso_serie`, cron `quality_uso_limpar`, D49). 285 (30/12/2026 — `quality_uso_relatorio`: amostra só conta quando há consulta sem IP conhecido).
> **Fonte:** o estado final foi **derivado das migrations** em `supabase/migrations/`, aplicadas em ordem (parser de statements + revisão manual dos blocos `DO $$`). Não há arquivo de schema base nem dump do banco no repositório.
> Legenda: **(inferido)** = não explícito no SQL · ⚠ = inconsistência/risco · ❓ = depende do estado real do banco (objetos criados pelo painel, ACLs default do Supabase).
> Regras de negócio que usam estas tabelas → [BUSINESS_RULES.md](BUSINESS_RULES.md). Problemas abertos → [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

---

## Parte A — Visão geral

### A.1 Tecnologia

- **PostgreSQL gerenciado pelo Supabase**, exposto via PostgREST (`supabase.from/rpc`) e Realtime.
- Extensões: `pgcrypto`, `supabase_vault`, `pg_cron`, `pg_net`.
- Schemas usados: `public` (tudo do app), `storage` (buckets), `vault` (segredos), `cron`/`net` (jobs).
- Migrations: `supabase/migrations/NNN_descricao.sql`, aplicadas com `npx supabase db push`. Escritas para serem **idempotentes** (`if not exists`, `create or replace`, `drop policy if exists`).

### A.2 Números (estado final)

| Item | Qtde |
|---|---|
| Tabelas `public` | **110** (todas com RLS habilitada) |
| Tabelas criadas e depois removidas | 14 |
| Views | 1 (`v_cci_webposto_vendas_validas`) · materialized views: 0 |
| Funções vivas | 153 (102 `SECURITY DEFINER`, 37 de trigger) — 52 chamadas pelo front/Edge |
| Triggers vivos | 75 |
| Jobs pg_cron | 6 |
| Buckets de Storage | 5 |
| Tabelas no `supabase_realtime` | 18 |

### A.3 Modelo de tenancy (como os dados se relacionam)

```mermaid
erDiagram
  chaves_api ||--o{ clientes : "rede Webposto"
  as_rede ||--o{ clientes : "rede Autosystem"
  chaves_api ||--o{ cci_usuarios_sistema : "usuário cliente"
  as_rede ||--o{ cci_usuarios_sistema : "usuário cliente"
  clientes ||--o{ bpo_contas_pagar_status : "por empresa"
  clientes ||--o{ nf_manifestacao : "por empresa"
  clientes ||--o{ lmc_real : "por empresa"
  clientes ||--o{ cliente_sangrias_fechamento : "por empresa"
  chaves_api ||--o{ cci_webposto_venda : "cache de vendas"
  cci_webposto_venda ||--o{ cci_webposto_venda_item : itens
  mascaras_dre ||--o{ grupos_dre : grupos
  grupos_dre ||--o{ mapeamento_contas : "contas → grupo"
  mascaras_fluxo_caixa ||--o{ grupos_fluxo_caixa : grupos
  cci_propostas ||--o{ cci_proposta_itens : itens
  cci_propostas ||--o| cci_contratos : "vira rascunho"
  cci_rotina ||--o{ cci_tarefa : gera
  cci_tarefa ||--o{ cci_tarefa_checklist : checklist
```

- **Rede** = uma linha em `chaves_api` (Webposto, chave da Quality) **ou** em `as_rede` (Autosystem, credenciais cifradas). Uma `clientes` (empresa/posto) pertence a exatamente uma das duas (constraint XOR).
- **Usuário cliente** (`cci_usuarios_sistema.tipo='cliente'`) aponta para `chave_api_id` **ou** `as_rede_id`, e opcionalmente restringe `empresas_permitidas uuid[]` (`NULL` = todas as empresas da rede).
- **Usuário admin** (`tipo='admin'`) tem `nivel_admin` 1/2/3 e, se N1, escopo `acesso_redes` (migration 238).
- Tabelas de dados se dividem em: **por rede** (coluna `chave_api_id`/`as_rede_id`), **por empresa** (`cliente_id` → `clientes`), **por usuário** e **admin-global**.

### A.4 Padrões de RLS

Todas as políticas leem os **claims do JWT próprio** do app (não Supabase Auth) por funções helper (migration 111 e seguintes):

| Helper | Significado |
|---|---|
| `cci_is_admin()` | claim `cci_tipo = 'admin'` (não considera nível nem `acesso_redes`) |
| `cci_jwt_chave_api_id()` / `cci_jwt_as_rede_id()` / `cci_jwt_usuario_id()` | claims de tenant/usuário |
| `cci_rede_bate(chave, as)` | a linha é da rede do token — **ignora `empresas_permitidas`** |
| `cci_empresa_liberada(cliente_id)` | `empresas_permitidas` vazio/ausente ou contém a empresa |
| `cci_pode_ver_cliente(cliente_id)` | admin, ou empresa da rede do token **e** liberada |
| `cci_tem_permissao(chave)` | admin, ou chave em `cci_permissoes` |
| `cci_admin_acesso()` / `cci_admin_ve_rede()` / `cci_acesso_ve_empresa()` | escopo de admin N1 (só aplicado em `clientes`, `chaves_api`, `as_rede`, `empresas_api`) |

Resumo dos padrões por tabela:

| Padrão | Exemplos |
|---|---|
| Admin-only | `cci_propostas`, `cci_contratos`, `cci_clausulas`, `configuracoes_ia`, `configuracoes_asaas`, `cci_contas_pagar`, `plano_contabil*`, `de_para_*` |
| Leitura pública, escrita admin | `mascaras_dre`, `grupos_dre`, `mapeamento_contas`, `grupos_fluxo_caixa`, `cci_plano_contas`, `cci_contato` (o `using(true)` também alcança anon) |
| Tenant Webposto (`A or chave_api_id = jwt`) | `cci_webposto_venda*`, `cliente_contas_bancarias`, `extratos_bancarios`, `mapeamento_empresa_contas*` |
| Tenant Autosystem (`A or as_rede_id = jwt`) | `as_rede_*`, `mapeamento_vendas_autosystem` |
| Por empresa (`cci_pode_ver_cliente`) | `bpo_contas_pagar_*`, `nf_manifestacao`, `outra_conta_pagar`, `lmc_real*`, `cliente_sangrias_*`, `cliente_conferencia_recebimentos*` |
| Por usuário | `notificacoes`, `push_inscricoes`, `cci_tarefa*` |
| Sem policy (só service_role/RPC) | `password_reset_tokens`, `cci_refresh_tokens`, `cci_tarefa_aviso` |
| ⚠ Ainda permissivo | — (máscaras por rede e a view de vendas foram fechadas na 248/249; ver §C.41 para o que resta) |

Escrita em `cci_usuarios_sistema` só via RPCs `SECURITY DEFINER` (`cci_gerir_*`), com `revoke insert, update, delete from authenticated` (migration 149).

### A.5 Regras de integridade relevantes

- XOR rede: `clientes` e `cci_usuarios_sistema` pertencem a Webposto **ou** Autosystem.
- Unicidade de status por título: `bpo_contas_pagar_status (cliente_id, titulo_chave)`.
- Carimbos e travas por trigger (o servidor não confia no front): `bpo_contas_pagar_status_carimbo` (cliente só muda `status`), `lmc_real_trava` (dia fechado é imutável), `cci_tarefa_regras` (status só avança para o funcionário), `trg_propostas_bloqueia_delete_aceita`.
- CHECKs de domínio em quase todos os campos de status/tipo (ver catálogo).
- ⚠ Algumas colunas parecem FK mas não têm constraint: `mapeamento_vendas_autosystem.mascara_id`, `chave_api_id`/`as_rede_id` em `cci_tarefa`/`cci_rotina`/`cci_acesso` (preenchidos por trigger), `lmc_real_historico.cliente_id`, `cliente_sangrias_reabertura.fechamento_id`, colunas `*_por_id`.
- ⚠ `cci_plano_contas`: defaults (`classificacao='analitica'`, `natureza='despesa'`) violam os próprios CHECKs (`'A','S'` / `'devedora','credora'`) — inserts que dependam do default falham.

### A.6 Observações para futuras alterações

1. **Toda tabela nova**: `enable row level security` + policies com os helpers; nunca `using (true) with check (true)`; nada de `grant ... to anon` em dados. Ver regras em [CLAUDE.md](../CLAUDE.md).
2. **Funções `SECURITY DEFINER`**: use `revoke execute ... from public, anon, authenticated` **e** grant explícito (o padrão correto aparece a partir das migrations 186/192/198/230). `revoke ... from public` sozinho pode não bastar no Supabase (default privileges dão EXECUTE a `anon`/`authenticated`) — ❓ confirmar com `has_function_privilege`. Sempre `set search_path`.
3. **Views**: crie com `with (security_invoker = true)` para respeitar a RLS.
4. Numere a migration com o próximo `NNN`, mantenha-a idempotente e espelhe mudanças de catálogo/seed (ex.: `cci_clausulas` é espelhada de `src/data/clausulasSeed.js`).
5. Para expor uma tabela em tempo real: `alter publication supabase_realtime add table ...` (verificando se já existe).
6. A URL do projeto está fixa nas migrations 069/089/219 e o segredo `service_role_key` do Vault é criado manualmente — um ambiente novo (staging) precisa ajustar isso.
7. Atualize este documento (Parte B) quando criar/alterar tabelas.

---

## Parte B — Catálogo de tabelas (estado final)

**Total de tabelas `public` no estado final: 110** (+ 14 tabelas criadas e depois dropadas; 1 view; 0 materialized views). Schema `storage` tem policies próprias (ver seção 19).

**Publication `supabase_realtime` (estado final, 16 tabelas):** `cci_webposto_sync_job`, `cci_webposto_sync_config` (068), `cci_webposto_sync_config_rede` (070), `cci_tarefa`, `cci_tarefa_checklist`, `cci_tarefa_evidencia`, `cci_tarefa_pedido`, `outra_conta_pagar` (211), `bpo_contas_pagar_status` (214), `nf_manifestacao`, `nf_manifestacao_produto`, `nf_manifestacao_arquivo` (218), `outra_conta_arquivo` (220), `notificacoes` (224), `cci_rotina` (228), `bpo_contas_pagar_avulsos` (244). (`cci_suporte_conversa`/`cci_suporte_mensagem` estavam publicadas desde a 066 e saíram com o DROP da 229.)

**RLS:** habilitado em todas as 110 tabelas. Três sem nenhuma policy (só service_role/definer): `password_reset_tokens`, `cci_refresh_tokens`, `cci_tarefa_aviso`.

Convenções nas tabelas de colunas: `NN` = NOT NULL; `PK`; `UQ` = unique na coluna; FK como `→ tabela(col) ON DELETE ...`; coluna "Mig" = migration que criou a coluna (alterações posteriores anotadas).

## Índice
- **1. Auth / usuários / permissões**: `cci_usuarios_sistema`, `cci_refresh_tokens`, `password_reset_tokens`, `cci_perfis_permissao`
- **2. Clientes / redes / cadastros de rede**: `chaves_api`, `empresas_api`, `as_rede`, `clientes`, `cliente_contas_bancarias`, `cliente_administradoras`, `rede_contas_intercompany`, `cliente_relatorios_bi`, `cliente_relatorios_bi_usuario`, `cci_acesso`
- **3. Webposto — cache de vendas e classificações**: `cci_webposto_venda`, `cci_webposto_venda_item`, `cci_webposto_sync_config`, `cci_webposto_sync_config_rede`, `cci_webposto_sync_job`, `cci_webposto_sync_dia` (258), `cci_webposto_sync_controle` (258), `chave_api_produto_mix`
- **4. Autosystem — classificações por rede**: `as_rede_grupo_produto`, `as_rede_conta_categoria`, `as_rede_produto_mix`, `as_rede_conta_caixa_banco`, `as_rede_conta_aplicacao`, `as_rede_categoria_prefixo`, `as_rede_conta_cartao`
- **5. DRE / Fluxo de Caixa — máscaras e mapeamentos**: `mascaras_dre`, `grupos_dre`, `mapeamento_contas`, `mapeamento_empresa_contas`, `mapeamento_manual_contas`, `mapeamento_vendas_dre`, `mapeamento_vendas_autosystem`, `mascaras_fluxo_caixa`, `grupos_fluxo_caixa`, `mapeamento_contas_fluxo`, `mapeamento_empresa_contas_fluxo`, `mapeamento_manual_contas_fluxo`, `mascara_dre_rede`, `mascara_fluxo_rede`
- **6. Exportação contábil (admin N3)**: `plano_contabil`, `plano_contabil_conta`, `plano_contabil_rede`, `de_para_mapa`, `de_para_conta_passagem`, `de_para_regra`, `historico_regra`, `de_para_exclusao`
- **7. BPO — conciliação, caixa, contas a pagar/receber, sangrias**: `extratos_bancarios`, `ofx_correlacao`, `ofx_correlacao_item`, `cliente_sangrias_fechamento`, `cliente_sangrias_reabertura`, `cliente_conferencia_recebimentos`, `cliente_conferencia_recebimentos_rascunho`, `outra_conta_pagar`, `outra_conta_arquivo`, `bpo_contas_pagar_status`, `bpo_contas_pagar_config`, `bpo_contas_pagar_avulsos`, `bpo_cp_conta_banco`, `nfse_documento`, `nfse_evento`, `nfse_sync_empresa`, `nfse_etiqueta`, `nfse_documento_etiqueta`, `bpo_cartao_catalogo`, `bpo_layout_arquivo_cartao`
- **8. NF / Manifestação**: `nf_manifestacao`, `nf_manifestacao_produto`, `nf_manifestacao_arquivo`
- **9. LMC (gerencial)**: `lmc_real`, `lmc_real_dia`, `lmc_real_historico`
- **10. Operação do cliente — pendências e pedidos de compra**: `cci_pendencias`, `cci_pendencia_resposta`, `cci_pendencia_anexo`, `cci_pendencia_visualizacao`, `cci_pedidos_compra`, `cci_pedidos_compra_item`
- **11. Comercial — propostas, contratos, landing**: `cci_servicos_oferecidos`, `cci_propostas`, `cci_proposta_itens`, `cci_proposta_aceites`, `cci_contratos`, `cci_clausulas`, `cci_config_empresa`, `cci_custo_funcionario_param`, `cci_orcamento_solicitacoes`, `cci_contato`
- **12. Tarefas / rotinas**: `cci_tarefa_setor`, `cci_rotina`, `cci_tarefa`, `cci_tarefa_checklist`, `cci_tarefa_evidencia`, `cci_tarefa_evento`, `cci_tarefa_pedido`, `cci_tarefa_aviso`
- **13. IA (Claude)**: `configuracoes_ia`, `analise_ia_relatorios`
- **14. Asaas / NFS-e / Banco Inter**: `configuracoes_asaas`, `asaas_customers`, `notas_fiscais_asaas`, `nfse_agendamentos`, `agendamentos_nf`, `cci_inter_conta`, `cci_inter_extrato`, `cci_inter_cobranca`
- **15. Financeiro interno da CCI**: `cci_plano_contas`, `cci_fornecedores`, `cci_contas_pagar`, `cci_motivos_movimentacao`, `cci_lancamentos_contabeis`
- **16. Notificações / push**: `notificacoes`, `push_inscricoes`
- **17. Misc / telemetria**: `cci_uso_portal`
- **18. Tabelas dropadas** · **19. Storage (buckets e policies)** · **20. Views** · **21. Funções auxiliares de RLS** · **22. Cron jobs** · **23. Inconsistências e pontos de atenção**

---
## 1. Auth / usuários / permissões

### `cci_usuarios_sistema`

**Propósito:** Usuários dos dois portais (admin CCI e cliente). Login custom; senha só como hash bcrypt; permissões = array de chaves.  
**Migrations:** 016, 017, 018, 033, 051, 095, 108, 129, 130, 131, 149, 224, 229, 230, 238

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 016 |  |
| `nome` | text | ✔ |  |  |  | 016 |  |
| `email` | text | ✔ |  | UQ |  | 016 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('admin', 'cliente')) | 016 |  |
| `permissoes` | text[] | ✔ | `array[]::text[]` |  |  | 016 |  |
| `status` | text | ✔ | `'ativo'` |  | CHECK (status in ('ativo', 'inativo')) | 016 |  |
| `ultimo_acesso` | timestamptz |  |  |  |  | 016 |  |
| `observacoes` | text |  |  |  |  | 016 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 016 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 016 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE SET NULL |  | 017 |  |
| `empresas_permitidas` | uuid[] |  | `null` |  |  | 018 | 💬 Array de clientes.id. Quando NULL/vazio, usuario tem acesso total as empresas da rede (chave_api_id). |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE SET NULL |  | 033 |  |
| `is_master` | boolean |  | `false` |  |  | 095 |  |
| `criado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 095 |  |
| `senha_hash` | text |  |  |  |  | 108 |  |
| `nivel_admin` | smallint |  |  |  |  | 149 |  |
| `expediente` | jsonb |  |  |  |  | 230 |  |
| `acesso_redes` | jsonb |  |  |  |  | 238 | 💬 Admin N1: redes/empresas permitidas. null = todas. {chaves_api:[], as_redes:[], empresas:[]} (migration 238) |

**Constraints de tabela:**
- `constraint chk_rede_vinculo check ( ( tipo = 'admin' and chave_api_id is null and as_rede_id is null ) or ( tipo = 'cliente' and ( (chave_api_id is not null and as_rede_id is null) or (chave_api_id is null and as_rede_id is not null) ) ) )` (033)
- `constraint chk_nivel_admin check ( (tipo = 'admin' and nivel_admin in (1,2,3)) or (tipo <> 'admin' and nivel_admin is null) ) not valid` (149)

**Índices:** `idx_cci_usuarios_email` (email) (016); `idx_cci_usuarios_tipo` (tipo) (016); `idx_cci_usuarios_status` (status) (016); `idx_cci_usuarios_chave` (chave_api_id) (017); `idx_cci_usuarios_as_rede` (as_rede_id) (033); `idx_cci_usuarios_criado_por` (criado_por) (095); `idx_cci_usuarios_is_master` (is_master) (095)

**Triggers:**
- `trg_cci_usuarios_updated` — before update for each row → `update_updated_at()` (016) — seta `updated_at = now()`
- `trg_usuario_notificar_acessos` — after update of permissoes, empresas_permitidas, nivel_admin for each row → `cci_usuario_notificar_acessos()` (224) — notifica o usuário quando permissões/empresas/nível mudam
- `trg_cci_expediente_reagendar` — after update of expediente for each row when (new.expediente is distinct from old.expediente) → `cci_expediente_reagendar_trg()` (230) — reagenda avisos das tarefas abertas do usuário quando o expediente muda

**RLS:** habilitado (129)
- `usuarios_sel`: for select using ( cci_is_admin() or id = cci_jwt_usuario_id() or (chave_api_id is not null and chave_api_id = cci_jwt_chave_api_id()) or (as_rede_id is not null and as_rede_id = cci_jwt_as_rede_id()) ) (129)

**Notas:**
- Coluna `senha` (texto puro) foi **removida na 131** (o CLAUDE.md ainda lista isso como resíduo pendente — desatualizado).
- `revoke select (senha, senha_hash) ... from authenticated` (129) + `revoke insert, update, delete ... from authenticated` (149): escrita só via RPCs SECURITY DEFINER (`cci_gerir_*`, `cci_definir_senha`, `cci_admin_definir_senha`, `cci_alterar_minha_senha`, `cci_definir_acesso_redes`, `cci_definir_expediente`).
- Índice `idx_cci_usuarios_cliente` (016) sumiu junto com a coluna `cliente_id` (dropada na 017).
- Trigger `trg_usuario_notificar_acessos` é desabilitado/reabilitado temporariamente na 229 (só durante a limpeza de permissões).

### `cci_refresh_tokens`

**Propósito:** Refresh tokens do fluxo JWT custom (só SHA-256 do token), emitidos pela Edge Function auth-login/auth-refresh.  
**Migrations:** 109

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 109 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 109 |  |
| `token_hash` | text | ✔ |  |  |  | 109 |  |
| `portal` | text | ✔ |  |  |  | 109 |  |
| `expires_at` | timestamptz | ✔ |  |  |  | 109 |  |
| `revoked_at` | timestamptz |  |  |  |  | 109 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 109 |  |
| `last_used_at` | timestamptz |  |  |  |  | 109 |  |
| `user_agent` | text |  |  |  |  | 109 |  |

**Índices:** `idx_cci_refresh_tokens_hash` (token_hash) (109); `idx_cci_refresh_tokens_usuario` (usuario_id) (109)

**RLS:** habilitado (109)
- (sem policies → acesso só via service_role / funções SECURITY DEFINER)

**Notas:**
- RLS ligado e **sem policies** + `revoke all from anon, authenticated` (109): só service_role.

### `password_reset_tokens`

**Propósito:** Tokens de redefinição de senha (TTL curto) — usados pelas Edge Functions auth-reset / primeiro acesso.  
**Migrations:** 042, 129

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 042 |  |
| `token` | text | ✔ |  | UQ |  | 042 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 042 |  |
| `expires_at` | timestamptz | ✔ |  |  |  | 042 |  |
| `consumed_at` | timestamptz |  |  |  |  | 042 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 042 |  |

**Índices:** `idx_prt_token` (token) (042); `idx_prt_usuario` (usuario_id) (042); `idx_prt_expires` (expires_at) (042)

**RLS:** habilitado (129)
- (sem policies → acesso só via service_role / funções SECURITY DEFINER)

**Notas:**
- RLS ligado e **sem policies** + `revoke all from anon, authenticated` (129): só service_role (Edge Functions).

### `cci_perfis_permissao`

**Propósito:** Perfis-modelo (Gerente, Financeiro...) que só pré-marcam permissões na tela de usuário.  
**Migrations:** 235

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 235 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('admin', 'cliente')) | 235 |  |
| `nome` | text | ✔ |  |  | CHECK (length(trim(nome)) between 2 and 60) | 235 |  |
| `descricao` | text |  |  |  | CHECK (descricao is null or length(descricao) <= 300) | 235 |  |
| `permissoes` | text[] | ✔ | `'{}'` |  |  | 235 |  |
| `ordem` | int | ✔ | `0` |  |  | 235 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 235 |  |
| `criado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 235 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 235 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 235 |  |

**Constraints de tabela:**
- `unique (tipo, nome)` (235)

**RLS:** habilitado (235)
- `perfis_sel`: for select to authenticated using (cci_is_admin() or (tipo = 'cliente' and ativo)) (235)
- `perfis_ins`: for insert to authenticated with check (cci_is_admin() and coalesce(cci_nivel_admin(), 1) >= 2) (235)
- `perfis_upd`: for update to authenticated using (cci_is_admin() and coalesce(cci_nivel_admin(), 1) >= 2) with check (cci_is_admin() and coalesce(cci_nivel_admin(), 1) >= 2) (235)
- `perfis_del`: for delete to authenticated using (cci_is_admin() and coalesce(cci_nivel_admin(), 1) >= 2) (235)

---
## 2. Clientes / redes / cadastros de rede

### `chaves_api`

**Propósito:** Rede Webposto: chave da API Quality (segredo) + URL base. É o "rede_id" Webposto (chave_api_id).  
**Migrations:** 003, 126, 200, 238, 283

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 003 |  |
| `nome` | text | ✔ |  |  |  | 003 |  |
| `provedor` | text | ✔ | `'quality'` |  |  | 003 |  |
| `chave` | text | ✔ |  |  |  | 003 |  |
| `url_base` | text | ✔ | `'https://web.qualityautomacao.com.br/INTEGRACAO'` |  |  | 003 |  |
| `ativo` | boolean |  | `true` |  |  | 003 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 003 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 003 |  |
| `excluida_em` | timestamptz |  |  |  |  | 200 |  |
| `modo_quality` | text | ✔ | `'direto'` |  | `in ('direto','repassador1','repassador2','automatico')` | 283 | Caminho das consultas à Quality (D48) |

**Triggers:**
- `trg_chaves_api_updated` — before update for each row → `update_updated_at()` (003) — seta `updated_at = now()`

**RLS:** habilitado (126)
- `chaves_api_sel`: for select using ( (cci_is_admin() and cci_admin_ve_rede(id, null)) or id = cci_jwt_chave_api_id()) (238)
- `chaves_api_ins`: for insert with check (cci_is_admin()) (238)
- `chaves_api_upd`: for update using (cci_is_admin() and cci_admin_ve_rede(id, null)) with check (cci_is_admin()) (238)
- `chaves_api_del`: for delete using (cci_is_admin() and cci_admin_ve_rede(id, null)) (238)

**Notas:**
- `revoke all ... from anon` (126). `chave` é segredo do vendor (Quality). `excluida_em` = soft delete; o cron `cci-purgar-redes-excluidas` (200) purga o cache de vendas e a rede.

### `quality_uso`

**Propósito:** contadores de uso da API Quality pelo Portal CCI (D49). Não guarda chave nem parâmetros.  
**Migrations:** 284

- Única por `(minuto, chave_api_id, origem, caminho, ip, fonte)`; contadores `consultas`, `recusadas` (403), `erros`; `ultimo_erro` até 200 caracteres. `chave_api_id` → chaves_api ON DELETE CASCADE.
- `fonte`: `fixo` (repassador), `medido` (Edge), `recusado` (IP citado no 403), `amostra` (sondagem, consultas = 0) ou vazio (tela no modo direto, IP não informado).
- **RLS:** SELECT só de admin com acesso à rede. Escrita só pela RPC `quality_uso_registrar(jsonb)` (cliente grava apenas a própria rede). Leitura agregada: `quality_uso_relatorio(de, ate, rede)`, SECURITY INVOKER.
- `quality_uso_serie(grao, rede)`: série do gráfico (60 minutos, 24 horas, 30 dias, 12 semanas, 12 meses) no horário de Brasília, com zeros; SECURITY INVOKER.
- Cron `quality_uso_limpar` (06:25 UTC): apaga o que passa de 30 dias.

### `quality_uso_dia`

**Propósito:** total diário da `quality_uso` (dia de Brasília × rede × origem × caminho), sem IP e sem prazo de guarda. Somado pela mesma RPC de registro.  
**Migrations:** 284

- **RLS:** SELECT só de admin com acesso à rede; sem escrita direta.

### `empresas_api`

**Propósito:** Cache das empresas (filiais) importadas da API Quality por chave_api.  
**Migrations:** 003, 117, 238

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 003 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 003 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 003 |  |
| `cnpj` | text |  |  |  |  | 003 |  |
| `razao` | text |  |  |  |  | 003 |  |
| `fantasia` | text |  |  |  |  | 003 |  |
| `cidade` | text |  |  |  |  | 003 |  |
| `estado` | text |  |  |  |  | 003 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 003 |  |

**Constraints de tabela:**
- `unique(chave_api_id, empresa_codigo)` (003)

**Índices:** `idx_empresas_api_chave` (chave_api_id) (003)

**RLS:** habilitado (117)
- `empresas_api_sel`: for select using ( (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null)) or chave_api_id = cci_jwt_chave_api_id()) (238)
- `empresas_api_ins`: for insert with check (cci_is_admin()) (238)
- `empresas_api_upd`: for update using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null)) with check (cci_is_admin()) (238)
- `empresas_api_del`: for delete using (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null)) (238)

### `as_rede`

**Propósito:** Rede Autosystem: credenciais criptografadas (*_enc, chave no Vault) do Postgres remoto do cliente (TCP ou HTTPS/tunnel).  
**Migrations:** 030, 031, 052, 096, 127, 174, 238

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 030 |  |
| `nome` | text | ✔ |  |  |  | 030 |  |
| `slug` | text | ✔ |  | UQ |  | 030 |  |
| `conexao_senha_enc` | text |  |  |  |  | 030 |  |
| `ativo` | boolean |  | `true` |  |  | 030 |  |
| `observacoes` | text |  |  |  |  | 030 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 030 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 030 |  |
| `conexao_ip_enc` | text |  |  |  |  | 031 |  |
| `conexao_porta_enc` | text |  |  |  |  | 031 |  |
| `conexao_banco_enc` | text |  |  |  |  | 031 |  |
| `conexao_usuario_enc` | text |  |  |  |  | 031 |  |
| `exibir_dre` | boolean | ✔ | `false` |  |  | 052 |  |
| `exibir_fluxo_caixa` | boolean | ✔ | `false` |  |  | 052 |  |
| `tipo_conexao` | text |  | `'tcp'` |  | CHECK (tipo_conexao in ('tcp', 'https')) | 096 |  |
| `conexao_https_url_enc` | text |  |  |  |  | 096 |  |
| `conexao_https_token_enc` | text |  |  |  |  | 096 |  |
| `usa_visor360` | boolean | ✔ | `false` |  |  | 174 |  |

**Índices:** `idx_as_rede_slug` (slug) (031); `idx_as_rede_ativo` (ativo) (031)

**Triggers:**
- `trg_as_rede_updated` — before update for each row → `update_updated_at()` (031 via DO) — seta `updated_at = now()`

**RLS:** habilitado (127)
- `as_rede_sel`: for select using ( (cci_is_admin() and cci_admin_ve_rede(null, id)) or id = cci_jwt_as_rede_id()) (238)
- `as_rede_ins`: for insert with check (cci_is_admin()) (238)
- `as_rede_upd`: for update using (cci_is_admin() and cci_admin_ve_rede(null, id)) with check (cci_is_admin()) (238)
- `as_rede_del`: for delete using (cci_is_admin() and cci_admin_ve_rede(null, id)) (238)

**Notas:**
- Colunas em texto puro `conexao_ip/porta/banco/usuario` existiram na 030 e foram migradas para `*_enc` e dropadas na 031. Leitura/escrita das credenciais só via RPCs `as_rede_get_credenciais`/`as_rede_set_credenciais`/`as_rede_create_full`/`as_rede_get_https_token` (SECURITY DEFINER; chave de criptografia no Vault). `revoke all ... from anon` (127).

### `clientes`

**Propósito:** Empresas atendidas pela CCI (cada posto/filial). Vinculada a uma rede Webposto (chave_api_id+empresa_codigo) ou Autosystem (as_rede_id).  
**Migrations:** 005, 025, 032, 119, 150, 161, 171, 174, 176, 238

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 005 |  |
| `nome` | text | ✔ |  |  |  | 005 |  |
| `razao_social` | text |  |  |  |  | 005 |  |
| `cnpj` | text |  |  |  |  | 005 |  |
| `inscricao_estadual` | text |  |  |  |  | 005 |  |
| `inscricao_municipal` | text |  |  |  |  | 005 |  |
| `regime_tributario` | text |  |  |  |  | 005 |  |
| `segmento` | text |  |  |  |  | 005 |  |
| `status` | text | ✔ | `'ativo'` |  | CHECK (status in ('ativo', 'inativo')) | 005 |  |
| `contato_nome` | text |  |  |  |  | 005 |  |
| `contato_email` | text |  |  |  |  | 005 |  |
| `contato_telefone` | text |  |  |  |  | 005 |  |
| `endereco` | text |  |  |  |  | 005 |  |
| `numero` | text |  |  |  |  | 005 |  |
| `complemento` | text |  |  |  |  | 005 |  |
| `bairro` | text |  |  |  |  | 005 |  |
| `cidade` | text |  |  |  |  | 005 |  |
| `estado` | text |  |  |  |  | 005 |  |
| `cep` | text |  |  |  |  | 005 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE SET NULL |  | 005 |  |
| `empresa_codigo` | integer |  |  |  |  | 005 |  |
| `empresa_api_id` | uuid |  |  | → empresas_api(id) ON DELETE SET NULL |  | 005 |  |
| `usa_webposto` | boolean |  | `false` |  |  | 005 |  |
| `observacoes` | text |  |  |  |  | 005 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 005 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 005 |  |
| `exibir_dre` | boolean | ✔ | `false` |  |  | 025 |  |
| `exibir_fluxo_caixa` | boolean | ✔ | `false` |  |  | 025 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE SET NULL |  | 032 |  |
| `apelido` | text |  |  |  |  | 150 |  |
| `representante_nome` | text |  |  |  |  | 161 | 💬 Representante legal que assina o contrato (contratante) |
| `representante_cpf` | text |  |  |  |  | 161 | 💬 CPF do representante legal do contratante |
| `representante_cargo` | text |  |  |  |  | 161 | 💬 Cargo do representante legal do contratante |
| `representante_email` | text |  |  |  |  | 161 |  |
| `ordem_exibicao` | int |  |  |  |  | 171 |  |
| `usa_visor360` | boolean | ✔ | `false` |  |  | 174 |  |
| `categoria_empresa` | text |  |  |  |  | 176 |  |

**Constraints de tabela:**
- `constraint clientes_categoria_empresa_check check (categoria_empresa is null or categoria_empresa in ('posto', 'conveniencia', 'outros', 'unificado'))` (176)

**Índices:** `idx_clientes_cnpj` (cnpj) (005); `idx_clientes_status` (status) (005); `idx_clientes_chave_api` (chave_api_id) (005); `idx_clientes_empresa_codigo` (empresa_codigo) (005); `idx_clientes_as_rede` (as_rede_id) (032)

**Triggers:**
- `trg_clientes_updated` — before update for each row → `update_updated_at()` (005) — seta `updated_at = now()`

**RLS:** habilitado (119)
- `clientes_sel`: for select using ( (cci_is_admin() and cci_acesso_ve_empresa((select cci_admin_acesso()), id, chave_api_id, as_rede_id)) or cci_rede_bate(chave_api_id, as_rede_id)) (238)
- `clientes_ins`: for insert with check (cci_is_admin()) (238)
- `clientes_upd`: for update using (cci_is_admin() and cci_acesso_ve_empresa((select cci_admin_acesso()), id, chave_api_id, as_rede_id)) with check (cci_is_admin()) (238)
- `clientes_del`: for delete using (cci_is_admin() and cci_acesso_ve_empresa((select cci_admin_acesso()), id, chave_api_id, as_rede_id)) (238)

### `cliente_contas_bancarias`

**Propósito:** Classificação local das contas (CONTA da Quality) por REDE Webposto: bancária/aplicação/caixa/recebimento/outras; flag para sangrias. (Nome legado "cliente_": desde 020 é por chave_api_id.)  
**Migrations:** 019, 020, 023, 057, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 019 |  |
| `conta_codigo` | integer | ✔ |  |  |  | 019 |  |
| `descricao` | text |  |  |  |  | 019 |  |
| `tipo` | text | ✔ | `'bancaria'` |  |  | 019 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 019 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 019 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 019 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 020 |  |
| `usar_em_sangrias` | boolean | ✔ | `false` |  |  | 057 |  |

**Constraints de tabela:**
- `constraint cliente_contas_bancarias_chave_conta_key unique (chave_api_id, conta_codigo)` (020)
- `constraint cliente_contas_bancarias_tipo_check check (tipo in ('bancaria', 'aplicacao', 'caixa', 'recebimento', 'outras'))` (023)

**Índices:** `idx_cli_contas_tipo` (tipo) (019); `idx_rede_contas_chave` (chave_api_id) (020); `idx_cli_contas_sangrias` (chave_api_id) where usar_em_sangrias = true (057)

**Triggers:**
- `trg_cli_contas_updated` — before update for each row → `update_updated_at()` (019) — seta `updated_at = now()`

**RLS:** habilitado (117)
- `contas_bancarias_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `contas_bancarias_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

**Notas:**
- 020 trocou o vínculo de `cliente_id` para `chave_api_id` (conta é da rede). 023 acrescentou `recebimento` ao check de tipo; 027 ("remover_tipo_recebimento") não altera o schema (inferido: só dados).

### `cliente_administradoras`

**Propósito:** Administradoras de cartão (endpoint ADMINISTRADORA da Quality) por rede Webposto: flag frota + adquirente/bandeira/modalidade.  
**Migrations:** 104, 113, 203

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 104 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 104 |  |
| `administradora_codigo` | integer | ✔ |  |  |  | 104 |  |
| `descricao` | text |  |  |  |  | 104 |  |
| `frota` | boolean | ✔ | `false` |  |  | 104 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 104 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 104 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 104 |  |
| `adquirente` | text |  |  |  |  | 203 |  |
| `bandeira` | text |  |  |  |  | 203 |  |
| `modalidade` | text |  |  |  |  | 203 |  |

**Constraints de tabela:**
- `unique (chave_api_id, administradora_codigo)` (104)

**Índices:** `idx_cliente_administradoras_rede` (chave_api_id) (104)

**Triggers:**
- `trg_cliente_administradoras_updated` — before update for each row → `update_updated_at()` (104) — seta `updated_at = now()`

**RLS:** habilitado (113)
- `administradoras_admin_ou_rede`: for all using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) with check (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (113)

### `rede_contas_intercompany`

**Propósito:** Contas usadas em transferências entre filiais de uma rede (Webposto ou Autosystem) — tratadas como intercompany nos relatórios.  
**Migrations:** 231

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 231 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 231 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 231 |  |
| `codigo` | text | ✔ |  |  | CHECK (char_length(trim(codigo)) > 0) | 231 |  |
| `descricao` | text |  |  |  |  | 231 |  |
| `criado_por` | text |  |  |  |  | 231 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 231 |  |

**Constraints de tabela:**
- `check (num_nonnulls(chave_api_id, as_rede_id) = 1)` (231)

**Índices:** `rede_contas_ic_wp_uq` UNIQUE (chave_api_id, codigo) where chave_api_id is not null (231); `rede_contas_ic_as_uq` UNIQUE (as_rede_id, codigo) where as_rede_id is not null (231)

**RLS:** habilitado (231)
- `rede_contas_ic_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (231)

### `cliente_relatorios_bi`

**Propósito:** Relatórios Power BI (link público embutido via iframe) cadastrados por rede/empresa.  
**Migrations:** 028, 041, 122, 145

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 028 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 028 | NOT NULL removido (041) |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 028 |  |
| `nome` | text | ✔ |  |  |  | 028 |  |
| `descricao` | text |  |  |  |  | 028 |  |
| `link_publico` | text | ✔ |  |  |  | 028 |  |
| `ordem` | int | ✔ | `0` |  |  | 028 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 028 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 028 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 028 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 041 |  |

**Constraints de tabela:**
- `constraint chk_rel_bi_rede check ( (chave_api_id is not null and as_rede_id is null) or (chave_api_id is null and as_rede_id is not null) )` (041)

**Índices:** `idx_rel_bi_rede` (chave_api_id) (028); `idx_rel_bi_cliente` (cliente_id) (028); `idx_rel_bi_ativo` (ativo) (028); `idx_rel_bi_as_rede` (as_rede_id) (041)

**Triggers:**
- `trg_rel_bi_updated` — before update for each row → `update_updated_at()` (028) — seta `updated_at = now()`

**RLS:** habilitado (122)
- `rel_bi_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (122)
- `rel_bi_sel`: for select using ( cci_is_admin() or (cci_rede_bate(chave_api_id, as_rede_id) and cci_pode_ver_relatorio_bi(id)) ) (145)

**Notas:**
- 041: `chave_api_id` passou a nullable + XOR com `as_rede_id`.

### `cliente_relatorios_bi_usuario`

**Propósito:** Restrição opcional de relatório BI por usuário (sem linhas = todos da rede veem).  
**Migrations:** 041, 122

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `relatorio_id` | uuid | ✔ |  | → cliente_relatorios_bi(id) ON DELETE CASCADE |  | 041 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 041 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 041 |  |

**Constraints de tabela:**
- `primary key (relatorio_id, usuario_id)` (041)

**Índices:** `idx_rel_bi_user_rel` (relatorio_id) (041); `idx_rel_bi_user_usr` (usuario_id) (041)

**RLS:** habilitado (122)
- `rel_bi_usuario_sel`: for select using (cci_is_admin() or usuario_id = cci_jwt_usuario_id()) (122)
- `rel_bi_usuario_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (122)

### `cci_acesso`

**Propósito:** Cofre de acessos (login/senha/contrassenha) de adquirentes e outras plataformas do cliente, por empresa ou rede.  
**Migrations:** 197

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 197 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 197 |  |
| `chave_api_id` | uuid |  |  |  |  | 197 |  |
| `as_rede_id` | uuid |  |  |  |  | 197 |  |
| `plataforma` | text | ✔ |  |  | CHECK (char_length(trim(plataforma)) between 2 and 120) | 197 |  |
| `categoria` | text | ✔ | `'adquirente'` |  | CHECK (categoria in ('adquirente', 'banco', 'sistema', 'fornecedor', 'governo', 'outro')) | 197 |  |
| `url` | text |  |  |  |  | 197 |  |
| `login` | text |  |  |  |  | 197 |  |
| `senha` | text |  |  |  |  | 197 |  |
| `contrassenha` | text |  |  |  |  | 197 |  |
| `observacao` | text |  |  |  |  | 197 |  |
| `atualizado_por_nome` | text |  |  |  |  | 197 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 197 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 197 |  |

**Constraints de tabela:**
- `constraint cci_acesso_rede_chk check (num_nonnulls(chave_api_id, as_rede_id) = 1)` (197)

**Índices:** `ix_cci_acesso_cliente` (cliente_id) (197); `ix_cci_acesso_rede` (chave_api_id, as_rede_id) (197)

**Triggers:**
- `trg_cci_acesso_tenant` — before insert or update for each row → `cci_acesso_tenant()` (197) — copia rede do cliente, trim de plataforma, carimba autor/updated_at

**RLS:** habilitado (197)
- `cci_acesso_sel`: for select using (cci_acesso_visivel(cliente_id, chave_api_id, as_rede_id)) (197)
- `cci_acesso_ins`: for insert with check (cci_acesso_visivel(cliente_id, chave_api_id, as_rede_id)) (197)
- `cci_acesso_upd`: for update using (cci_acesso_visivel(cliente_id, chave_api_id, as_rede_id)) with check (cci_acesso_visivel(cliente_id, chave_api_id, as_rede_id)) (197)
- `cci_acesso_del`: for delete using (cci_is_admin()) (197)

**Notas:**
- Senhas de terceiros em **texto puro** (decisão de negócio documentada na 197), protegidas só por RLS + permissão `acessos`. `chave_api_id`/`as_rede_id` preenchidos pelo trigger a partir do cliente quando cliente_id não é null.

---
## 3. Webposto — cache de vendas e classificações

### `cci_webposto_venda`

**Propósito:** Cache (espelho) das vendas da API Quality (VENDA), por rede+empresa+venda; payload bruto em raw.  
**Migrations:** 068, 073, 117, 139

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 068 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 068 |  |
| `venda_codigo` | bigint | ✔ |  |  |  | 068 |  |
| `data` | date | ✔ |  |  |  | 068 |  |
| `cancelada` | char(1) | ✔ | `'N'` |  | CHECK (cancelada in ('N','S')) | 068 |  |
| `raw` | jsonb | ✔ |  |  |  | 068 |  |
| `atualizada_em` | timestamptz | ✔ | `now()` |  |  | 068 |  |

**Constraints de tabela:**
- `primary key (chave_api_id, empresa_codigo, venda_codigo)` (068)

**Índices:** `idx_webposto_venda_periodo` (chave_api_id, empresa_codigo, data) (068); `idx_webposto_venda_validas` (chave_api_id, empresa_codigo, venda_codigo) WHERE cancelada = 'N' (073); `idx_webposto_venda_cancelada_s` (chave_api_id, empresa_codigo, venda_codigo) WHERE cancelada = 'S' (139)

**RLS:** habilitado (117)
- `webposto_venda_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `webposto_venda_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

### `cci_webposto_venda_item`

**Propósito:** Cache dos itens de venda (VENDA_ITEM) — base dos RPCs de resumo/evolução/comercial.  
**Migrations:** 068, 117, 139, 140

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  |  |  | 068 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 068 |  |
| `venda_codigo` | bigint | ✔ |  |  |  | 068 |  |
| `item_sequencia` | integer | ✔ |  |  |  | 068 |  |
| `produto_codigo` | bigint |  |  |  |  | 068 |  |
| `data` | date | ✔ |  |  |  | 068 |  |
| `quantidade` | numeric(14, 4) |  |  |  |  | 068 |  |
| `total_venda` | numeric(14, 4) |  |  |  |  | 068 |  |
| `total_custo` | numeric(14, 4) |  |  |  |  | 068 |  |
| `total_desconto` | numeric(14, 4) |  |  |  |  | 068 |  |
| `total_acrescimo` | numeric(14, 4) |  |  |  |  | 068 |  |
| `icms_valor` | numeric(14, 4) |  |  |  |  | 068 |  |
| `valor_pis` | numeric(14, 4) |  |  |  |  | 068 |  |
| `valor_cofins` | numeric(14, 4) |  |  |  |  | 068 |  |
| `valor_cbs` | numeric(14, 4) |  |  |  |  | 068 |  |
| `valor_ibs` | numeric(14, 4) |  |  |  |  | 068 |  |
| `raw` | jsonb | ✔ |  |  |  | 068 |  |
| `atualizada_em` | timestamptz | ✔ | `now()` |  |  | 068 |  |

**Constraints de tabela:**
- `primary key (chave_api_id, empresa_codigo, venda_codigo, item_sequencia)` (068)
- `foreign key (chave_api_id, empresa_codigo, venda_codigo) references cci_webposto_venda(chave_api_id, empresa_codigo, venda_codigo) on delete cascade` (068)

**Índices:** `idx_webposto_venda_item_periodo` (chave_api_id, empresa_codigo, data, produto_codigo) (068); `idx_webposto_venda_item_resumo` (chave_api_id, empresa_codigo, data) INCLUDE (venda_codigo, produto_codigo, quantidade, total_venda, total_custo, total_acrescimo, total_desconto) (140)

**RLS:** habilitado (117)
- `webposto_venda_item_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `webposto_venda_item_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

**Notas:**
- `chave_api_id` não tem FK direta para chaves_api; integridade via FK composta para cci_webposto_venda (on delete cascade).

### `cci_webposto_sync_config`

**Propósito:** Estado de sincronização do cache por empresa (rede+empresa_codigo).  
**Migrations:** 068, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 068 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 068 |  |
| `ativo` | boolean | ✔ | `false` |  |  | 068 |  |
| `ultima_sync_em` | timestamptz |  |  |  |  | 068 |  |
| `ultima_data_sync` | date |  |  |  |  | 068 |  |
| `status` | text | ✔ | `'pendente'` |  | CHECK (status in ('pendente','em_progresso','ok','erro')) | 068 |  |
| `erro_mensagem` | text |  |  |  |  | 068 |  |

**Constraints de tabela:**
- `primary key (chave_api_id, empresa_codigo)` (068)

**RLS:** habilitado (117)
- `webposto_sync_config_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `webposto_sync_config_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)
**Realtime:** publicada em `supabase_realtime` (068)

### `cci_webposto_sync_config_rede`

**Propósito:** Estado/ativação de sincronização por rede inteira (chave_api) — controlado pela UI e pelo cron.  
**Migrations:** 070, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  | PK → chaves_api(id) ON DELETE CASCADE |  | 070 |  |
| `ativo` | boolean | ✔ | `false` |  |  | 070 |  |
| `ultima_sync_em` | timestamptz |  |  |  |  | 070 |  |
| `status` | text | ✔ | `'pendente'` |  | CHECK (status in ('pendente','em_progresso','ok','erro','parcial')) | 070 |  |
| `erro_mensagem` | text |  |  |  |  | 070 |  |

**RLS:** habilitado (117)
- `webposto_sync_config_rede_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `webposto_sync_config_rede_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)
**Realtime:** publicada em `supabase_realtime` (070)

### `cci_webposto_sync_job`

**Propósito:** Fila/log de jobs de sincronização (backfill, cron diário, manual, reparo) executados pelas Edge Functions webposto-sync-*. Desde a 258 a fila é do servidor: o job é criado em `aguardando` e o tick `cci_webposto_sync_tick()` (pg_cron, 1/min) despacha no máx. 3 ao mesmo tempo; o worker processa um dia por vez e guarda o próximo dia em `cursor_data` (retomada).  
**Migrations:** 068, 117, 258

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 068 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 068 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 068 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('backfill_mensal','cron_diario','manual','ad_hoc','reparo')) | 068, 258 | 'reparo' = criado pela verificação de dias incompletos |
| `data_de` | date | ✔ |  |  |  | 068 |  |
| `data_ate` | date | ✔ |  |  |  | 068 |  |
| `status` | text | ✔ | `'aguardando'` |  | CHECK (status in ('aguardando','rodando','ok','erro')) | 068 |  |
| `vendas_inseridas` | integer | ✔ | `0` |  |  | 068 |  |
| `itens_inseridos` | integer | ✔ | `0` |  |  | 068 |  |
| `vendas_atualizadas` | integer | ✔ | `0` |  |  | 068 |  |
| `vendas_canceladas_marcadas` | integer | ✔ | `0` |  |  | 068 |  |
| `iniciado_em` | timestamptz |  |  |  |  | 068 |  |
| `concluido_em` | timestamptz |  |  |  |  | 068 |  |
| `erro_mensagem` | text |  |  |  |  | 068 |  |
| `disparado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 068 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 068 |  |
| `cursor_data` | date |  |  |  |  | 258 | próximo dia a processar (retomada) |
| `tentativas` | integer | ✔ | `0` |  |  | 258 | quedas/erros; na 3ª vira `erro` |
| `dias_total` | integer |  |  |  |  | 258 |  |
| `dias_feitos` | integer | ✔ | `0` |  |  | 258 |  |
| `ultimo_progresso_em` | timestamptz |  |  |  |  | 258 | sem progresso há 5 min ⇒ o tick devolve à fila |

**Índices:** `idx_webposto_sync_job_empresa` (chave_api_id, empresa_codigo, criado_em desc) (068); `idx_webposto_sync_job_status` (status, criado_em desc) (068); `idx_cci_webposto_sync_job_fila` (status, criado_em) parcial em `aguardando`/`rodando` (258)

**RLS:** habilitado (117)
- `webposto_sync_job_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `webposto_sync_job_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)
**Realtime:** publicada em `supabase_realtime` (068)

### `cci_webposto_sync_dia`

**Propósito:** 1 linha por (rede, empresa, dia) do cache de vendas Webposto. `ok` só depois que as vendas **e os itens** do dia foram gravados; o worker marca `incompleto` ao começar o dia, então um worker derrubado deixa o dia para reparo. A verificação (`cci_webposto_sync_verificar`) também rebaixa para `incompleto` os dias com mais vendas sem item no cache do que a Quality devolveu.
**Migrations:** 258

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  | PK; → chaves_api(id) ON DELETE CASCADE |  | 258 |  |
| `empresa_codigo` | integer | ✔ |  | PK |  | 258 |  |
| `data` | date | ✔ |  | PK |  | 258 |  |
| `status` | text | ✔ | `'incompleto'` |  | CHECK (status in ('ok','incompleto')) | 258 |  |
| `vendas` | integer |  |  |  |  | 258 |  |
| `itens` | integer |  |  |  |  | 258 |  |
| `vendas_sem_itens` | integer |  |  |  |  | 258 | sem item já na Quality (legítimas) |
| `job_id` | uuid |  |  |  |  | 258 |  |
| `sincronizado_em` | timestamptz |  |  |  |  | 258 |  |
| `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 258 |  |

**Índices:** `idx_cci_webposto_sync_dia_status` (status, data) (258)

**RLS:** habilitado (258) — `webposto_sync_dia_admin`: for all using/with check (cci_is_admin()). Anon sem acesso.

### `cci_webposto_sync_controle`

**Propósito:** linha única (`id = 1`) com o pedido de verificação de dias incompletos (`verificar_solicitado_em`, `verificar_dias`) e o resultado da última (`verificado_em`, `ultimo_resultado` jsonb). A verificação é pesada e só roda dentro do tick do pg_cron (sem o `statement_timeout` de 8s do PostgREST); orquestrador e tela só pedem via `cci_webposto_sync_solicitar_verificacao(dias)`.
**Migrations:** 258. **RLS:** select só admin; escrita só pelas funções `SECURITY DEFINER`.

**Funções (258):** `cci_webposto_sync_tick(p_verificar)` (órfãos → verificação pedida → despacho via pg_net, máx. 3 → status da rede; admin, service_role ou pg_cron), `cci_webposto_sync_verificar(dias)` (só service_role/postgres), `cci_webposto_sync_solicitar_verificacao(dias)` (admin/service_role), `cci_webposto_sync_pode()` (helper). **pg_cron:** `webposto_sync_tick` a cada minuto.

### `cci_cartao_liquidado_dia`

**Propósito:** cartões **liquidados** por (rede, empresa, dia, cartão) para o Painel de cartões da Consultoria. Cartão = administradora (Webposto, `CARTAO_REMESSA` pela data de pagamento) ou conta de cartão (Autosystem, baixas do movto). O tipo (crédito/débito…) não é gravado — sai da modalidade cadastrada na leitura.
**Migrations:** 259

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | bigint | ✔ | identity | PK |  | 259 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE | XOR com as_rede_id | 259 | Webposto |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE | XOR com chave_api_id | 259 | Autosystem |
| `empresa_codigo` | integer | ✔ |  |  |  | 259 |  |
| `data` | date | ✔ |  |  |  | 259 | pagamento/baixa |
| `cartao` | text | ✔ |  |  |  | 259 | administradoraCodigo ou conta |
| `cartao_nome` | text |  |  |  |  | 259 |  |
| `bruto`, `taxa`, `liquido`, `ajuste` | numeric(14,2) | ✔ | `0` |  |  | 259 |  |
| `qtd` | integer | ✔ | `0` |  |  | 259 |  |
| `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 259 |  |

**Índices:** `uq_cci_cartao_liquidado_dia` único (coalesce(chave_api_id, as_rede_id), empresa_codigo, data, cartao); `idx_cci_cartao_liquidado_dia_rede_data` (coalesce(chave_api_id, as_rede_id), data) (259)

**RLS:** habilitado (259) — `cartao_liquidado_dia_sel`: select using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id)); escrita só service_role (Edge `cartoes-sync-liquidados`, que apaga e regrava o intervalo). Anon sem acesso.

### `cci_cartao_liquidado_mes`

**Propósito:** meses já importados por (rede, empresa), inclusive os sem movimento — o painel importa o que falta dos 12 meses.
**Migrations:** 259. Colunas: `id`, `chave_api_id`/`as_rede_id` (XOR, FKs com cascade), `empresa_codigo`, `mes` (date, dia 1), `importado_em`, `linhas`. Único: (coalesce(chave_api_id, as_rede_id), empresa_codigo, mes). **RLS:** igual à de `cci_cartao_liquidado_dia`.

**Funções (259):** `cci_cartao_painel_liquidados(p_chave_api_id, p_as_rede_id, p_empresas, p_mes)` (SECURITY INVOKER, jsonb com `dias` do mês por dia×cartão, `meses` dos 12 meses por mês×cartão e `importados`; authenticated), `cci_cartao_sync_noturno()` (pg_net → `cartoes-sync-liquidados` por rede já importada, últimos 45 dias; só postgres). **pg_cron:** `cartoes_liquidados_noturno` 04:30 UTC. Catálogo `bpo_cartao_catalogo` ganhou as modalidades "Carteira digital" e "PIX".

### `chave_api_produto_mix`

**Propósito:** Classificação de produtos (aditivada/comum) por rede Webposto para cálculo do MIX de gasolina.  
**Migrations:** 045, 120

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 045 |  |
| `produto_codigo` | bigint | ✔ |  |  |  | 045 |  |
| `produto_nome` | text |  |  |  |  | 045 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('aditivada', 'comum')) | 045 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 045 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 045 |  |

**Constraints de tabela:**
- `primary key (chave_api_id, produto_codigo)` (045)

**Índices:** `chave_api_produto_mix_chave_idx` (chave_api_id) (045)

**RLS:** habilitado (120)
- `produto_mix_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (120)
- `produto_mix_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

---
## 4. Autosystem — classificações por rede

### `as_rede_grupo_produto`

**Propósito:** Espelho de grupo_produto do Autosystem com categoria interna (combustivel/automotivos/conveniencia/servicos/outros).  
**Migrations:** 034, 035, 036, 114, 175

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 034 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 034 |  |
| `codigo` | bigint |  |  |  |  | 034 | tipo era integer (036) |
| `grid` | bigint |  |  |  |  | 034 | tipo era integer (036) |
| `nome` | text | ✔ |  |  |  | 034 |  |
| `categoria` | text | ✔ |  |  |  | 034 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 034 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 034 |  |

**Constraints de tabela:**
- `unique (as_rede_id, codigo)` (034)
- `constraint as_rede_grupo_produto_categoria_check check (categoria in ('combustivel', 'automotivos', 'conveniencia', 'servicos', 'outros'))` (175)

**Índices:** `idx_as_rede_grupo_produto_rede` (as_rede_id) (034); `idx_as_rede_grupo_produto_categoria` (as_rede_id, categoria) (034)

**Triggers:**
- `trg_as_rede_grupo_produto_updated` — before update for each row → `update_updated_at()` (034 via DO) — seta `updated_at = now()`

**RLS:** habilitado (114)
- `grupo_produto_admin_ou_rede`: for all using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) with check (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (114)

### `as_rede_conta_categoria`

**Propósito:** Contas do plano Autosystem categorizadas por forma de recebimento (dinheiro, cartão/pix, cheque, a prazo, sobra/falta...).  
**Migrations:** 037, 038, 039, 118

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 037 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 037 |  |
| `codigo` | text | ✔ |  |  |  | 037 |  |
| `nome` | text | ✔ |  |  |  | 037 |  |
| `categoria` | text | ✔ |  |  |  | 037 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 037 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 037 |  |

**Constraints de tabela:**
- `unique (as_rede_id, codigo)` (037)
- `constraint as_rede_conta_categoria_categoria_check check (categoria in ( 'dinheiro', 'cartao_pix', 'cheque', 'a_prazo', 'sobra_caixa', 'falta_caixa', 'outros' ))` (039)

**Índices:** `idx_as_rede_conta_categoria_rede` (as_rede_id) (037); `idx_as_rede_conta_categoria_categoria` (as_rede_id, categoria) (037)

**Triggers:**
- `trg_as_rede_conta_categoria_updated` — before update for each row → `update_updated_at()` (037 via DO) — seta `updated_at = now()`

**RLS:** habilitado (118)
- `as_conta_cat_sel`: for select using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (118)
- `as_conta_cat_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (118)

### `as_rede_produto_mix`

**Propósito:** Classificação de produtos Autosystem (aditivada/comum) para MIX de gasolina. Atenção: coluna é rede_id (não as_rede_id).  
**Migrations:** 040, 120

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 040 |  |
| `produto_codigo` | bigint | ✔ |  |  |  | 040 |  |
| `produto_nome` | text |  |  |  |  | 040 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('aditivada', 'comum')) | 040 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 040 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 040 |  |

**Constraints de tabela:**
- `primary key (rede_id, produto_codigo)` (040)

**Índices:** `as_rede_produto_mix_rede_idx` (rede_id) (040)

**RLS:** habilitado (120)
- `as_produto_mix_sel`: for select using (cci_is_admin() or rede_id = cci_jwt_as_rede_id()) (120)
- `as_produto_mix_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

### `as_rede_conta_caixa_banco`

**Propósito:** Contas do plano Autosystem que representam caixa/banco (base do fluxo de caixa).  
**Migrations:** 050, 120, 172, 173

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 050 |  |
| `codigo` | text | ✔ |  |  |  | 050 |  |
| `nome` | text |  |  |  |  | 050 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 050 |  |

**Constraints de tabela:**
- `primary key (as_rede_id, codigo)` (050)

**Índices:** `as_rede_conta_caixa_banco_rede_idx` (as_rede_id) (050)

**RLS:** habilitado (120)
- `as_caixa_banco_sel`: for select using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (120)
- `as_caixa_banco_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

### `as_rede_conta_aplicacao`

**Propósito:** Contas de aplicação financeira (contrapartida do caixa/banco) no fluxo Autosystem.  
**Migrations:** 173

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 173 |  |
| `codigo` | text | ✔ |  |  |  | 173 |  |
| `nome` | text |  |  |  |  | 173 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 173 |  |

**Constraints de tabela:**
- `primary key (as_rede_id, codigo)` (173)

**Índices:** `idx_as_rede_conta_aplicacao_rede` (as_rede_id) (173)

**RLS:** habilitado (173)
- `as_conta_aplicacao_sel`: for select using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (173)
- `as_conta_aplicacao_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (173)

### `as_rede_categoria_prefixo`

**Propósito:** Prefixos de conta que classificam contas a receber Autosystem (cartões, cheques, notas a prazo, faturas).  
**Migrations:** 060, 118

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 060 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 060 |  |
| `categoria` | text | ✔ |  |  | CHECK (categoria in ('cartoes','cheques','notas_prazo','faturas')) | 060 |  |
| `prefixo` | text | ✔ |  |  |  | 060 |  |
| `descricao` | text |  |  |  |  | 060 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 060 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 060 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 060 |  |

**Constraints de tabela:**
- `unique (as_rede_id, prefixo)` (060)

**Índices:** `idx_as_cat_pref_rede` (as_rede_id) (060); `idx_as_cat_pref_ativo` (as_rede_id, categoria) where ativo = true (060)

**Triggers:**
- `trg_as_cat_pref_updated` — before update for each row → `update_updated_at()` (060) — seta `updated_at = now()`

**RLS:** habilitado (118)
- `as_cat_prefixo_sel`: for select using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (118)
- `as_cat_prefixo_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (118)

### `as_rede_conta_cartao`

**Propósito:** Contas de cartão do plano Autosystem com adquirente/bandeira/modalidade (diagnóstico de cartões movto × Equals).  
**Migrations:** 177, 179

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 177 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 177 |  |
| `codigo` | text | ✔ |  |  |  | 177 |  |
| `nome` | text |  |  |  |  | 177 |  |
| `adquirente` | text |  |  |  |  | 177 |  |
| `bandeira` | text |  |  |  |  | 177 |  |
| `modalidade` | text |  |  |  |  | 177 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 177 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 177 |  |

**Constraints de tabela:**
- `unique (as_rede_id, codigo)` (177)

**Índices:** `idx_as_rede_conta_cartao_rede` (as_rede_id) (177)

**RLS:** habilitado (177)
- `as_rede_conta_cartao_tenant`: for all using (cci_is_admin() or cci_rede_bate(null, as_rede_id)) with check (cci_is_admin() or cci_rede_bate(null, as_rede_id)) (177)

---
## 5. DRE / Fluxo de Caixa — máscaras e mapeamentos

### `mascaras_dre`

**Propósito:** Máscara (template) de DRE. Flag padrao (única).  
**Migrations:** 001, 100, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 001 |  |
| `nome` | text | ✔ |  |  |  | 001 |  |
| `descricao` | text |  |  |  |  | 001 |  |
| `ativo` | boolean |  | `true` |  |  | 001 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 001 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 001 |  |
| `padrao` | boolean | ✔ | `false` |  |  | 100 |  |

**Índices:** `uq_mascaras_dre_padrao` UNIQUE (padrao) where padrao (100)

**Triggers:**
- `trg_mascaras_dre_updated` — before update for each row → `update_updated_at()` (001) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `mascaras_dre_read`: for select using (true) (116)
- `mascaras_dre_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `grupos_dre`

**Propósito:** Linhas/grupos hierárquicos de uma máscara DRE (grupo, receita, custo, subtotal, resultado...).  
**Migrations:** 001, 002, 007, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 001 |  |
| `mascara_id` | uuid | ✔ |  | → mascaras_dre(id) ON DELETE CASCADE |  | 001 |  |
| `parent_id` | uuid |  |  | → grupos_dre(id) ON DELETE SET NULL |  | 001 |  |
| `nome` | text | ✔ |  |  |  | 001 |  |
| `tipo` | text | ✔ |  |  |  | 001 |  |
| `sinal` | integer | ✔ | `1` |  | CHECK (sinal in (1, -1)) | 001 |  |
| `ordem` | integer | ✔ | `0` |  |  | 001 |  |
| `formula` | text |  |  |  |  | 001 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 001 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 001 |  |

**Constraints de tabela:**
- `constraint grupos_dre_tipo_check check (tipo in ('grupo', 'receita', 'deducao', 'custo', 'despesa', 'subtotal', 'resultado'))` (007)

**Índices:** `idx_grupos_dre_mascara` (mascara_id) (001); `idx_grupos_dre_parent` (parent_id) (001)

**Triggers:**
- `trg_grupos_dre_updated` — before update for each row → `update_updated_at()` (001) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `grupos_dre_read`: for select using (true) (116)
- `grupos_dre_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `mapeamento_contas`

**Propósito:** Mapeamento conta (código) → grupo DRE por máscara, sem rede (modelo original da 001; ainda usado por mascaraDreService).  
**Migrations:** 001, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 001 |  |
| `grupo_dre_id` | uuid | ✔ |  | → grupos_dre(id) ON DELETE CASCADE |  | 001 |  |
| `conta_codigo` | text | ✔ |  |  |  | 001 |  |
| `conta_nome` | text | ✔ |  |  |  | 001 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 001 |  |

**Constraints de tabela:**
- `unique(grupo_dre_id, conta_codigo)` (001)

**Índices:** `idx_mapeamento_grupo` (grupo_dre_id) (001); `idx_mapeamento_codigo` (conta_codigo) (001)

**RLS:** habilitado (116)
- `mapeamento_contas_read`: for select using (true) (116)
- `mapeamento_contas_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `mapeamento_empresa_contas`

**Propósito:** Mapeamento Webposto: conta do plano gerencial (Quality) → grupo DRE, por rede (chave_api).  
**Migrations:** 003, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 003 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 003 |  |
| `grupo_dre_id` | uuid | ✔ |  | → grupos_dre(id) ON DELETE CASCADE |  | 003 |  |
| `plano_conta_codigo` | integer | ✔ |  |  |  | 003 |  |
| `plano_conta_descricao` | text | ✔ |  |  |  | 003 |  |
| `plano_conta_hierarquia` | text |  |  |  |  | 003 |  |
| `plano_conta_natureza` | text |  |  |  |  | 003 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 003 |  |

**Constraints de tabela:**
- `unique(chave_api_id, grupo_dre_id, plano_conta_codigo)` (003)

**Índices:** `idx_mapeamento_emp_chave` (chave_api_id) (003); `idx_mapeamento_emp_grupo` (grupo_dre_id) (003)

**RLS:** habilitado (117)
- `map_emp_contas_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `map_emp_contas_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

### `mapeamento_manual_contas`

**Propósito:** Mapeamento manual/Autosystem: conta → grupo DRE, por cliente (manual) ou por as_rede.  
**Migrations:** 006, 048, 119

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 006 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 006 | NOT NULL removido (048) |
| `mascara_id` | uuid | ✔ |  | → mascaras_dre(id) ON DELETE CASCADE |  | 006 |  |
| `grupo_dre_id` | uuid | ✔ |  | → grupos_dre(id) ON DELETE CASCADE |  | 006 |  |
| `conta_codigo` | text |  |  |  |  | 006 |  |
| `conta_descricao` | text | ✔ |  |  |  | 006 |  |
| `conta_natureza` | text |  |  |  | CHECK (conta_natureza in ('C', 'D')) | 006 |  |
| `ordem` | integer |  | `0` |  |  | 006 |  |
| `observacoes` | text |  |  |  |  | 006 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 006 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 006 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 048 |  |

**Índices:** `idx_map_manual_cliente` (cliente_id) (006); `idx_map_manual_mascara` (mascara_id) (006); `idx_map_manual_grupo` (grupo_dre_id) (006); `idx_map_manual_as_rede` (as_rede_id) (048)

**Triggers:**
- `trg_mapeamento_manual_updated` — before update for each row → `update_updated_at()` (006) — seta `updated_at = now()`

**RLS:** habilitado (119)
- `map_manual_sel`: for select using ( cci_is_admin() or (as_rede_id is not null and as_rede_id = cci_jwt_as_rede_id()) or cci_pode_ver_cliente(cliente_id) ) (119)
- `map_manual_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (119)

### `mapeamento_vendas_dre`

**Propósito:** Mapeamento de componentes de venda Webposto (receita/CMV por categoria, impostos, descontos...) → grupo DRE, por máscara.  
**Migrations:** 008, 009, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 008 |  |
| `mascara_id` | uuid | ✔ |  | → mascaras_dre(id) ON DELETE CASCADE |  | 008 |  |
| `tipo` | text | ✔ |  |  |  | 008 |  |
| `grupo_dre_id` | uuid |  |  | → grupos_dre(id) ON DELETE SET NULL |  | 008 |  |
| `ativo` | boolean |  | `true` |  |  | 008 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 008 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 008 |  |

**Constraints de tabela:**
- `unique(mascara_id, tipo)` (008)
- `constraint mapeamento_vendas_dre_tipo_check check (tipo in ( 'receita_combustivel', 'receita_automotivos', 'receita_conveniencia', 'cmv_combustivel', 'cmv_automotivos', 'cmv_conveniencia', 'vendas_canceladas', 'impostos', 'descontos', 'acrescimos', 'receita_bruta', 'cmv' ))` (009)

**Índices:** `idx_map_vendas_mascara` (mascara_id) (008); `idx_map_vendas_grupo` (grupo_dre_id) (008)

**Triggers:**
- `trg_mapeamento_vendas_updated` — before update for each row → `update_updated_at()` (008) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `mapeamento_vendas_dre_read`: for select using (true) (116)
- `mapeamento_vendas_dre_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `mapeamento_vendas_autosystem`

**Propósito:** Mapeamento venda/custo por categoria de produto Autosystem → grupo DRE OU grupo Fluxo, por rede+máscara.  
**Migrations:** 049, 120, 175

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 049 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 049 |  |
| `mascara_id` | uuid | ✔ |  |  |  | 049 |  |
| `categoria` | text | ✔ |  |  |  | 049 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('venda', 'custo')) | 049 |  |
| `grupo_dre_id` | uuid |  |  | → grupos_dre(id) ON DELETE CASCADE |  | 049 |  |
| `grupo_fluxo_id` | uuid |  |  | → grupos_fluxo_caixa(id) ON DELETE CASCADE |  | 049 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 049 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 049 |  |

**Constraints de tabela:**
- `unique (as_rede_id, mascara_id, categoria, tipo)` (049)
- `check ( (grupo_dre_id is not null and grupo_fluxo_id is null) or (grupo_dre_id is null and grupo_fluxo_id is not null) )` (049)
- `constraint mapeamento_vendas_autosystem_categoria_check check (categoria in ('combustivel', 'automotivos', 'conveniencia', 'servicos'))` (175)

**Índices:** `mapeamento_vendas_as_rede_idx` (as_rede_id, mascara_id) (049)

**RLS:** habilitado (120)
- `map_vendas_as_sel`: for select using (cci_is_admin() or as_rede_id = cci_jwt_as_rede_id()) (120)
- `map_vendas_as_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

**Notas:**
- `mascara_id` sem FK (pode apontar para mascaras_dre OU mascaras_fluxo_caixa, conforme grupo_dre_id/grupo_fluxo_id).

### `mascaras_fluxo_caixa`

**Propósito:** Máscara (template) de Fluxo de Caixa. Flag padrao (única).  
**Migrations:** 010, 100, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 010 |  |
| `nome` | text | ✔ |  |  |  | 010 |  |
| `descricao` | text |  |  |  |  | 010 |  |
| `ativo` | boolean |  | `true` |  |  | 010 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 010 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 010 |  |
| `padrao` | boolean | ✔ | `false` |  |  | 100 |  |

**Índices:** `uq_mascaras_fluxo_caixa_padrao` UNIQUE (padrao) where padrao (100)

**Triggers:**
- `trg_mascaras_fluxo_updated` — before update for each row → `update_updated_at()` (010) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `mascaras_fluxo_read`: for select using (true) (116)
- `mascaras_fluxo_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `grupos_fluxo_caixa`

**Propósito:** Grupos hierárquicos de uma máscara de Fluxo (grupo, entrada, saída, subtotal, resultado).  
**Migrations:** 010, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 010 |  |
| `mascara_id` | uuid | ✔ |  | → mascaras_fluxo_caixa(id) ON DELETE CASCADE |  | 010 |  |
| `parent_id` | uuid |  |  | → grupos_fluxo_caixa(id) ON DELETE SET NULL |  | 010 |  |
| `nome` | text | ✔ |  |  |  | 010 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('grupo', 'entrada', 'saida', 'subtotal', 'resultado')) | 010 |  |
| `sinal` | integer | ✔ | `1` |  | CHECK (sinal in (1, -1)) | 010 |  |
| `ordem` | integer | ✔ | `0` |  |  | 010 |  |
| `formula` | text |  |  |  |  | 010 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 010 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 010 |  |

**Índices:** `idx_grupos_fluxo_mascara` (mascara_id) (010); `idx_grupos_fluxo_parent` (parent_id) (010)

**Triggers:**
- `trg_grupos_fluxo_updated` — before update for each row → `update_updated_at()` (010) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `grupos_fluxo_read`: for select using (true) (116)
- `grupos_fluxo_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `mapeamento_contas_fluxo`

**Propósito:** Mapeamento conta → grupo do Fluxo por máscara, sem rede (espelho do anterior; usado por mascaraFluxoCaixaService).  
**Migrations:** 010, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 010 |  |
| `grupo_fluxo_id` | uuid | ✔ |  | → grupos_fluxo_caixa(id) ON DELETE CASCADE |  | 010 |  |
| `conta_codigo` | text | ✔ |  |  |  | 010 |  |
| `conta_nome` | text | ✔ |  |  |  | 010 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 010 |  |

**Constraints de tabela:**
- `unique(grupo_fluxo_id, conta_codigo)` (010)

**Índices:** `idx_mapeamento_fluxo_grupo` (grupo_fluxo_id) (010); `idx_mapeamento_fluxo_codigo` (conta_codigo) (010)

**RLS:** habilitado (116)
- `mapeamento_contas_fluxo_read`: for select using (true) (116)
- `mapeamento_contas_fluxo_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

### `mapeamento_empresa_contas_fluxo`

**Propósito:** Mapeamento Webposto: conta gerencial → grupo do Fluxo, por rede.  
**Migrations:** 011, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 011 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 011 |  |
| `grupo_fluxo_id` | uuid | ✔ |  | → grupos_fluxo_caixa(id) ON DELETE CASCADE |  | 011 |  |
| `plano_conta_codigo` | text | ✔ |  |  |  | 011 |  |
| `plano_conta_descricao` | text | ✔ |  |  |  | 011 |  |
| `plano_conta_hierarquia` | text |  |  |  |  | 011 |  |
| `plano_conta_natureza` | text |  |  |  |  | 011 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 011 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 011 |  |

**Constraints de tabela:**
- `unique(chave_api_id, grupo_fluxo_id, plano_conta_codigo)` (011)

**Índices:** `idx_mapemp_fluxo_chave` (chave_api_id) (011); `idx_mapemp_fluxo_grupo` (grupo_fluxo_id) (011); `idx_mapemp_fluxo_codigo` (plano_conta_codigo) (011)

**Triggers:**
- `trg_mapemp_fluxo_updated` — before update for each row → `update_updated_at()` (011) — seta `updated_at = now()`

**RLS:** habilitado (117)
- `map_emp_contas_fluxo_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `map_emp_contas_fluxo_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

### `mapeamento_manual_contas_fluxo`

**Propósito:** Mapeamento manual/Autosystem: conta → grupo do Fluxo (com lado D/C opcional).  
**Migrations:** 011, 048, 119, 170

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 011 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 011 | NOT NULL removido (048) |
| `mascara_id` | uuid | ✔ |  | → mascaras_fluxo_caixa(id) ON DELETE CASCADE |  | 011 |  |
| `grupo_fluxo_id` | uuid | ✔ |  | → grupos_fluxo_caixa(id) ON DELETE CASCADE |  | 011 |  |
| `conta_codigo` | text |  |  |  |  | 011 |  |
| `conta_descricao` | text | ✔ |  |  |  | 011 |  |
| `conta_natureza` | text |  |  |  |  | 011 |  |
| `observacoes` | text |  |  |  |  | 011 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 011 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 011 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 048 |  |
| `lado` | text |  |  |  | CHECK (lado in ('D', 'C')) | 170 | 💬 Direção do lançamento p/ roteamento do fluxo (Autosystem): D=conta debitada (saída), C=conta creditada (entrada), NULL=ambos (líquido). |

**Índices:** `idx_mapman_fluxo_cliente` (cliente_id) (011); `idx_mapman_fluxo_mascara` (mascara_id) (011); `idx_mapman_fluxo_grupo` (grupo_fluxo_id) (011); `idx_map_manual_fluxo_as_rede` (as_rede_id) (048)

**Triggers:**
- `trg_mapman_fluxo_updated` — before update for each row → `update_updated_at()` (011) — seta `updated_at = now()`

**RLS:** habilitado (119)
- `map_manual_fluxo_sel`: for select using ( cci_is_admin() or (as_rede_id is not null and as_rede_id = cci_jwt_as_rede_id()) or cci_pode_ver_cliente(cliente_id) ) (119)
- `map_manual_fluxo_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (119)

### `mascara_dre_rede`

**Propósito:** Allowlist máscara DRE ↔ rede (sem linha = máscara disponível para todas).  
**Migrations:** 153

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 153 |  |
| `mascara_id` | uuid | ✔ |  | → mascaras_dre(id) ON DELETE CASCADE |  | 153 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 153 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 153 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 153 |  |

**Constraints de tabela:**
- `check (num_nonnulls(chave_api_id, as_rede_id) = 1)` (153)

**Índices:** `mascara_dre_rede_mascara_idx` (mascara_id) (153); `mascara_dre_rede_wp_uq` UNIQUE (mascara_id, chave_api_id) where chave_api_id is not null (153); `mascara_dre_rede_as_uq` UNIQUE (mascara_id, as_rede_id) where as_rede_id is not null (153)

**RLS:** habilitado (153)
- `Allow all for mascara_dre_rede`: for all using (true) with check (true) (153)

**Notas:**
- ⚠ **Policy `"Allow all ..." using (true) with check (true)`** criada em 151 e recriada em 153 (depois da fase de RLS 107–131) — nunca foi apertada. Qualquer requisição (inclusive anon, se houver grant default) lê e grava. Viola a regra 2 do CLAUDE.md.

### `mascara_fluxo_rede`

**Propósito:** Allowlist máscara Fluxo ↔ rede (sem linha = máscara disponível para todas).  
**Migrations:** 153

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 153 |  |
| `mascara_id` | uuid | ✔ |  | → mascaras_fluxo_caixa(id) ON DELETE CASCADE |  | 153 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 153 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 153 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 153 |  |

**Constraints de tabela:**
- `check (num_nonnulls(chave_api_id, as_rede_id) = 1)` (153)

**Índices:** `mascara_fluxo_rede_mascara_idx` (mascara_id) (153); `mascara_fluxo_rede_wp_uq` UNIQUE (mascara_id, chave_api_id) where chave_api_id is not null (153); `mascara_fluxo_rede_as_uq` UNIQUE (mascara_id, as_rede_id) where as_rede_id is not null (153)

**RLS:** habilitado (153)
- `Allow all for mascara_fluxo_rede`: for all using (true) with check (true) (153)

**Notas:**
- ⚠ **Policy `"Allow all ..." using (true) with check (true)`** (151/153) — mesma pendência de mascara_dre_rede.

---
## 6. Exportação contábil (admin N3)

### `plano_contabil`

**Propósito:** Planos de contas CONTÁBEIS importados de planilha.  
**Migrations:** 154

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 154 |  |
| `nome` | text | ✔ |  |  |  | 154 |  |
| `descricao` | text |  |  |  |  | 154 |  |
| `ativo` | boolean |  | `true` |  |  | 154 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 154 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 154 |  |

**Triggers:**
- `trg_plano_contabil_updated` — before update for each row → `update_updated_at()` (154 via DO) — seta `updated_at = now()`

**RLS:** habilitado (154)
- `plano_contabil_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (154)

### `plano_contabil_conta`

**Propósito:** Contas de um plano contábil.  
**Migrations:** 154, 155, 157

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 154 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 154 |  |
| `codigo` | text | ✔ |  |  |  | 154 |  |
| `codigo_reduzido` | text |  |  |  |  | 154 |  |
| `descricao` | text | ✔ |  |  |  | 154 |  |
| `natureza` | text |  |  |  |  | 154 |  |
| `ordem` | int |  | `0` |  |  | 154 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 154 |  |
| `classificacao` | text |  |  |  |  | 155 |  |

**Constraints de tabela:**
- `unique (plano_id, codigo)` (154)

**Índices:** `idx_plano_contabil_conta_plano` (plano_id) (154)

**RLS:** habilitado (154)
- `plano_contabil_conta_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (154)

### `plano_contabil_rede`

**Propósito:** Atribuição plano contábil ↔ rede (XOR chave_api/as_rede) + opção de histórico fallback.  
**Migrations:** 154, 210

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 154 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 154 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 154 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 154 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 154 |  |
| `historico_fallback_obs` | boolean | ✔ | `false` |  |  | 210 |  |

**Constraints de tabela:**
- `constraint plano_contabil_rede_xor check (num_nonnulls(chave_api_id, as_rede_id) = 1)` (154)
- `unique (plano_id, chave_api_id, as_rede_id)` (154)

**Índices:** `idx_plano_contabil_rede_plano` (plano_id) (154)

**RLS:** habilitado (154)
- `plano_contabil_rede_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (154)

### `de_para_mapa`

**Propósito:** De/para conta gerencial Autosystem → conta contábil, por rede+plano.  
**Migrations:** 156

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 156 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 156 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 156 |  |
| `conta_gerencial` | text | ✔ |  |  |  | 156 |  |
| `conta_contabil_codigo` | text | ✔ |  |  |  | 156 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 156 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 156 |  |

**Constraints de tabela:**
- `unique (as_rede_id, plano_id, conta_gerencial)` (156)

**Índices:** `idx_de_para_mapa_rede` (as_rede_id, plano_id) (156)

**Triggers:**
- `trg_de_para_mapa_updated` — before update for each row → `update_updated_at()` (156 via DO) — seta `updated_at = now()`

**RLS:** habilitado (156)
- `de_para_mapa_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (156)

### `de_para_conta_passagem`

**Propósito:** Contas gerenciais marcadas como "de passagem" por rede.  
**Migrations:** 156, 157

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 156 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 156 |  |
| `conta_gerencial` | text | ✔ |  |  |  | 156 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 156 |  |

**Constraints de tabela:**
- `unique (as_rede_id, conta_gerencial)` (156)

**Índices:** `idx_de_para_passagem_rede` (as_rede_id) (157)

**RLS:** habilitado (157)
- `de_para_passagem_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (157)

### `de_para_regra`

**Propósito:** Regras de de/para por condição (conta debitar/creditar/despesa origem) e tipo (provisão/pagamento).  
**Migrations:** 156, 157

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 156 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 156 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 156 |  |
| `tipo_lancamento` | text | ✔ | `'provisao'` |  | CHECK (tipo_lancamento in ('provisao', 'pagamento')) | 156 |  |
| `prioridade` | int | ✔ | `0` |  |  | 156 |  |
| `cond_conta_debitar` | text |  |  |  |  | 156 |  |
| `cond_conta_creditar` | text |  |  |  |  | 156 |  |
| `cond_despesa_origem` | text |  |  |  |  | 156 |  |
| `lado` | text | ✔ |  |  | CHECK (lado in ('debito', 'credito', 'ambos')) | 156 |  |
| `conta_contabil_codigo` | text | ✔ |  |  |  | 156 |  |
| `descricao` | text |  |  |  |  | 156 |  |
| `ativo` | boolean |  | `true` |  |  | 156 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 156 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 156 |  |

**Constraints de tabela:**
- `constraint de_para_regra_tipo_chk check (tipo_lancamento in ('provisao', 'pagamento'))` (157)
- `constraint de_para_regra_cond_chk check (cond_conta_debitar is not null or cond_conta_creditar is not null or cond_despesa_origem is not null)` (157)

**Índices:** `idx_de_para_regra_rede` (as_rede_id, plano_id) (156)

**Triggers:**
- `trg_de_para_regra_updated` — before update for each row → `update_updated_at()` (156 via DO) — seta `updated_at = now()`

**RLS:** habilitado (156)
- `de_para_regra_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (156)

### `historico_regra`

**Propósito:** Templates de histórico (narração) escolhidos por regra, para o arquivo contábil.  
**Migrations:** 158

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 158 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 158 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 158 |  |
| `tipo_lancamento` | text | ✔ | `'provisao'` |  | CHECK (tipo_lancamento in ('provisao', 'pagamento')) | 158 |  |
| `prioridade` | int | ✔ | `0` |  |  | 158 |  |
| `cond_conta_debitar` | text |  |  |  |  | 158 |  |
| `cond_conta_creditar` | text |  |  |  |  | 158 |  |
| `cond_despesa_origem` | text |  |  |  |  | 158 |  |
| `template` | text | ✔ |  |  |  | 158 |  |
| `descricao` | text |  |  |  |  | 158 |  |
| `ativo` | boolean |  | `true` |  |  | 158 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 158 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 158 |  |

**Índices:** `idx_historico_regra_rede` (as_rede_id, plano_id) (158)

**Triggers:**
- `trg_historico_regra_updated` — before update for each row → `update_updated_at()` (158 via DO) — seta `updated_at = now()`

**RLS:** habilitado (158)
- `historico_regra_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (158)

### `de_para_exclusao`

**Propósito:** Regras de exclusão de lançamentos (já importados por outro módulo) do arquivo contábil.  
**Migrations:** 159

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 159 |  |
| `as_rede_id` | uuid | ✔ |  | → as_rede(id) ON DELETE CASCADE |  | 159 |  |
| `plano_id` | uuid | ✔ |  | → plano_contabil(id) ON DELETE CASCADE |  | 159 |  |
| `cond_conta_debitar` | text |  |  |  |  | 159 |  |
| `cond_conta_creditar` | text |  |  |  |  | 159 |  |
| `descricao` | text |  |  |  |  | 159 |  |
| `ativo` | boolean |  | `true` |  |  | 159 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 159 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 159 |  |

**Constraints de tabela:**
- `constraint de_para_exclusao_cond_chk check (cond_conta_debitar is not null or cond_conta_creditar is not null)` (159)

**Índices:** `idx_de_para_exclusao_rede` (as_rede_id, plano_id) (159)

**Triggers:**
- `trg_de_para_exclusao_updated` — before update for each row → `update_updated_at()` (159 via DO) — seta `updated_at = now()`

**RLS:** habilitado (159)
- `de_para_exclusao_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (159)

---
## 7. BPO — conciliação, caixa, contas a pagar/receber, sangrias

### `extratos_bancarios`

**Propósito:** Metadados de extratos bancários enviados (arquivo no bucket extratos-bancarios) para conciliação; saldo final declarado.  
**Migrations:** 021, 022, 117

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 021 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 021 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 021 |  |
| `conta_codigo` | integer |  |  |  |  | 021 |  |
| `data_inicial` | date | ✔ |  |  |  | 021 |  |
| `data_final` | date | ✔ |  |  |  | 021 |  |
| `arquivo_nome` | text | ✔ |  |  |  | 021 |  |
| `arquivo_path` | text | ✔ |  |  |  | 021 |  |
| `tamanho_bytes` | bigint |  |  |  |  | 021 |  |
| `mime_type` | text |  |  |  |  | 021 |  |
| `enviado_por` | text |  |  |  |  | 021 |  |
| `enviado_em` | timestamptz |  | `now()` |  |  | 021 |  |
| `observacoes` | text |  |  |  |  | 021 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 021 |  |
| `saldo_final` | numeric(14, 2) |  |  |  |  | 022 | 💬 Saldo final declarado no arquivo de extrato (em reais). Comparado com o saldo calculado a partir de MOVIMENTO_CONTA para a conta + data informadas. |

**Constraints de tabela:**
- `check (data_inicial <= data_final)` (021)

**Índices:** `idx_extratos_cliente` (cliente_id) (021); `idx_extratos_chave` (chave_api_id) (021); `idx_extratos_periodo` (data_inicial, data_final) (021); `idx_extratos_conta` (conta_codigo) (021)

**RLS:** habilitado (117)
- `extratos_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (117)
- `extratos_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

### `ofx_correlacao`

**Propósito:** Correlação manual N×M entre transações OFX e lançamentos do sistema (cabeçalho).  
**Migrations:** 046, 120

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 046 |  |
| `chave_api_id` | uuid | ✔ |  | → chaves_api(id) ON DELETE CASCADE |  | 046 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 046 |  |
| `conta_codigo` | bigint | ✔ |  |  |  | 046 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('credito', 'debito')) | 046 |  |
| `valor_total` | numeric(14, 2) | ✔ |  |  |  | 046 |  |
| `label` | text |  |  |  |  | 046 |  |
| `observacao` | text |  |  |  |  | 046 |  |
| `criado_em` | timestamptz |  | `now()` |  |  | 046 |  |
| `criado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 046 |  |

**Índices:** `ofx_correlacao_conta_idx` (cliente_id, conta_codigo) (046)

**RLS:** habilitado (120)
- `ofx_correlacao_sel`: for select using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()) (120)
- `ofx_correlacao_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

### `ofx_correlacao_item`

**Propósito:** Itens (lado OFX ou sistema) de uma correlação OFX.  
**Migrations:** 046, 120

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 046 |  |
| `correlacao_id` | uuid | ✔ |  | → ofx_correlacao(id) ON DELETE CASCADE |  | 046 |  |
| `lado` | text | ✔ |  |  | CHECK (lado in ('ofx', 'sistema')) | 046 |  |
| `fitid` | text |  |  |  |  | 046 |  |
| `movimento_codigo` | bigint |  |  |  |  | 046 |  |
| `valor` | numeric(14, 2) | ✔ |  |  |  | 046 |  |
| `data` | date | ✔ |  |  |  | 046 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('credito', 'debito')) | 046 |  |
| `descricao` | text |  |  |  |  | 046 |  |
| `documento` | text |  |  |  |  | 046 |  |
| `criado_em` | timestamptz |  | `now()` |  |  | 046 |  |

**Índices:** `ofx_correlacao_item_correlacao_idx` (correlacao_id) (046); `ofx_correlacao_item_movimento_idx` (movimento_codigo) where lado = 'sistema' (046); `ofx_correlacao_item_fitid_idx` (fitid) where lado = 'ofx' (046)

**RLS:** habilitado (120)
- `ofx_correlacao_item_all`: for all using (cci_is_admin()) with check (cci_is_admin()) (120)

### `cliente_sangrias_fechamento`

**Propósito:** Fechamento (trava) da conferência de sangrias em dinheiro por empresa+dia, com retiradas e tarefa de depósito.  
**Migrations:** 015, 119, 198, 205

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 015 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 015 |  |
| `empresa_codigo` | integer | ✔ |  |  |  | 015 |  |
| `data` | date | ✔ |  |  |  | 015 |  |
| `registros` | jsonb | ✔ |  |  |  | 015 |  |
| `total_apurado` | numeric(14, 2) |  | `0` |  |  | 015 |  |
| `total_apresentado` | numeric(14, 2) |  | `0` |  |  | 015 |  |
| `total_diferenca` | numeric(14, 2) |  | `0` |  |  | 015 |  |
| `confirmado_em` | timestamptz |  | `now()` |  |  | 015 |  |
| `confirmado_por` | text |  |  |  |  | 015 |  |
| `observacoes` | text |  |  |  |  | 015 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 015 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 015 |  |
| `retiradas` | jsonb | ✔ | `'[]'::jsonb` |  |  | 198 |  |
| `total_retiradas` | numeric | ✔ | `0` |  |  | 198 |  |
| `valor_deposito` | numeric |  |  |  |  | 198 |  |
| `tarefa_deposito_id` | uuid |  |  | → cci_tarefa(id) ON DELETE SET NULL |  | 198 |  |
| `deposito_responsavel_nome` | text |  |  |  |  | 198 |  |

**Constraints de tabela:**
- `unique(cliente_id, data)` (015)

**Índices:** `idx_cli_sangrias_cliente` (cliente_id) (015); `idx_cli_sangrias_data` (data) (015)

**Triggers:**
- `trg_cli_sangrias_updated` — before update for each row → `update_updated_at()` (015) — seta `updated_at = now()`

**RLS:** habilitado (119)
- `sangrias_sel`: for select using (cci_pode_ver_cliente(cliente_id) and (cci_tem_permissao('sangrias') or cci_tem_permissao('sangrias_consultar'))) (205)
- `sangrias_ins`: for insert with check (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('sangrias')) (205)
- `sangrias_upd`: for update using (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('sangrias')) with check (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('sangrias')) (205)
- `sangrias_del`: for delete using (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('sangrias')) (205)

### `cliente_sangrias_reabertura`

**Propósito:** Log de reaberturas de sangria pela CCI (snapshot do fechamento apagado + destino da tarefa de depósito).  
**Migrations:** 233

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 233 |  |
| `fechamento_id` | uuid | ✔ |  |  |  | 233 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 233 |  |
| `data` | date | ✔ |  |  |  | 233 |  |
| `motivo` | text | ✔ |  |  | CHECK (char_length(btrim(motivo)) between 5 and 1000) | 233 |  |
| `snapshot` | jsonb | ✔ |  |  |  | 233 |  |
| `tarefa_deposito_id` | uuid |  |  |  |  | 233 |  |
| `tarefa_acao` | text | ✔ | `'sem_tarefa'` |  | CHECK (tarefa_acao in ('sem_tarefa', 'cancelada', 'mantida')) | 233 |  |
| `tarefa_status` | text |  |  |  |  | 233 |  |
| `reaberto_por` | uuid |  |  |  |  | 233 |  |
| `reaberto_por_nome` | text |  |  |  |  | 233 |  |
| `reaberto_em` | timestamptz | ✔ | `now()` |  |  | 233 |  |

**Índices:** `ix_sangrias_reab_cliente_data` (cliente_id, data desc) (233)

**RLS:** habilitado (233)
- `sangrias_reab_sel`: for select using (cci_is_admin() or (cci_pode_ver_cliente(cliente_id) and (cci_tem_permissao('sangrias') or cci_tem_permissao('sangrias_consultar')))) (233)

**Notas:**
- `fechamento_id` sem FK (a linha de fechamento é apagada na reabertura). Inserção só via RPC `cci_sangria_reabrir`.

### `cliente_conferencia_recebimentos`

**Propósito:** Conferência de recebimentos / Resumo de caixa confirmada por empresa+dia (sistema × conferido).  
**Migrations:** 206, 208, 209

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 206 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 206 |  |
| `empresa_codigo` | integer |  |  |  |  | 206 |  |
| `data` | date | ✔ |  |  |  | 206 |  |
| `itens` | jsonb | ✔ | `'[]'::jsonb` |  |  | 206 |  |
| `total_sistema` | numeric | ✔ | `0` |  |  | 206 |  |
| `total_conferido` | numeric | ✔ | `0` |  |  | 206 |  |
| `total_diferenca` | numeric | ✔ | `0` |  |  | 206 |  |
| `observacoes` | text |  |  |  |  | 206 |  |
| `confirmado_em` | timestamptz | ✔ | `now()` |  |  | 206 |  |
| `confirmado_por` | text |  |  |  |  | 206 |  |
| `confirmado_por_id` | uuid |  |  |  |  | 206 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 206 |  |
| `ocorrencias` | jsonb | ✔ | `'[]'::jsonb` |  |  | 209 |  |

**Constraints de tabela:**
- `unique (cliente_id, data)` (206)

**Índices:** `ix_conf_receb_cliente_data` (cliente_id, data desc) (206)

**Triggers:**
- `trg_conf_receb_autor` — before insert for each row → `cci_conf_receb_autor()` (206) — carimba `confirmado_por(_id)` e `confirmado_em` a partir do JWT
- `trg_conf_receb_limpa_rascunho` — after insert for each row → `cci_conf_receb_limpa_rascunho()` (208) — apaga o rascunho do mesmo cliente+data

**RLS:** habilitado (206)
- `conf_receb_sel`: for select using (cci_pode_ver_cliente(cliente_id) and (cci_tem_permissao('conferencia_recebimentos') or cci_tem_permissao('conferencia_recebimentos_consultar'))) (206)
- `conf_receb_ins`: for insert with check (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('conferencia_recebimentos')) (206)
- `conf_receb_adm`: for update using (cci_is_admin()) with check (cci_is_admin()) (206)
- `conf_receb_del`: for delete using (cci_is_admin()) (206)

### `cliente_conferencia_recebimentos_rascunho`

**Propósito:** Rascunho do Resumo de caixa (um por empresa+dia), apagado ao confirmar.  
**Migrations:** 208, 209

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 208 |  |
| `data` | date | ✔ |  |  |  | 208 |  |
| `valores` | jsonb | ✔ | `'{}'::jsonb` |  |  | 208 |  |
| `observacoes` | text |  |  |  |  | 208 |  |
| `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 208 |  |
| `atualizado_por` | text |  |  |  |  | 208 |  |
| `atualizado_por_id` | uuid |  |  |  |  | 208 |  |
| `ocorrencias` | jsonb | ✔ | `'[]'::jsonb` |  |  | 209 |  |

**Constraints de tabela:**
- `primary key (cliente_id, data)` (208)

**Triggers:**
- `trg_conf_receb_rascunho_autor` — before insert or update for each row → `cci_conf_receb_rascunho_autor()` (208) — carimba `atualizado_por(_id)`/`atualizado_em`

**RLS:** habilitado (208)
- `conf_receb_rasc_all`: for all using (cci_is_admin() or (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('conferencia_recebimentos'))) with check (cci_is_admin() or (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('conferencia_recebimentos'))) (208)

### `outra_conta_pagar`

**Propósito:** Outras contas a pagar sem NF enviadas pelo cliente (adiantamento, empréstimo, taxa...) para a CCI lançar.  
**Migrations:** 065, 119, 221

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 065 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 065 |  |
| `categoria` | text | ✔ | `'outros'` |  | CHECK (categoria in ( 'adiantamento_fornecedor', 'emprestimo', 'transferencia', 'taxa_avulsa', 'reembolso', 'outros' )) | 065 |  |
| `descricao` | text | ✔ |  |  |  | 065 |  |
| `valor` | numeric(14,2) | ✔ |  |  |  | 065 |  |
| `data_pagamento` | date |  |  |  |  | 065 |  |
| `beneficiario_nome` | text |  |  |  |  | 065 |  |
| `beneficiario_documento` | text |  |  |  |  | 065 |  |
| `beneficiario_tipo` | text |  |  |  | CHECK (beneficiario_tipo in ('pf', 'pj') or beneficiario_tipo is null) | 065 |  |
| `forma_pagamento` | text |  |  |  |  | 065 |  |
| `observacao` | text |  |  |  |  | 065 |  |
| `tem_nota_fiscal` | boolean | ✓ | `false` |  |  | 255 | cliente marca "Com/Sem nota fiscal" no formulário; contas antigas = `false` |
| `status` | text | ✔ | `'enviada'` |  | CHECK (status in ('enviada', 'lancada', 'devolvida')) | 065 |  |
| `motivo_devolucao` | text |  |  |  |  | 065 |  |
| `enviada_em` | timestamptz | ✔ | `now()` |  |  | 065 |  |
| `lancada_em` | timestamptz |  |  |  |  | 065 |  |
| `lancada_por` | uuid |  |  |  |  | 065 |  |
| `devolvida_em` | timestamptz |  |  |  |  | 065 |  |
| `devolvida_por` | uuid |  |  |  |  | 065 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 065 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 065 |  |

**Índices:** `idx_outra_conta_cliente_status` (cliente_id, status) (065); `idx_outra_conta_data` (data_pagamento desc nulls last) (065)

**Triggers:**
- `trg_outra_conta_updated` — before update for each row → `update_updated_at()` (065) — seta `updated_at = now()`
- `trg_oc_notificar` — after insert or update of status for each row → `oc_notificar()` (221) — notifica admins com permissão `outras_contas` no envio e o cliente na mudança de status

**RLS:** habilitado (119)
- `outra_conta_tenant`: for all using (cci_pode_ver_cliente(cliente_id)) with check (cci_pode_ver_cliente(cliente_id)) (119)
**Realtime:** publicada em `supabase_realtime` (211 (DO loop))

### `outra_conta_arquivo`

**Propósito:** Anexos (bucket outras-contas) de outra_conta_pagar.  
**Migrations:** 065, 121, 220

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 065 |  |
| `outra_conta_id` | uuid | ✔ |  | → outra_conta_pagar(id) ON DELETE CASCADE |  | 065 |  |
| `storage_path` | text | ✔ |  |  |  | 065 |  |
| `nome_original` | text |  |  |  |  | 065 |  |
| `tamanho_bytes` | int |  |  |  |  | 065 |  |
| `mime_type` | text |  |  |  |  | 065 |  |
| `uploaded_at` | timestamptz |  | `now()` |  |  | 065 |  |

**Índices:** `idx_outra_conta_arquivo_conta` (outra_conta_id) (065)

**RLS:** habilitado (121)
- `outra_conta_arquivo_tenant`: for all using (cci_pode_ver_outra_conta(outra_conta_id)) with check (cci_pode_ver_outra_conta(outra_conta_id)) (121)
**Realtime:** publicada em `supabase_realtime` (220, bloco DO)

### `bpo_contas_pagar_status`

**Propósito:** Status (incluída/autorizada) de cada título a pagar do ERP do cliente, + data/conta de pagamento.  
**Migrations:** 214, 215, 219, 245

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 214 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 214 |  |
| `titulo_chave` | text | ✔ |  |  |  | 214 |  |
| `status` | text | ✔ | `'incluida'` |  |  | 214 |  |
| `vencimento` | date |  |  |  |  | 214 |  |
| `valor` | numeric |  |  |  |  | 214 |  |
| `fornecedor` | text |  |  |  |  | 214 |  |
| `documento` | text |  |  |  |  | 214 |  |
| `observacao` | text |  |  |  |  | 214 |  |
| `incluida_em` | timestamptz | ✔ | `now()` |  |  | 214 |  |
| `incluida_por_id` | uuid |  |  |  |  | 214 |  |
| `incluida_por_nome` | text |  |  |  |  | 214 |  |
| `autorizada_em` | timestamptz |  |  |  |  | 214 |  |
| `autorizada_por_id` | uuid |  |  |  |  | 214 |  |
| `autorizada_por_nome` | text |  |  |  |  | 214 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 214 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 214 |  |
| `data_pagamento` | date |  |  |  |  | 215 |  |
| `conta_pagamento` | text |  |  |  |  | 245 |  |

**Constraints de tabela:**
- `constraint bpo_cp_status_unico unique (cliente_id, titulo_chave)` (214)
- `constraint bpo_cp_status_valido check (status in ('incluida', 'autorizada'))` (214)
- `constraint bpo_cp_obs_tamanho check (observacao is null or char_length(observacao) <= 500)` (214)
- `constraint bpo_cp_conta_pagamento_tamanho check (conta_pagamento is null or char_length(conta_pagamento) <= 120)` (245 via DO)

**Índices:** `idx_bpo_cp_status_cliente` (cliente_id) (214)

**Triggers:**
- `trg_bpo_cp_status_carimbo` — before insert or update for each row → `bpo_contas_pagar_status_carimbo()` (214) — carimba inclusão/autorização; não-admin não altera dados do título
- `trg_bpo_cp_notificar_inclusao` — after insert referencing new table as novos for each statement → `bpo_cp_notificar_inclusao()` (219) — (statement-level, transition table) notifica cliente das contas incluídas
- `trg_bpo_cp_notificar_autorizacao` — after update referencing old table as antigos new table as novos for each statement → `bpo_cp_notificar_autorizacao()` (219) — (statement-level) notifica a CCI quando o cliente autoriza

**RLS:** habilitado (214)
- `bpo_cp_status_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (214)
- `bpo_cp_status_ins`: for insert with check (cci_is_admin()) (214)
- `bpo_cp_status_upd`: for update using (cci_is_admin() or (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('bpo_contas_pagar_autorizar'))) with check (cci_is_admin() or (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('bpo_contas_pagar_autorizar'))) (214)
- `bpo_cp_status_del`: for delete using (cci_is_admin()) (214)
**Realtime:** publicada em `supabase_realtime` (214, bloco DO)

### `bpo_contas_pagar_config`

**Propósito:** Dias da semana em que cada empresa paga contas.  
**Migrations:** 216

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `cliente_id` | uuid | ✔ |  | PK → clientes(id) ON DELETE CASCADE |  | 216 |  |
| `dias_pagamento` | smallint[] | ✔ | `'{}'` |  |  | 216 |  |
| `atualizado_por_id` | uuid |  |  |  |  | 216 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 216 |  |

**Constraints de tabela:**
- `constraint bpo_cp_config_dias_validos check (dias_pagamento <@ array[0,1,2,3,4,5,6]::smallint[])` (216)

**Triggers:**
- `trg_bpo_cp_config_carimbo` — before insert or update for each row → `bpo_contas_pagar_config_carimbo()` (216) — carimba `updated_at`/`atualizado_por_id`

**RLS:** habilitado (216)
- `bpo_cp_config_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (216)
- `bpo_cp_config_ins`: for insert with check (cci_is_admin()) (216)
- `bpo_cp_config_upd`: for update using (cci_is_admin()) with check (cci_is_admin()) (216)
- `bpo_cp_config_del`: for delete using (cci_is_admin()) (216)

### `bpo_contas_pagar_avulsos`

**Propósito:** Contas fora do ERP registradas pela CCI no dia de pagamento (DDA não pagar / incluída pelo proprietário).  
**Migrations:** 244, 245

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 244 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 244 |  |
| `tipo` | text | ✔ |  |  |  | 244 |  |
| `dia_pagamento` | date | ✔ |  |  |  | 244 |  |
| `fornecedor` | text | ✔ |  |  |  | 244 |  |
| `documento` | text |  |  |  |  | 244 |  |
| `vencimento` | date |  |  |  |  | 244 |  |
| `valor` | numeric | ✔ | `0` |  |  | 244 |  |
| `motivo` | text |  |  |  |  | 244 |  |
| `criado_por_id` | uuid |  |  |  |  | 244 |  |
| `criado_por_nome` | text |  |  |  |  | 244 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 244 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 244 |  |
| `conta_pagamento` | text |  |  |  |  | 245 |  |

**Constraints de tabela:**
- `constraint bpo_cp_avulso_tipo check (tipo in ('dda_nao_pagar', 'incluida_proprietario'))` (244)
- `constraint bpo_cp_avulso_fornecedor check (char_length(btrim(fornecedor)) between 1 and 200)` (244)
- `constraint bpo_cp_avulso_motivo check (motivo is null or char_length(motivo) <= 500)` (244)
- `constraint bpo_cp_avulso_motivo_dda check (tipo <> 'dda_nao_pagar' or char_length(btrim(coalesce(motivo, ''))) > 0)` (244)
- `constraint bpo_cp_avulso_conta_tamanho check (conta_pagamento is null or char_length(conta_pagamento) <= 120)` (245 via DO)

**Índices:** `idx_bpo_cp_avulsos_cliente_dia` (cliente_id, dia_pagamento) (244)

**Triggers:**
- `trg_bpo_cp_avulsos_carimbo` — before insert or update for each row → `bpo_contas_pagar_avulsos_carimbo()` (244) — carimba criação/atualização; preserva autor

**RLS:** habilitado (244)
- `bpo_cp_avulsos_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (244)
- `bpo_cp_avulsos_ins`: for insert with check (cci_is_admin()) (244)
- `bpo_cp_avulsos_upd`: for update using (cci_is_admin()) with check (cci_is_admin()) (244)
- `bpo_cp_avulsos_del`: for delete using (cci_is_admin()) (244)
**Realtime:** publicada em `supabase_realtime` (244, bloco DO)

### `bpo_cp_conta_banco`

**Propósito:** Dados da CCI sobre cada conta bancária de pagamento da rede, identificada pelo **nome** (mesmo texto de `conta_pagamento`): saldo atual informado à mão e a conta favorita (já vem escolhida ao incluir no banco).  
**Migrations:** 265

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 265 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 265 | Webposto |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 265 | Autosystem |
| `conta` | text | ✔ |  |  | 1–120 chars | 265 | nome da conta |
| `saldo` | numeric(16,2) |  |  |  |  | 265 | null = não informado |
| `saldo_em` | timestamptz |  |  |  |  | 265 |  |
| `saldo_por_nome` | text |  |  |  |  | 265 |  |
| `favorita` | boolean | ✔ | `false` |  |  | 265 | 1 por rede |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 265 |  |

**Constraints de tabela:** `bpo_cp_conta_banco_rede_xor check ((chave_api_id is null) <> (as_rede_id is null))` (265)

**Índices:** únicos parciais `uq_bpo_cp_conta_banco_wp` (chave_api_id, conta), `uq_bpo_cp_conta_banco_as` (as_rede_id, conta), `uq_bpo_cp_conta_banco_fav_wp` (chave_api_id) where favorita, `uq_bpo_cp_conta_banco_fav_as` (as_rede_id) where favorita (265). Por serem parciais, o serviço faz select → update/insert (sem upsert).

**Triggers:** `trg_bpo_cp_conta_banco_carimbo` — before insert or update → `bpo_cp_conta_banco_carimbo()` (updated_at) (265)

**RLS:** habilitado (265)
- `bpo_cp_conta_banco_sel`: for select using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id)) (265)
- `bpo_cp_conta_banco_ins` / `_upd` / `_del`: só `cci_is_admin()` (265)

### `nfse_documento`

**Propósito:** NFS-e da Distribuição Nacional (ADN) em que a empresa aparece (tomador, prestador ou intermediário), uma linha por nota e empresa, com o XML completo. Aba "Serviços" do Contas a pagar (lista só `papel = 'tomador'`).  
**Migrations:** 266

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 266 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE; UQ (cliente_id, chave) |  | 266 | empresa |
| `chave` | text | ✔ |  |  |  | 266 | chave de acesso (50 dígitos) |
| `nsu` | bigint |  |  |  |  | 266 | NSU do ADN |
| `papel` | text | ✔ |  |  | tomador / prestador / intermediario | 266 | como a empresa aparece |
| `numero` | text |  |  |  |  | 266 | nNFSe |
| `data_emissao` | timestamptz |  |  |  |  | 266 | dhEmi da DPS (ou dhProc) |
| `data_competencia` | date |  |  |  |  | 266 |  |
| `prestador_cnpj` / `prestador_nome` | text |  |  |  |  | 266 |  |
| `tomador_doc` / `tomador_nome` | text |  |  |  |  | 266 | CNPJ/CPF/NIF |
| `municipio`, `codigo_servico`, `descricao_servico` | text |  |  |  |  | 266 | cTribNac, xDescServ |
| `valor_servico`, `valor_liquido`, `valor_iss`, `valor_retencoes` | numeric(15,2) |  |  |  |  | 266 |  |
| `iss_retido` | boolean |  |  |  |  | 266 | tpRetISSQN 2/3 |
| `situacao` | text | ✔ | `'normal'` |  | normal / cancelada / substituida | 266 | pelos eventos |
| `situacao_em` | timestamptz |  |  |  |  | 266 |  |
| `xml` | text |  |  |  |  | 266 | não vem na lista (só em baixarXml) |
| `criado_em` / `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 266 |  |

**Índices:** `idx_nfse_doc_cliente_emissao` (cliente_id, data_emissao desc), `idx_nfse_doc_chave` (chave) (266)

**RLS:** habilitado (266) — `nfse_documento_sel`: for select using (cci_is_admin() or cci_pode_ver_cliente(cliente_id)). Sem policy de escrita: só a Edge `nfse-sync` (service_role) grava.

### `nfse_evento`

**Propósito:** Eventos de NFS-e recebidos na distribuição (101101 cancelamento, 105102 substituição, 305101 cancelamento por ofício…), guardados mesmo quando chegam antes da nota; a Edge aplica a situação em `nfse_documento`.  
**Migrations:** 266

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 266 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE; UQ (cliente_id, chave, tipo_evento) |  | 266 |  |
| `chave` | text | ✔ |  |  |  | 266 | chave da NFS-e |
| `tipo_evento` | text | ✔ |  |  |  | 266 | 6 dígitos |
| `nsu` | bigint |  |  |  |  | 266 |  |
| `data_evento` | timestamptz |  |  |  |  | 266 |  |
| `xml` | text |  |  |  |  | 266 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 266 |  |

**RLS:** habilitado (266) — `nfse_evento_sel`: mesma regra de `nfse_documento`. Escrita só service_role.

### `nfse_sync_empresa`

**Propósito:** Último NSU lido do ADN e situação da última sincronização de NFS-e, por empresa (trava de 10 min em `em_andamento_desde`).  
**Migrations:** 266

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `cliente_id` | uuid | ✔ |  | PK → clientes(id) ON DELETE CASCADE |  | 266 |  |
| `ultimo_nsu` | bigint | ✔ | `0` |  |  | 266 |  |
| `em_andamento_desde` | timestamptz |  |  |  |  | 266 | trava |
| `ultimo_sync_em` | timestamptz |  |  |  |  | 266 |  |
| `ultimo_ok` | boolean |  |  |  |  | 266 |  |
| `mensagem` | text |  |  |  |  | 266 | resultado ou erro (ex.: sem certificado) |
| `novas` | int | ✔ | `0` |  |  | 266 |  |
| `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 266 |  |

**RLS:** habilitado (266) — `nfse_sync_empresa_sel`: mesma regra de `nfse_documento`. Escrita só service_role.

**Funções / cron (266):** `cci_nfse_sync_disparar()` (security definer, sem execute para public/anon/authenticated) chama a Edge `nfse-sync` (pg_net, service_role_key do Vault) uma vez por rede com empresa ativa cuja raiz de CNPJ tem certificado válido em `nf_certificado`; job `nfse_sync` às 07h, 12h e 18h de Brasília (`41 10,15,21 * * *`).

### `nfse_etiqueta`

**Propósito:** Catálogo **global** de etiquetas das NFS-e de serviços ("Lançado no sistema", "Sem boleto", "Pago", "Conferir" — semeadas na 270). Só a CCI cria/edita/exclui.  
**Migrations:** 270

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 270 |  |
| `nome` | text | ✔ |  | UQ `lower(btrim(nome))` | 1–40 caracteres | 270 |  |
| `cor` | text | ✔ | `'cinza'` |  | verde, ambar, azul, vermelho, roxo, laranja, turquesa, cinza | 270 | classes em `utils/etiquetasNfse.js` |
| `ordem` | int | ✔ | `0` |  |  | 270 | ordem na lista |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 270 |  |

**RLS:** habilitado (270) — `nfse_etiqueta_sel`: CCI ou qualquer cliente logado (JWT com `chave_api_id`/`as_rede_id`); `nfse_etiqueta_adm` (all): `cci_is_admin()`. Sem acesso do anon.

### `nfse_documento_etiqueta`

**Propósito:** Etiqueta aplicada numa NFS-e. `cliente_id` repetido da nota para a RLS.  
**Migrations:** 270

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `documento_id` | uuid | ✔ |  | PK, FK → nfse_documento(id) ON DELETE CASCADE |  | 270 |  |
| `etiqueta_id` | uuid | ✔ |  | PK, FK → nfse_etiqueta(id) ON DELETE CASCADE |  | 270 | excluir a etiqueta a tira das notas |
| `cliente_id` | uuid | ✔ |  | FK → clientes(id) ON DELETE CASCADE |  | 270 | = `nfse_documento.cliente_id` (conferido no insert) |
| `criado_por` | uuid |  | `cci_jwt_usuario_id()` |  |  | 270 |  |
| `criado_por_nome` | text |  |  |  |  | 270 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 270 |  |

**RLS:** habilitado (270) — select/delete: `cci_is_admin() or cci_pode_ver_cliente(cliente_id)`; insert: o mesmo **e** `cliente_id` igual ao da nota (`exists` em `nfse_documento`). Sem update.

### `bpo_cartao_catalogo`

**Propósito:** Catálogo global de adquirentes, bandeiras e modalidades de cartão.  
**Migrations:** 178, 179

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 178 |  |
| `tipo` | text | ✔ |  |  |  | 178 |  |
| `nome` | text | ✔ |  |  |  | 178 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 178 |  |

**Constraints de tabela:**
- `unique (tipo, nome)` (178)
- `constraint bpo_cartao_catalogo_tipo_check check (tipo in ('adquirente', 'bandeira', 'modalidade'))` (179)

**RLS:** habilitado (178)
- `bpo_cartao_catalogo_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (178)

### `bpo_layout_arquivo_cartao`

**Propósito:** Modelos de layout (mapeamento de colunas) de arquivos de vendas de cartão por adquirente.  
**Migrations:** 204

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 204 |  |
| `nome` | text | ✔ |  |  | CHECK (char_length(trim(nome)) between 2 and 80) | 204 |  |
| `adquirente` | text |  |  |  |  | 204 |  |
| `mapeamento` | jsonb | ✔ | `'{}'::jsonb` |  |  | 204 |  |
| `colunas` | text[] | ✔ | `'{}'` |  |  | 204 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 204 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 204 |  |

**Constraints de tabela:**
- `unique (nome)` (204)

**RLS:** habilitado (204)
- `bpo_layout_arquivo_cartao_adm`: for all using (cci_is_admin()) with check (cci_is_admin()) (204)

### bpo_cp_recorrentes / bpo_cp_recorrente_lancamentos / bpo_cp_recorrente_avisos
Contas recorrentes do BPO › Contas a pagar (lembretes da CCI para lançar no sistema). **Migration:** 256 (aplicada em 07/12/2026; testada com rollback e na tela — cadastro, contador do cabeçalho, bloco do topo, marcação e exclusão).

`bpo_cp_recorrentes`: `id` uuid PK · `cliente_id` FK clientes (cascade) · `descricao` text NN (1–200) · `fornecedor` text (≤ 200) · `valor_previsto` numeric(14,2) ≥ 0 · `frequencia` ∈ {dias_mes, dias_semana, dias_ano} · `dias_mes` smallint[] (1–31) · `dias_semana` smallint[] (isodow 1–7) · `dias_ano` text[] (`MM-DD`, CHECK por regex) · `antecedencia_dias` smallint 0–31 (default 3) · `observacao` (≤ 500) · `ativo` · `inicio` date (default hoje em Brasília) · `criado_por` (default `cci_jwt_usuario_id()`), `criado_por_nome`, `criado_em`, `atualizado_em` (trigger). CHECK `bpo_cp_recorrentes_tem_dia`: a lista da frequência não pode ser vazia. Índice parcial `(cliente_id) where ativo`.

`bpo_cp_recorrente_lancamentos`: `recorrente_id` FK (cascade) · `vencimento` date (data da ocorrência) · `situacao` ∈ {lancado, nao_havera} · `valor` numeric ≥ 0 · `observacao` ≤ 500 · `marcado_por` (default JWT), `marcado_por_nome`, `marcado_em`. **Único** `(recorrente_id, vencimento)`; sem linha = pendente.

`bpo_cp_recorrente_avisos`: PK `(recorrente_id, vencimento)`, `avisado_em` — o que o job já avisou no sino.

- **RLS:** recorrentes = `for all` `cci_is_admin() and exists (clientes c where c.id = cliente_id)` (o EXISTS aplica o escopo de redes via `clientes_sel`); lançamentos = admin + EXISTS na conta; avisos = só SELECT para admin (escrita só pela função). `authenticated`: CRUD nas duas primeiras, SELECT em avisos; sem `anon`. Recorrentes e lançamentos no `supabase_realtime`.
- **Funções:** `bpo_cp_recorrente_no_dia(r, data)` (mesma regra de `cci_rotina_no_dia`); `bpo_cp_recorrentes_avisar()` SECURITY DEFINER (revogada de public/anon/authenticated) — chamada pelo pg_cron `bpo-cp-recorrentes-avisos` (`*/30 * * * *`), só a partir das 07:00 de Brasília; notifica via `cci_notificar` os `cci_admins_com_permissao('bpo_contas_pagar')` que passam em `cci_acesso_ve_empresa` (escopo só do N1).

### cci_caixa_adm_conciliacao / cci_caixa_adm_conciliacao_item
Conciliação do Caixa Administrativo (entradas × saídas de uma conta caixa Webposto). **Migrations:** 252 (aplicada em 04/12/2026; testada com rollback e na tela — conciliar, detalhe e desfazer), 260 (acesso do cliente).

`cci_caixa_adm_conciliacao` (cabeçalho): `id` uuid PK · `chave_api_id` uuid NN FK → chaves_api (cascade) · `empresa_codigo`, `conta_codigo` bigint NN · `total_entradas`, `total_saidas` numeric(14,2) · `observacao` text · `criado_por` uuid default `cci_jwt_usuario_id()` · `criado_por_nome` text · `criado_em` timestamptz · `criado_por_tipo` text default `cci_jwt_tipo()` ('admin' | 'cliente'; as antigas = 'admin') (260).

`cci_caixa_adm_conciliacao_item`: `id` uuid PK · `conciliacao_id` FK (cascade) · `chave_api_id` FK · `empresa_codigo`, `conta_codigo` · `item_chave` text NN (`m:<movimentoContaCodigo>` ou `m:<mov>:s:<sangriaCodigo>`) · `lado` ∈ {entrada, saida} · `movimento_conta_codigo`, `sangria_codigo` bigint · `data` date NN · `valor` numeric NN · `descricao` text (data/valor/descrição do momento da conciliação: os lançamentos vêm da API Quality, não do banco).

- **Único:** `(chave_api_id, item_chave)` — um lançamento só entra em uma conciliação. Índices `(chave_api_id, conta_codigo, data)` e `(conciliacao_id)`.
- **RLS (as duas):** `for all using/with check (cci_is_admin() and cci_admin_ve_rede(chave_api_id, null))` (252) **+ cliente (260):** helper `cci_caixa_adm_cliente_pode(chave_api_id, empresa_codigo)` = JWT `cci_tipo = 'cliente'` com a permissão `caixa_administrativo`, `chave_api_id` = a do JWT e empresa liberada (`cci_webposto_empresas_liberadas`). Cabeçalho: select (pode); insert (pode + `criado_por_tipo = 'cliente'` + `criado_por` = usuário do JWT); delete (pode + `criado_por_tipo = 'cliente'` — conciliação da CCI só a CCI desfaz). Item: select (pode); insert (pode + cabeçalho do cliente na mesma rede/empresa); delete pelo cascade. `authenticated`: select/insert/delete; sem `anon`. A 260 também recria `cci_permissao_rotulo` com `caixa_administrativo` no lado cliente.
- **RPC** `cci_caixa_adm_conciliar(p_chave_api_id, p_empresa_codigo, p_conta_codigo, p_itens jsonb, p_observacao, p_criado_por_nome) → uuid` — SECURITY INVOKER (vale a RLS), grava cabeçalho + itens numa transação, exige ≥1 entrada e ≥1 saída; item repetido → 23505. Desfazer = `delete` do cabeçalho (cascade).

### boavista_eextrato_config
Credenciais da API Boa Vista e-extrato por rede (Diagnosticar › API Boa Vista). **Migration:** 251 (aplicada em 03/12/2026; front publicado na 1.35.0).

| Coluna | Tipo | Observação |
|---|---|---|
| `id` | uuid PK | |
| `chave_api_id` | uuid FK → chaves_api (cascade) | rede Webposto (XOR com `as_rede_id`) |
| `as_rede_id` | uuid FK → as_rede (cascade) | rede Autosystem |
| `chave_acesso`, `chave_secreta` | text | **segredos**: sem SELECT para `authenticated` (grant por coluna) |
| `url_base` | text | default `https://integracao.eextrato.com.br/conciliador/rest`; check só domínio `eextrato.com.br` (anti-SSRF) |
| `lojas` | jsonb | `{ "<cliente_id>": "<codigoLoja>" }` |
| `ativo` | boolean | |
| `tem_credencial` | boolean gerada | as duas chaves preenchidas |
| `ultimo_teste_em/_ok/_msg` | | resultado do último "Testar conexão" |
| `criado_em`, `atualizado_em`, `atualizado_por` | | |

- Únicos parciais: um registro por `chave_api_id` e por `as_rede_id`.
- **RLS:** select só `cci_is_admin()`; **sem policy de escrita** — gravação só pela Edge Function `boavista-eextrato` (service_role).

---
## 8. NF / Manifestação

### `nf_manifestacao`

**Propósito:** Notas fiscais a manifestar (Webposto: Quality NOTA_MANIFESTACAO; Autosystem: `nfe_manifestacao` do ERP), com fluxo de status do portal (pendente → enviada → lançada/devolvida). Desde a 261 as notas chegam pela Edge `nf-manifestacao-sync` (servidor) e o status só muda por RPC.  
**Migrations:** 061, 062, 119, 168, 219, 261, 262, 263

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 061 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 061 |  |
| `empresa_codigo` | int |  |  |  |  | 061 |  |
| `manifestacao_codigo` | int |  |  |  |  | 061 |  |
| `chave_documento` | text | ✔ |  |  |  | 061 |  |
| `cnpj_fornecedor` | text |  |  |  |  | 061 |  |
| `razao_social_fornecedor` | text |  |  |  |  | 061 |  |
| `data_emissao` | date |  |  |  |  | 061 |  |
| `valor` | numeric(14,2) |  |  |  |  | 061 |  |
| `situacao_manifestacao` | int |  |  |  |  | 061 |  |
| `motivo_manifestacao` | text |  |  |  |  | 061 |  |
| `compra_codigo` | int |  |  |  |  | 061 |  |
| `codigo_quality` | int |  |  |  |  | 061 |  |
| `protocolo_manifestacao` | text |  |  |  |  | 061 |  |
| `tipo_destinacao` | text |  |  |  | CHECK (tipo_destinacao in ('estoque', 'uso_consumo')) | 061 |  |
| `status_portal` | text | ✔ | `'pendente'` |  | CHECK (status_portal in ('pendente', 'em_preenchimento', 'enviada', 'lancada', 'devolvida')) | 061 |  |
| `observacao_cliente` | text |  |  |  |  | 061 |  |
| `motivo_devolucao` | text |  |  |  |  | 061 |  |
| `enviada_em` | timestamptz |  |  |  |  | 061 |  |
| `lancada_em` | timestamptz |  |  |  |  | 061 |  |
| `lancada_por` | uuid |  |  |  |  | 061 |  |
| `devolvida_em` | timestamptz |  |  |  |  | 061 |  |
| `devolvida_por` | uuid |  |  |  |  | 061 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 061 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 061 |  |
| `motivo_sem_boleto` | text |  |  |  |  | 062 |  |
| `motivo_devol_nf` | text |  |  |  |  | 168 |  |
| `motivo_devol_boleto` | text |  |  |  |  | 168 |  |
| `enviada_por` | uuid |  |  |  |  | 261 | usuário cliente que enviou |
| `lancamento_ref` | text |  |  |  |  | 261 | nº da entrada informado pela CCI (ou do ERP) |
| `lancada_origem` | text |  |  |  | CHECK in ('manual','erp') | 261 | `erp` = a sincronização achou a entrada no ERP |
| `lancada_conferencia` | text |  |  |  | CHECK in ('conferida','incompleta','sem') | 261 | como estava a conferência do cliente ao lançar |
| `status_antes_erp` | text |  |  |  |  | 261 | status antes do lançamento automático ("Reabrir" volta para ele) |
| `lancada_erp` | boolean |  |  |  |  | 261 | entrada no ERP? null = não verificada |
| `lancada_erp_ref` | text |  |  |  |  | 261 | nº da compra (Webposto) / `nfe.nota_fiscal` (Autosystem) |
| `lancada_erp_data` | date |  |  |  |  | 261 | data da entrada (Webposto) |
| `lancada_erp_usuario` | text |  |  |  |  | 261 | quem lançou no Webposto, quando a API informa |
| `erp_verificada_em` | timestamptz |  |  |  |  | 261 | |
| `sincronizada_em` | timestamptz |  |  |  |  | 261 | última vez que veio na sincronização |
| `dados_origem` | jsonb | ✔ | `'{}'` |  |  | 261 | campos crus da origem sem coluna própria |
| `lancamento_iniciado_por` | uuid |  |  |  |  | 262 | quem da CCI clicou "Começar lançamento"; vira `lancada_por` quando o ERP confirma |
| `lancamento_iniciado_por_nome` | text |  |  |  |  | 262 | |
| `lancamento_iniciado_em` | timestamptz |  |  |  |  | 262 | limpos quando a nota sai de `enviada` sem ser lançada (`trg_nf_manif_limpa_iniciado`) |
| `itens_informados` | int |  |  |  | CHECK 1..999 | 262 | quantos itens a nota tem, segundo o cliente |
| `xml_importado_em` | timestamptz |  |  |  |  | 263 | |
| `xml_origem` | text |  |  |  | CHECK in ('erp','anexo','arquivo','sefaz') | 263 | de onde veio o XML |

**Constraints de tabela:**
- `unique (cliente_id, chave_documento)` (061)
- `nf_manif_lancada_origem_check`, `nf_manif_lancada_conferencia_check` (261)

**Índices:** `idx_nf_manif_cliente_status` (cliente_id, status_portal) (061); `idx_nf_manif_data` (data_emissao desc) (061); `idx_nf_manif_verificar_erp` (cliente_id, data_emissao) where `lancada_erp is not true` (261)

**Triggers:**
- `trg_nf_manif_updated` — before update for each row → `update_updated_at()` (061) — seta `updated_at = now()`
- `trg_nf_manifestacao_guarda` — before update → `nf_manifestacao_guarda()` (261): fora das RPCs (flag `cci.nf_rpc`) e do service_role, barra mudar empresa/chave, status (exceto `pendente → em_preenchimento`), carimbos/motivos/campos de ERP e qualquer alteração com a nota `enviada`/`lancada`
- `trg_nf_manif_limpa_iniciado` — before update of status_portal → `nf_manifestacao_limpa_iniciado()` (262)
- `trg_nf_itens_informados_log` — after update of itens_informados → `nf_itens_informados_log()` (262): com a regra `travar_itens_incompletos`, grava o evento `itens_informados_alterado`
- `trg_nf_notificar_status` — after update of status_portal for each row → `nf_notificar_status()` (219; 261) — notifica mudanças de `status_portal`; desde a 261 **não** avisa reabertura (saindo de `lancada`) nem lançamento automático (`lancada_origem = 'erp'`); o aviso de devolução usa o motivo da NF/boleto

**RLS:** habilitado (119; refeita na 261)
- `nf_manif_sel` / `nf_manif_upd`: `cci_nf_pode_ver_cliente(cliente_id)` (261) — admin dentro do escopo de redes (238) ou cliente da empresa **com a permissão `notas_fiscais`**
- `nf_manif_ins` / `nf_manif_del`: `cci_is_admin() and cci_nf_pode_ver_cliente(cliente_id)` (261) — a sincronização grava com service_role
**Realtime:** publicada em `supabase_realtime` (218 (DO loop))

**RPCs (261):** `nf_enviar(p_id)` (cliente; valida produtos/destinação/NF/boleto), `nf_trazer_de_volta(p_id, p_motivo)` (cliente; `enviada → em_preenchimento`), `nf_lancar(p_id, p_lancamento_ref)`, `nf_devolver(p_id, p_motivos jsonb [{produto_id, motivo}], p_motivo_nf, p_motivo_boleto)`, `nf_reabrir(p_id)`, `nf_iniciar_lancamento(p_id, p_assumir)` (262; devolve `de_outro` quando outra pessoa já começou) (CCI: `cci_nf_admin_pode` = admin com `notas_fiscais` no escopo). Na 262 `nf_enviar` passou a respeitar `travar_itens_incompletos`, `nf_trazer_de_volta` recusa nota que a CCI começou a lançar e `nf_marcar_erp` grava `lancada_por` = quem começou; todas `SECURITY DEFINER`, `to authenticated`, gravam `nf_manifestacao_evento`. Servidor (só service_role): `nf_sync_upsert(p_rows jsonb)` (cria `pendente` / atualiza dados da origem; a manifestação não "volta" para 0), `nf_marcar_erp(p_lancadas jsonb, p_nao uuid[])` (grava `lancada_erp*` e lança as encontradas com `lancada_origem='erp'`).

### `nf_manifestacao_evento`

**Propósito:** Histórico de cada nota (quem fez o quê, quando).  
**Migrations:** 261

| Coluna | Tipo | NN | Default | PK/UQ/FK | Obs |
|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK | |
| `nf_manifestacao_id` | uuid | ✔ |  | → nf_manifestacao(id) ON DELETE CASCADE | |
| `tipo` | text | ✔ |  |  | `sincronizada` · `enviada` · `trazida_de_volta` · `lancada` · `lancada_erp` · `devolvida` · `reaberta` |
| `usuario_id` | uuid |  |  |  | `cci_jwt_usuario_id()`; null = servidor |
| `usuario_nome` | text |  |  |  | `cci_usuario_atual_nome()` |
| `detalhe` | jsonb | ✔ | `'{}'` |  | motivo, ref., conferência… |
| `criado_em` | timestamptz | ✔ | `now()` |  | |

**Índices:** `idx_nf_evento_nota` (nf_manifestacao_id, criado_em)  
**RLS:** `nf_evento_sel` select using `cci_pode_ver_manifestacao(nf_manifestacao_id)`; sem policies de escrita (só as RPCs, via `nf_registrar_evento`). Anon revogado.  
**Realtime:** publicada (261)

### `nf_manifestacao_sync_rede`

**Propósito:** Situação da sincronização no servidor por rede + liga/desliga da sincronização automática.  
**Migrations:** 261

| Coluna | Tipo | NN | Default | PK/UQ/FK | Obs |
|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK | |
| `chave_api_id` | uuid |  |  | UQ → chaves_api(id) ON DELETE CASCADE | XOR com `as_rede_id` |
| `as_rede_id` | uuid |  |  | UQ → as_rede(id) ON DELETE CASCADE | |
| `automatico` | boolean | ✔ | `false` |  | entra no cron de hora em hora (a 261 liga as redes que já tinham nota) |
| `em_andamento_desde` | timestamptz |  |  |  | trava (10 min) contra duas sincronizações juntas |
| `ultimo_sync_em`, `ultimo_ok`, `mensagem` | | | | | resultado da última |
| `novas`, `atualizadas`, `lancadas_erp`, `ignoradas` | int | | | | |
| `nao_atribuidas` | jsonb | ✔ | `'[]'` |  | notas do ERP sem empresa correspondente (até 200) |
| `atualizado_em` | timestamptz | ✔ | `now()` | | |

**Constraint:** `nf_sync_rede_xor` (exatamente uma das redes).  
**RLS:** `nf_sync_rede_sel` select: admin com `cci_admin_ve_rede` ou usuário com `notas_fiscais` e `cci_rede_bate`. Escrita: Edge (service_role) e RPC `nf_sync_definir_automatico(p_chave_api_id, p_as_rede_id, p_ligado)` (admin com `notas_fiscais`). Anon revogado.  
**Realtime:** publicada (261)

### `nf_manifestacao_produto`

**Propósito:** Produtos de uma NF a manifestar (destinação, bonificação, embalagem, produto novo).  
**Migrations:** 061, 063, 064, 121, 167, 217, 262, 277, 278

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 061 |  |
| `nf_manifestacao_id` | uuid | ✔ |  | → nf_manifestacao(id) ON DELETE CASCADE |  | 061 |  |
| `codigo_barras` | text |  |  |  |  | 061 |  |
| `codigo_interno` | text |  |  |  |  | 061 |  |
| `descricao` | text |  |  |  |  | 061 |  |
| `quantidade` | numeric(14,4) | ✔ | `1` |  |  | 061 |  |
| `valor_unitario` | numeric(14,4) | ✔ | `0` |  |  | 061 |  |
| `subtotal` | numeric(14,2) |  |  |  | GENERATED AS (round(quantidade * valor_unitario, 2)) STORED | 061 |  |
| `ordem` | int |  | `0` |  |  | 061 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 061 |  |
| `produto_novo` | boolean | ✔ | `false` |  |  | 063 |  |
| `tipo_destinacao` | text |  |  |  | CHECK (tipo_destinacao in ('estoque', 'uso_consumo')) | 064 |  |
| `bonificacao` | boolean | ✔ | `false` |  |  | 064 |  |
| `motivo_devolucao` | text |  |  |  |  | 167 |  |
| `embalagem_qtd` | numeric |  |  |  |  | 217 |  |
| `embalagem_tipo` | text |  |  |  |  | 217 |  |
| `unidades_por_embalagem` | numeric |  |  |  |  | 217 |  |
| `validade` | date |  |  |  |  | 262 | só mês/ano → último dia do mês |
| `observacao` | text |  |  |  |  | 262 | |
| `tanques` | jsonb |  |  |  | validado no trigger | 278 | combustível: `[{codigo, nome, capacidade, litros}]`, todos os tanques do produto na unidade; null = sem tanque |

**Constraints de tabela:**
- `constraint nf_produto_embalagem_valida check ( (embalagem_qtd is null and unidades_por_embalagem is null) or (embalagem_qtd > 0 and unidades_por_embalagem > 0) )` (217 via DO)

**Índices:** `idx_nf_manif_produto_nf` (nf_manifestacao_id) (061); `idx_nf_manif_produto_destinacao` (nf_manifestacao_id, tipo_destinacao) (064)

**Triggers:** `trg_nf_produto_guarda` (261: travado com a nota na CCI; motivo de devolução só da CCI); `trg_nf_produto_exige_erp` (262: com a regra `exigir_produto_erp`, item de estoque que não é produto novo precisa de `codigo_interno`; admin passa); `trg_nf_produto_tanques` (278: com `tanques`, valida a lista, faz `quantidade` = soma dos litros e zera a embalagem); `trg_nf_produto_valor_da_nota` (277; desde a 278 também quando `tanques` muda). Ordem alfabética: guarda → tanques → valor

**RLS:** habilitado (121)
- `nf_produto_tenant`: for all using (cci_pode_ver_manifestacao(nf_manifestacao_id)) with check (cci_pode_ver_manifestacao(nf_manifestacao_id)) (121)
**Realtime:** publicada em `supabase_realtime` (218 (DO loop))

### `nf_manifestacao_arquivo`

**Propósito:** Arquivos (bucket nfs-manifestacao) da NF: nota, boleto, fotos de produto/código de barras.  
**Migrations:** 061, 063, 121

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 061 |  |
| `nf_manifestacao_id` | uuid | ✔ |  | → nf_manifestacao(id) ON DELETE CASCADE |  | 061 |  |
| `tipo` | text | ✔ |  |  |  | 061 |  |
| `storage_path` | text | ✔ |  |  |  | 061 |  |
| `nome_original` | text |  |  |  |  | 061 |  |
| `tamanho_bytes` | int |  |  |  |  | 061 |  |
| `mime_type` | text |  |  |  |  | 061 |  |
| `uploaded_at` | timestamptz |  | `now()` |  |  | 061 |  |
| `produto_id` | uuid |  |  | → nf_manifestacao_produto(id) ON DELETE CASCADE |  | 063 |  |

**Constraints de tabela:**
- `constraint nf_manifestacao_arquivo_tipo_check check (tipo in ('nota_fiscal', 'boleto', 'foto_produto', 'foto_codigo_barras'))` (063)
- `constraint nf_manifestacao_arquivo_produto_id_check check ( (tipo in ('foto_produto', 'foto_codigo_barras') and produto_id is not null) or (tipo in ('nota_fiscal', 'boleto') and produto_id is null) )` (063)

**Índices:** `idx_nf_manif_arquivo_nf` (nf_manifestacao_id) (061); `idx_nf_manif_arquivo_produto` (produto_id) (063)

**RLS:** habilitado (121)
- `nf_arquivo_tenant`: for all using (cci_pode_ver_manifestacao(nf_manifestacao_id)) with check (cci_pode_ver_manifestacao(nf_manifestacao_id)) (121)
**Realtime:** publicada em `supabase_realtime` (218 (DO loop))

### `nf_manifestacao_xml_item`

**Propósito:** Itens do XML da NF-e, ligados a um item conferido, com o fator e "Não veio".  
**Migrations:** 263, 277

| Coluna | Tipo | NN | Default | Obs |
|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |
| `nf_manifestacao_id` | uuid | ✔ |  | FK cascade; UQ com `n_item` |
| `n_item`, `codigo_fornecedor`, `ean`, `ean_trib`, `descricao`, `ncm`, `cfop`, `unidade` | | | | do `<det>/<prod>` |
| `quantidade` numeric(14,4), `valor_unitario` numeric(16,6), `valor_total` numeric(14,2) | | ✔ | 0 | |
| `unidade_trib`, `quantidade_trib` numeric(14,4) | | | | uTrib/qTrib (277): acha as unidades por caixa |
| `valor_nota` | numeric(14,2) |  |  | quanto o item pesa no total da nota: produtos − desconto + frete, seguro, outras, IPI, II e ST (277) |
| `produto_id` | uuid |  |  | → nf_manifestacao_produto ON DELETE SET NULL |
| `fator` | numeric(14,4) | ✔ | 1 | unidades por unidade do XML (CHECK > 0) |
| `vinculo_origem` | text |  |  | `manual` (CCI) · `de_para` (vínculo da rede) · `erp` (sugestão Autosystem) · `ean` · `cliente` |
| `nao_veio` | boolean | ✔ | false | |
| `sugestao_codigo`, `sugestao_descricao`, `sugestao_fator` | | | | Autosystem `produto_fornec` (Edge nf-xml) |

**RLS:** `nf_xml_item_sel` select via `cci_pode_ver_manifestacao`; sem policy de escrita (só RPCs). Anon revogado. **Realtime:** publicada.

### `nf_produto_vinculo`

**Propósito:** De-para por rede: produto do fornecedor (CNPJ + cProd) → produto do ERP (`codigo_erp`, que casa com `nf_manifestacao_produto.codigo_interno`) + fator. Gravado por `nf_xml_vincular` (CCI).  
**Migrations:** 263

`chave_api_id` / `as_rede_id` (XOR) · `cnpj_fornecedor` · `codigo_fornecedor` · `codigo_erp` · `descricao_erp` · `fator` · `atualizado_em` · `atualizado_por_nome`. Únicos parciais por rede (`uq_nf_produto_vinculo_wp/_as`). **RLS:** select admin no escopo ou `cci_rede_bate`; escrita só pela RPC.

**Funções (263):** `nf_xml_ligar(p_nf)` (interna: 1º vínculo da rede → 2º sugestão do ERP → 3º EAN/cEANTrib = código lido, sem zeros à esquerda via `nf_gtin`; fator da embalagem lembrada quando leu o código da unidade), trigger `trg_nf_produto_religar_xml` (after insert/update de código no produto). RPCs `nf_xml_importar(p_nf, p_chave, p_itens, p_origem)` (confere a chave; substitui os itens), `nf_xml_vincular(p_xml_item, p_produto, p_fator)` (CCI; grava o vínculo), `nf_xml_ligar_item(p_xml_item, p_produto)` e `nf_xml_nao_veio(p_xml_item, p_nao_veio)` (cliente na conferência ou CCI), `nf_xml_religar(p_nf)`; servidor: `nf_xml_sugestoes_erp(p_nf, p_itens)`. Quem mexe: `nf_xml_pode_mexer` — CCI até lançar, cliente enquanto a nota está com ele. A guarda de `nf_manifestacao` passou a proteger `xml_importado_em`/`xml_origem`; `nf_regras_rede` ganhou `conferencia_xml` (e `nf_regras_salvar` o 5º parâmetro); `nf_enviar` exige todo item do XML ligado ou "não veio" quando a regra está ligada e há XML.

**Funções (277):** `nf_xml_ligar_item(p_xml_item, p_produto, p_fator default null)` (ganhou o fator) e `nf_certificado_da_nota(p_nf)` (só sim/não para quem vê a nota), ambas para `authenticated`; gatilhos `trg_nf_xml_item_valor` (ao ligar) e `trg_nf_produto_valor_da_nota` (ao mudar a quantidade) gravam `nf_manifestacao_produto.valor_unitario` = `valor_nota` (ou `valor_total`) ÷ `quantidade`; ao desligar volta a 0; `nf_tem_certificado_valido(p_cliente_id)` interna. `nf_enviar` exige todos os itens do XML resolvidos também quando a empresa tem certificado válido (exceto nota devolvida).

### `nf_certificado`

**Propósito:** Certificado A1 por **raiz de CNPJ** (8 dígitos; vale para matriz e filiais) — só metadados. Arquivo (.pfx em base64) e senha no **Vault** (`nf_cert_pfx_<raiz>`, `nf_cert_senha_<raiz>`).  
**Migrations:** 264

`id` · `raiz` (UQ, CHECK 8 dígitos) · `cnpj` (CHECK 14 dígitos) · `titular` · `validade` · `uf` · `atualizado_em` · `atualizado_por_nome`. **RLS:** select só `cci_is_admin()`; escrita só pelas funções `nf_certificado_salvar(...)`, `nf_certificado_obter(p_raiz)` (devolve pfx e senha decifrados) e `nf_certificado_excluir(p_raiz)` — todas `SECURITY DEFINER` com `search_path = public, vault`, **só service_role** (Edge `nf-sefaz`/`nf-xml`/`nf-manifestacao-sync`/`nfse-sync`). Cada uso vai para `nf_certificado_uso` (267).

### `nf_sefaz_nota`

**Propósito:** O que o portal fez na SEFAZ por nota. PK `nf_manifestacao_id` (FK cascade). `ciencia_em`, `ciencia_protocolo`, `ciencia_automatica`, `confirmacao_em`, `confirmacao_protocolo`, `recusa` (última recusa cStat + motivo), `consulta_em` (limite 1 consulta/min por nota), `consulta_resultado`, `xml_em`. Não altera `nf_manifestacao.situacao_manifestacao` (que é do ERP). **RLS:** select via `cci_pode_ver_manifestacao`; escrita service_role. **Realtime:** publicada. **Migrations:** 264

### `nf_sefaz_bloqueio`

`cnpj` (PK) · `bloqueado_ate` · `motivo` — CNPJ que a SEFAZ mandou esperar (cStat 656, consumo indevido; 1 h). RLS ligada **sem policies** (só service_role). **Migrations:** 264

`nf_regras_rede.ciencia_automatica` (264, desligada) e `nf_regras_salvar` com o 6º parâmetro `p_ciencia_automatica`.

### `nf_certificado_uso`

**Propósito:** Registro de uso do certificado A1 (DECISIONS D35): cada vez que uma Edge Function abre o certificado de uma raiz e fala com a SEFAZ ou com o ADN, e o cadastro/remoção do certificado. É o registro que o contrato de BPO promete entregar ao cliente (data, hora, usuário e finalidade).  
**Migrations:** 267

`id` (bigint identity) · `criado_em` · `raiz` (CHECK 8 dígitos) · `cnpj` (CHECK 14 dígitos ou null) · `cliente_id` · `finalidade` (CHECK: `ciencia`, `confirmacao`, `consulta_xml`, `nfse_distribuicao`, `nfse_pdf`, `nfse_diagnostico`, `cadastro`, `remocao`) · `resultado` (CHECK: `ok`, `recusado`, `erro`) · `automatico` · `usuario_id` · `usuario_nome` · `usuario_tipo` (CHECK: `admin`, `cliente`, `sistema`) · `nf_manifestacao_id` · `nfse_documento_id` · `chave` · `detalhe` (≤ 500, protocolo / cStat + motivo / resumo da execução). **Sem FKs de propósito** (apagar nota, empresa ou certificado não mexe no registro). Índices: `(raiz, criado_em desc)`, `(criado_em desc)`, `(nf_manifestacao_id)` parcial. **RLS:** select `cci_is_admin()`; anon/authenticated sem escrita (inclusão só service_role, pelas Edge `nf-sefaz`, `nf-xml`, `nf-manifestacao-sync`, `nfse-sync`). **Só inclusão:** triggers `trg_nf_certificado_uso_imutavel` (before update/delete, por linha) e `trg_nf_certificado_uso_sem_truncate` (before truncate) chamam `nf_certificado_uso_imutavel()`, que recusa.

### `bpo_cobranca_termo` · `bpo_cobranca_conta` · `bpo_cobranca_nota_excluida` · `bpo_cobranca_demonstrativo` · `bpo_cobranca_usuario_cci` · `bpo_cobranca_titulo`

**Propósito:** Demonstrativo mensal de cobrança do BPO por empresa (DECISIONS D38 e D39): parcela fixa + contas bancárias conciliadas + notas lançadas no período de apuração por usuário da CCI.  
**Migrations:** 272, 273, 274, 275

- **`bpo_cobranca_termo`** (PK `cliente_id` → clientes ON DELETE CASCADE): `ativo` · `data_inicio` · `data_fim` (CHECK ≥ início) · `dia_fim_periodo` (1–28, default 20) · `parcela_fixa` jsonb `[{descricao, valor}]` · `preco_conta` · `preco_conta_automatica` · `preco_nota` (≥ 0) · `observacoes` · `atualizado_em` · `atualizado_por_nome`.
- **`bpo_cobranca_conta`**: `id` · `cliente_id` · `banco` (1–80) · `agencia` · `conta` · `tipo` (CHECK `corrente`/`aplicacao`/`automatica`) · `data_inicio` · `data_fim` (CHECK ≥ início) · `atualizado_em` · `atualizado_por_nome`.
- **`bpo_cobranca_nota_excluida`** (PK `nf_manifestacao_id` → nf_manifestacao ON DELETE CASCADE): `cliente_id` (carimbado pelo banco com a empresa da nota) · `motivo` (3–300) · `criado_em` · `criado_por_nome`. Sem UPDATE.
- **`bpo_cobranca_demonstrativo`**: `id` · `cliente_id` · `competencia` (1º dia do mês) · `periodo_de` · `periodo_ate` · `total` · `dados` jsonb (fotografia do cálculo + cabeçalho) · `emitido_em` · `emitido_por_nome`. UNIQUE `(cliente_id, competencia)`. Sem UPDATE (corrigir = excluir e emitir de novo).

**RLS:** as quatro com `cci_cobranca_pode(cliente_id)` — admin **N3 ou com a permissão `contratos`** (273: o N3 tem todas as permissões pela regra do portal, mas elas não vão no token) e a empresa no escopo de redes dele (`cci_acesso_ve_empresa`). `revoke all` de public/anon/authenticated e grants só do necessário (termo/conta: select, insert, update, delete; nota excluída e demonstrativo: select, insert, delete). Cliente não lê. Trigger `bpo_cobranca_carimbo` (before insert/update) grava quem e quando pelo banco.

- **`bpo_cobranca_usuario_cci`** (274): `id` · `chave_api_id` **XOR** `as_rede_id` (ON DELETE CASCADE) · `usuario` (1–120, como aparece no ERP) · `usuario_norm` (= `cci_norm_usuario(usuario)`, pelo trigger `bpo_cobranca_usuario_cci_carimbo`) · `criado_em` · `criado_por_nome`. UNIQUE `(coalesce(chave_api_id, as_rede_id), usuario_norm)`. Sem UPDATE. RLS por `cci_cobranca_pode_rede(chave_api_id, as_rede_id)` (admin N3 ou com `contratos`, que enxergue a rede — `cci_admin_ve_rede`); `revoke all` + grant de select, insert, delete.

- **`bpo_cobranca_titulo`** (275): `id` · `cliente_id` · `referencia` ("Referência" do título no Webposto ou, sem ela, `A:<auditoriaCodigo>:<sequencia>`) · `numero` · `parcela` · `parcelas` · `fornecedor` · `plano_conta` · `descricao` · `valor` · `data_movimento` · `vencimento` · `lancado_por` (usuário do ERP) · `lancado_em` · `excluido_erp_em` · `cobrar` (default false) · `cobrar_alterado_em` · `cobrar_alterado_por_nome` · `sincronizado_em`. UNIQUE `(cliente_id, referencia)`. Gravada só pelo servidor (Edge `bpo-titulos-cci`, service_role); `authenticated` tem select e **update só da coluna `cobrar`**; RLS `cci_cobranca_pode(cliente_id)`; trigger `bpo_cobranca_titulo_carimbo` carimba quem mudou `cobrar`. **276:** `servico` (boolean, default false: o título era lançamento de serviço) · `servico_alterado_em` · `servico_alterado_por_nome`; `authenticated` também atualiza `servico`; o mesmo trigger carimba. A Edge não envia `servico` no upsert (a escolha fica ao reler).
- **`bpo_cobranca_termo.preco_titulo`** (275): preço por título sem nota cobrado (≥ 0, default 0).

**Funções:**
- `bpo_cobranca_titulos(p_cliente, p_de, p_ate)` (275, security definer, porta `cci_cobranca_pode`): títulos com dia de inclusão (Brasília) no período, não excluídos no ERP, lançados por usuário da lista `bpo_cobranca_usuario_cci` da rede. **Sem uso** desde o teste de 22/12/2026: a tela lista todos os títulos lendo `bpo_cobranca_titulo` direto (RLS `cci_cobranca_pode`).
- `bpo_cobranca_notas(p_cliente, p_de, p_ate)` (272; recriada na 274 como **security definer**, com a porta `cci_cobranca_pode(p_cliente)` — sem ela não devolve linha): notas `lancada` cuja data de lançamento = `coalesce(lancada_erp_data, lancada_em em Brasília)` cai no período, com `excluida`, `motivo_exclusao`, `lancado_por` (usuário do ERP ou, na marcação manual, o usuário do portal) e `da_cci` (usuário do ERP na lista da rede; ou marcação manual por admin).
- `bpo_cobranca_usuarios_erp(p_chave, p_as)` (274, security definer, porta `cci_cobranca_pode_rede`): usuários vistos em `lancada_erp_usuario` das notas da rede (`notas`, `ultima`) unidos aos cadastrados (`cadastro_id`).
- `cci_norm_usuario(text)` (274, immutable): minúsculo, sem acento, espaços simples; null se vazio.
- `execute` das três de dados revogado de public/anon; grant a `authenticated`.

### `nf_prazo_alerta`

**Propósito:** Notas já avisadas do fim do prazo legal de manifestação (DECISIONS D36), uma vez por público.  
**Migrations:** 268

`nf_manifestacao_id` (→ nf_manifestacao ON DELETE CASCADE) · `publico` (CHECK `cliente`/`cci`) · `alertado_em`. PK `(nf_manifestacao_id, publico)`. RLS ligada **sem policies** (só o job escreve).

**Função / cron (268):** `nf_alertar_prazo_manifestacao(p_prazo_dias = 90, p_antecedencia = 5)` (security definer, sem execute para public/anon/authenticated): notas com prazo (`data_emissao + 90`) entre hoje e hoje + 5 (Brasília), sem manifestação no ERP (`situacao_manifestacao` 0/null) e sem Confirmação pelo portal (`nf_sefaz_nota.confirmacao_em`). Cliente: status `pendente`/`em_preenchimento`/`devolvida`, uma notificação por empresa (`cci_usuarios_da_empresa(..., 'notas_fiscais')`, link da lista de notas). CCI: status `enviada`, uma notificação para `cci_admins_com_permissao('notas_fiscais')`. Marca em `nf_prazo_alerta` mesmo se o aviso falhar. Job `nf-alerta-prazo-manifestacao` às 08h10 de Brasília (`10 11 * * *`).

### `nf_fornecedor_combustivel`

**Propósito:** Distribuidoras de combustível por rede (raiz de CNPJ): as notas delas têm o prazo de manifestação do Anexo II do Ajuste SINIEF 7/2005 (DECISIONS D37).  
**Migrations:** 269

`id` · `chave_api_id` / `as_rede_id` (XOR, FKs cascade) · `cnpj_raiz` (CHECK 8 dígitos) · `nome` · `criado_em` · `criado_por_nome`. Únicos parciais por rede (`uq_nf_forn_comb_wp/_as`). **RLS:** select admin no escopo (`cci_admin_ve_rede`) ou `cci_rede_bate`; sem escrita direta — RPC `nf_combustivel_fornecedor_salvar(p_chave_api_id, p_as_rede_id, p_cnpj, p_nome, p_incluir)` (só admin com `notas_fiscais` no escopo da rede; auditoria em `nf_regras_auditoria`, campo `fornecedor_combustivel`).

**Funções (269):** `cci_uf_codigo_ibge(p_uf)` (immutable); `nf_prazo_manifestacao_dias(p_cliente_id, p_cnpj_fornecedor, p_chave)` (security definer, execute authenticated/service_role): 20 (fornecedor de combustível da rede, UF do emitente — 2 primeiros dígitos da chave — igual à UF da empresa, ou UF desconhecida) / 35 (UF diferente) / 90 (demais); `nf_prazos_manifestacao(p_cliente_ids uuid[])` (security invoker — RLS de `nf_manifestacao`): prazo das notas com o cliente, para o selo. `nf_alertar_prazo_manifestacao` passou a ter só `p_antecedencia` (default 5) e a usar `nf_prazo_manifestacao_dias`.

### `nf_produto_embalagem`

**Propósito:** Embalagem lembrada pela rede: código de barras → tipo + unidades (ex.: caixa com 12). A busca de produto do cliente já abre com "1 caixa × N".  
**Migrations:** 262

| Coluna | Tipo | NN | Default | Obs |
|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |
| `chave_api_id` / `as_rede_id` | uuid |  |  | XOR (`nf_produto_embalagem_xor`), FK cascade |
| `codigo_barras` | text | ✔ |  | só dígitos; únicos por rede (`uq_nf_produto_embalagem_wp/_as`, parciais) |
| `embalagem_tipo` | text | ✔ | `'caixa'` | |
| `unidades` | int | ✔ |  | CHECK 2..10000 |
| `atualizado_em`, `atualizado_por` | | | | |

**RLS:** `nf_produto_embalagem_sel` select `cci_is_admin() or cci_rede_bate(...)`; escrita só pela RPC `nf_embalagem_lembrar(p_cliente_id, p_codigo, p_tipo, p_unidades)` (`SECURITY DEFINER`, exige `cci_nf_pode_ver_cliente`). Anon revogado.

### `nf_regras_rede`

**Propósito:** Regras da conferência por rede. Sem linha = tudo desligado.  
**Migrations:** 262

| Coluna | Tipo | NN | Default | Obs |
|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |
| `chave_api_id` / `as_rede_id` | uuid |  |  | UQ, XOR (`nf_regras_rede_xor`) |
| `travar_itens_incompletos` | boolean | ✔ | `false` | `nf_enviar` exige `itens_informados` = itens conferidos |
| `exigir_produto_erp` | boolean | ✔ | `false` | trigger `trg_nf_produto_exige_erp` |
| `atualizado_em`, `atualizado_por_nome` | | | | |

**RLS:** `nf_regras_rede_sel` select admin no escopo (`cci_admin_ve_rede`) ou `cci_rede_bate`. Escrita só por `nf_regras_salvar(p_chave_api_id, p_as_rede_id, p_travar_itens, p_exigir_produto_erp)` (admin com `notas_fiscais`), que grava cada mudança em `nf_regras_auditoria` (campo, de/para, quem, quando; select só admin). Leitura interna: `nf_regras_do_cliente(p_cliente_id)` (definer, sem grant). **Realtime:** publicada.

---
## 9. LMC (gerencial)

### `lmc_real`

**Propósito:** Ajustes do LMC gerencial: estoque escritural real por tanque/produto, empresa+dia.  
**Migrations:** 212, 213, 239

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 212 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 212 |  |
| `data` | date | ✔ |  |  |  | 212 |  |
| `produto_chave` | text | ✔ |  |  |  | 212 |  |
| `escritural_tanques` | jsonb | ✔ | `'{}'::jsonb` |  |  | 212 |  |
| `escritural_produto` | numeric |  |  |  |  | 212 |  |
| `motivo` | text |  |  |  |  | 212 |  |
| `atualizado_por_id` | uuid |  |  |  |  | 212 |  |
| `atualizado_por_nome` | text |  |  |  |  | 212 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 212 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 212 |  |
| `motivos_tanques` | jsonb | ✔ | `'{}'::jsonb` |  |  | 213 |  |

**Constraints de tabela:**
- `constraint lmc_real_unico unique (cliente_id, data, produto_chave)` (212)
- `constraint lmc_real_motivo_tamanho check (motivo is null or char_length(motivo) <= 1000)` (212)

**Índices:** `idx_lmc_real_cliente_data` (cliente_id, data) (212)

**Triggers:**
- `trg_lmc_real_carimbo` — before insert or update for each row → `lmc_real_carimbo()` (212) — carimba `updated_at` e `atualizado_por_id`
- `trg_lmc_real_trava` — before insert or update or delete for each row → `lmc_real_trava()` (239) — bloqueia alterações em dia fechado (lmc_real_dia)
- `trg_lmc_real_log` — after insert or update or delete for each row → `lmc_real_log()` (239) — grava lmc_real_historico (lancado/alterado/removido)

**RLS:** habilitado (212)
- `lmc_real_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (212)
- `lmc_real_ins`: for insert with check (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('lmc_editar')) (212)
- `lmc_real_upd`: for update using (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('lmc_editar')) with check (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('lmc_editar')) (212)
- `lmc_real_del`: for delete using (cci_pode_ver_cliente(cliente_id) and cci_tem_permissao('lmc_editar')) (212)

**Notas:**
- `revoke insert, update, delete ... from authenticated` (239): escrita só via RPCs `lmc_real_salvar_dia`/`lmc_real_reabrir_dia` (as policies de ins/upd/del da 212 ficaram sem efeito prático).

### `lmc_real_dia`

**Propósito:** Dias de LMC fechados (existe linha = dia travado).  
**Migrations:** 239

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 239 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 239 |  |
| `data` | date | ✔ |  |  |  | 239 |  |
| `fechado_por_id` | uuid |  |  |  |  | 239 |  |
| `fechado_por_nome` | text |  |  |  |  | 239 |  |
| `fechado_em` | timestamptz | ✔ | `now()` |  |  | 239 |  |

**Constraints de tabela:**
- `constraint lmc_real_dia_unico unique (cliente_id, data)` (239)

**RLS:** habilitado (239)
- `lmc_real_dia_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (239)

**Notas:**
- Escrita só via RPC (revoke insert/update/delete from authenticated, 239).

### `lmc_real_historico`

**Propósito:** Histórico de tudo que acontece no LMC gerencial (lançado/alterado/removido/fechado/reaberto).  
**Migrations:** 239

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 239 |  |
| `cliente_id` | uuid | ✔ |  |  |  | 239 |  |
| `data` | date | ✔ |  |  |  | 239 |  |
| `acao` | text | ✔ |  |  | CHECK (acao in ('lancado', 'alterado', 'removido', 'fechado', 'reaberto')) | 239 |  |
| `produto_chave` | text |  |  |  |  | 239 |  |
| `antes` | jsonb |  |  |  |  | 239 |  |
| `depois` | jsonb |  |  |  |  | 239 |  |
| `motivo` | text |  |  |  |  | 239 |  |
| `usuario_id` | uuid |  |  |  |  | 239 |  |
| `usuario_nome` | text |  |  |  |  | 239 |  |
| `em` | timestamptz | ✔ | `now()` |  |  | 239 |  |

**Índices:** `ix_lmc_real_hist_cliente_data` (cliente_id, data desc, em desc) (239)

**RLS:** habilitado (239)
- `lmc_real_hist_sel`: for select using (cci_pode_ver_cliente(cliente_id)) (239)

**Notas:**
- Escrita só via trigger `lmc_real_log` (revoke insert/update/delete from authenticated, 239). `cliente_id` sem FK (histórico sobrevive).

---
## 10. Operação do cliente — pendências e pedidos de compra

### `cci_pendencias`

**Propósito:** Pendências CCI → cliente (assuntos a responder), para a rede, uma empresa ou pessoas específicas, com janela de exibição e recorrência.  
**Migrations:** 082, 083, 117, 246, 247

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 082 |  |
| `titulo` | text | ✔ |  |  |  | 082 |  |
| `descricao` | text |  |  |  |  | 082 |  |
| `prioridade` | text | ✔ | `'media'` |  | CHECK (prioridade IN ('alta', 'media', 'baixa')) | 082 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 082 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 082 |  |
| `mostrar_apos` | timestamptz |  |  |  |  | 082 |  |
| `mostrar_ate` | timestamptz |  |  |  |  | 082 |  |
| `status` | text | ✔ | `'aberta'` |  | CHECK (status IN ('aberta', 'resolvida')) | 082 |  |
| `resolvida_em` | timestamptz |  |  |  |  | 082 |  |
| `resolvida_por` | uuid |  |  | → cci_usuarios_sistema(id) |  | 082 |  |
| `criada_em` | timestamptz | ✔ | `now()` |  |  | 082 |  |
| `criada_por` | uuid |  |  | → cci_usuarios_sistema(id) |  | 082 |  |
| `atualizada_em` | timestamptz | ✔ | `now()` |  |  | 082 |  |
| `recorrencia` | jsonb |  |  |  |  | 083 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 246 | escopo "rede inteira" Autosystem |
| `destinatarios` | uuid[] |  |  |  |  | 246 | usuários do cliente que veem a pendência; NULL = todos do escopo. Sem FK (array): validado por trigger |
| `ultima_resposta_em` | timestamptz |  |  |  |  | 246 | mantido por trigger de `cci_pendencia_resposta` |
| `ultima_resposta_tipo` | text |  |  |  | CHECK (`cliente` \| `admin`) | 246 | quem falou por último |
| `notificada_em` | timestamptz |  |  |  |  | 247 | quando o cliente foi avisado da pendência; NULL = ainda não (ex.: agendada). Backfill da 247: o que já estava visível recebeu `criada_em` |

**Constraints de tabela:**
- `cci_pendencias_escopo`: `CHECK (num_nonnulls(chave_api_id, as_rede_id, cliente_id) >= 1)` (246 — substitui o CHECK sem nome da 082)
- `cci_pendencias_ultima_resposta_tipo` (246)

**Índices:** `idx_pendencias_chave_api` (chave_api_id) WHERE chave_api_id IS NOT NULL (082); `idx_pendencias_cliente` (cliente_id) WHERE cliente_id IS NOT NULL (082); `idx_pendencias_status` (status) (082); `idx_pendencias_as_rede` (as_rede_id) WHERE as_rede_id IS NOT NULL (246); `idx_pendencias_a_notificar` (mostrar_apos) WHERE notificada_em IS NULL AND status = 'aberta' (247)

**Triggers:**
- `trg_pendencias_set_atualizada` — BEFORE UPDATE FOR EACH ROW → `trg_pendencias_atualizada()` (082) — seta `atualizada_em = now()`
- `trg_pendencias_carimbo` — BEFORE INSERT OR UPDATE → `cci_pendencias_carimbo()` (246) — `criada_por` do JWT; lista vazia de destinatários vira NULL; destinatário precisa ser usuário **cliente da mesma rede** (senão exceção `22023`)
- `trg_pendencias_notificar` — AFTER INSERT OR UPDATE OF destinatarios, mostrar_apos, mostrar_ate, status → `cci_pendencia_notificar()` (247) — se a pendência está visível (aberta e dentro da janela) e `notificada_em` é NULL, avisa todos que enxergam e grava `notificada_em`; se já avisada e os destinatários mudaram, avisa só quem entrou. As agendadas são avisadas pelo job `cci-pendencias-agendadas`

**RLS:** habilitado (117)
- `pendencias_sel`: for select using ( cci_is_admin() or ( (cci_rede_bate(chave_api_id, as_rede_id) or cci_pode_ver_cliente(cliente_id)) **and** cci_pendencia_para_mim(destinatarios) ) ) (246)
- `pendencias_mod`: for all using (cci_is_admin()) with check (cci_is_admin()) (117)

**Realtime:** publicada em `supabase_realtime` (246, bloco DO)

### `cci_pendencia_resposta`

**Propósito:** Respostas (cliente/admin) de uma pendência.  
**Migrations:** 082, 121, 246

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 082 |  |
| `pendencia_id` | uuid | ✔ |  | → cci_pendencias(id) ON DELETE CASCADE |  | 082 |  |
| `autor_tipo` | text | ✔ |  |  | CHECK (autor_tipo IN ('cliente', 'admin')) | 082 |  |
| `autor_id` | uuid |  |  |  |  | 082 |  |
| `autor_nome` | text |  |  |  |  | 082 |  |
| `texto` | text | ✔ |  |  |  | 082 |  |
| `criada_em` | timestamptz | ✔ | `now()` |  |  | 082 |  |

**Índices:** `idx_pendencia_resposta_pend` (pendencia_id, criada_em) (082)

**Triggers:**
- `trg_pendencia_resposta_carimbo` — BEFORE INSERT → `cci_pendencia_resposta_carimbo()` (246) — `autor_tipo`/`autor_id`/`autor_nome` vêm do JWT (o front não escolhe); texto vazio ⇒ exceção
- `trg_pendencia_resposta_apos` — AFTER INSERT → `cci_pendencia_resposta_apos()` (246) — grava `ultima_resposta_em/tipo` na pendência e notifica o outro lado

**RLS:** habilitado (121; policies da 246)
- `pendencia_resp_sel`: for select using (cci_pode_ver_pendencia(pendencia_id)) (246)
- `pendencia_resp_ins`: for insert with check (cci_pode_ver_pendencia(pendencia_id)) (246)
- `pendencia_resp_upd` / `pendencia_resp_del`: só `cci_is_admin()` (246) — o cliente não altera nem apaga mensagens

**Realtime:** publicada em `supabase_realtime` (246, bloco DO)

### `cci_pendencia_anexo`

**Propósito:** Anexos (print, imagem ou arquivo) da pendência — bucket `pendencias-anexos`. `resposta_id` nulo = anexo da própria pendência (enviado pela CCI); preenchido = anexo de uma resposta (estrutura pronta, a tela ainda não usa).  
**Migrations:** 257

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 257 |  |
| `pendencia_id` | uuid | ✔ |  | → cci_pendencias(id) ON DELETE CASCADE |  | 257 |  |
| `resposta_id` | uuid |  |  | → cci_pendencia_resposta(id) ON DELETE CASCADE |  | 257 |  |
| `nome` | text | ✔ |  |  |  | 257 | nome original (só exibição) |
| `storage_path` | text | ✔ |  | UQ |  | 257 | `{pendencia_id}/{uuid}.ext` |
| `mime` | text |  |  |  |  | 257 |  |
| `tamanho` | bigint |  |  |  |  | 257 | bytes |
| `criado_por` | uuid |  | `cci_jwt_usuario_id()` |  |  | 257 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 257 |  |

**Índices:** `idx_pendencia_anexo_pend` (pendencia_id) (257)

**RLS:** habilitado (257)
- `pendencia_anexo_sel`: using (cci_pode_ver_pendencia(pendencia_id))
- `pendencia_anexo_ins`: with check (cci_pode_ver_pendencia(pendencia_id) and (cci_is_admin() or resposta_id is not null)) — cliente só anexa em resposta
- `pendencia_anexo_del`: using (cci_is_admin())

**Realtime:** publicada em `supabase_realtime` (257)

### `cci_pendencia_visualizacao`

**Propósito:** Marca de visualização de pendência por empresa.  
**Migrations:** 083, 119

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `pendencia_id` | uuid | ✔ |  | → cci_pendencias(id) ON DELETE CASCADE |  | 083 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 083 |  |
| `visualizada_em` | timestamptz | ✔ | `now()` |  |  | 083 |  |

**Constraints de tabela:**
- `PRIMARY KEY (pendencia_id, cliente_id)` (083)

**Índices:** `idx_pendencia_visualiz_cliente` (cliente_id) (083)

**RLS:** habilitado (119)
- `pendencia_visualiz_tenant`: for all using (cci_pode_ver_cliente(cliente_id)) with check (cci_pode_ver_cliente(cliente_id)) (119)

### `cci_pedidos_compra`

**Propósito:** Pedidos de compra do cliente (solicitante → liberador), soft delete.  
**Migrations:** 086, 087, 121

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 086 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 086 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 086 |  |
| `empresa_codigo` | int |  |  |  |  | 086 |  |
| `fornecedor` | text |  |  |  |  | 086 |  |
| `observacoes` | text |  |  |  |  | 086 |  |
| `status` | text | ✔ | `'rascunho'` |  |  | 086 |  |
| `total_solicitado` | numeric(12, 2) |  | `0` |  |  | 086 |  |
| `total_liberado` | numeric(12, 2) |  | `0` |  |  | 086 |  |
| `criado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 086 |  |
| `criado_em` | timestamptz |  | `now()` |  |  | 086 |  |
| `atualizado_em` | timestamptz |  | `now()` |  |  | 086 |  |
| `enviado_em` | timestamptz |  |  |  |  | 086 |  |
| `liberado_em` | timestamptz |  |  |  |  | 086 |  |
| `liberado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 086 |  |
| `excluido_em` | timestamptz |  |  |  |  | 087 |  |
| `excluido_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 087 |  |

**Índices:** `idx_pedidos_compra_chave` (chave_api_id) (086); `idx_pedidos_compra_cliente` (cliente_id) (086); `idx_pedidos_compra_status` (status) (086); `idx_pedidos_compra_criado` (criado_em desc) (086)

**Triggers:**
- `trg_cci_pedidos_compra_atualizada_em` — before update for each row → `cci_pedidos_set_atualizada_em()` (086) — seta `atualizado_em = now()`

**RLS:** habilitado (121)
- `pedidos_compra_tenant`: for all using (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id() or cci_pode_ver_cliente(cliente_id)) with check (cci_is_admin() or chave_api_id = cci_jwt_chave_api_id() or cci_pode_ver_cliente(cliente_id)) (121)

### `cci_pedidos_compra_item`

**Propósito:** Itens de um pedido de compra.  
**Migrations:** 086, 121

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 086 |  |
| `pedido_id` | uuid | ✔ |  | → cci_pedidos_compra(id) ON DELETE CASCADE |  | 086 |  |
| `produto_codigo` | text | ✔ |  |  |  | 086 |  |
| `produto_nome` | text |  |  |  |  | 086 |  |
| `grupo` | text |  |  |  |  | 086 |  |
| `subgrupo` | text |  |  |  |  | 086 |  |
| `quantidade_solicitada` | numeric(14, 4) | ✔ | `0` |  |  | 086 |  |
| `quantidade_liberada` | numeric(14, 4) |  | `0` |  |  | 086 |  |
| `custo_unitario` | numeric(12, 4) |  | `0` |  |  | 086 |  |
| `preco_unitario` | numeric(12, 4) |  | `0` |  |  | 086 |  |
| `estoque_atual` | numeric(14, 4) |  |  |  |  | 086 |  |
| `status_estoque` | text |  |  |  |  | 086 |  |
| `cobertura_dias` | numeric(8, 2) |  |  |  |  | 086 |  |
| `status` | text | ✔ | `'pendente'` |  |  | 086 |  |
| `observacao_solicitante` | text |  |  |  |  | 086 |  |
| `observacao_liberador` | text |  |  |  |  | 086 |  |
| `criado_em` | timestamptz |  | `now()` |  |  | 086 |  |
| `atualizado_em` | timestamptz |  | `now()` |  |  | 086 |  |

**Índices:** `idx_pedidos_compra_item_pedido` (pedido_id) (086)

**Triggers:**
- `trg_cci_pedidos_compra_item_atualizada_em` — before update for each row → `cci_pedidos_set_atualizada_em()` (086) — seta `atualizado_em = now()`

**RLS:** habilitado (121)
- `pedidos_compra_item_tenant`: for all using (cci_pode_ver_pedido_compra(pedido_id)) with check (cci_pode_ver_pedido_compra(pedido_id)) (121)

---
## 11. Comercial — propostas, contratos, landing

### `cci_servicos_oferecidos`

**Propósito:** Catálogo de serviços da CCI (valor, periodicidade, metadados contratuais).  
**Migrations:** 091, 093, 115, 162

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 091 |  |
| `nome` | text | ✔ |  |  |  | 091 |  |
| `descricao` | text |  |  |  |  | 091 |  |
| `categoria` | text |  | `'outro'` |  | CHECK (categoria in ('consultoria', 'bpo', 'fiscal', 'tecnologia', 'treinamento', 'outro')) | 091 |  |
| `valor` | numeric(14,2) |  | `0` |  |  | 091 |  |
| `periodicidade` | text |  | `'mensal'` |  | CHECK (periodicidade in ('mensal', 'anual', 'unico')) | 091 |  |
| `ativo` | boolean |  | `true` |  |  | 091 |  |
| `observacoes` | text |  |  |  |  | 091 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 091 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 091 |  |
| `tipo_valor` | text |  | `'fixo'` |  | CHECK (tipo_valor in ('fixo', 'unitario')) | 093 |  |
| `unidade` | text |  |  |  |  | 093 |  |
| `contrato_meta` | jsonb |  | `'{}'::jsonb` |  |  | 162 | 💬 Metadados contratuais (escopo, limitações, obrigações, LGPD, cláusulas específicas) que alimentam o motor de cláusulas |

**Índices:** `idx_servicos_oferecidos_ativo` (ativo) (091); `idx_servicos_oferecidos_categoria` (categoria) (091)

**Triggers:**
- `trg_servicos_oferecidos_updated` — before update for each row → `update_updated_at()` (091) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `servicos_oferecidos_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_propostas`

**Propósito:** Propostas comerciais (calculadora ou consultiva), com link público por token.  
**Migrations:** 092, 106, 115, 180, 182, 185, 191

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 092 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 092 |  |
| `cliente_nome` | text | ✔ |  |  |  | 092 |  |
| `cliente_cnpj` | text |  |  |  |  | 092 |  |
| `cliente_email` | text |  |  |  |  | 092 |  |
| `titulo` | text | ✔ |  |  |  | 092 |  |
| `descricao` | text |  |  |  |  | 092 |  |
| `observacoes` | text |  |  |  |  | 092 |  |
| `data_proposta` | date | ✔ | `current_date` |  |  | 092 |  |
| `valida_ate` | date |  |  |  |  | 092 |  |
| `valor_subtotal` | numeric(14,2) |  | `0` |  |  | 092 |  |
| `desconto_valor` | numeric(14,2) |  | `0` |  |  | 092 |  |
| `desconto_percentual` | numeric(5,2) |  | `0` |  |  | 092 |  |
| `valor_total` | numeric(14,2) |  | `0` |  |  | 092 |  |
| `status` | text | ✔ | `'rascunho'` |  | CHECK (status in ('rascunho', 'enviada', 'aceita', 'rejeitada', 'expirada', 'convertida')) | 092 |  |
| `enviada_em` | timestamptz |  |  |  |  | 092 |  |
| `aceita_em` | timestamptz |  |  |  |  | 092 |  |
| `rejeitada_em` | timestamptz |  |  |  |  | 092 |  |
| `criada_por` | uuid |  |  |  |  | 092 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 092 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 092 |  |
| `empresas` | jsonb |  |  |  |  | 106 |  |
| `token` | uuid |  |  |  |  | 180 |  |
| `modelo` | text | ✔ | `'calculadora'` |  |  | 182 |  |
| `conteudo_md` | text |  |  |  |  | 182 |  |
| `investimento_valor` | numeric(14,2) |  |  |  |  | 182 |  |
| `investimento_periodicidade` | text |  | `'mensal'` |  |  | 182 |  |
| `mostrar_custo_funcionario` | boolean | ✔ | `false` |  |  | 191 |  |

**Constraints de tabela:**
- `constraint cci_propostas_modelo_chk check (modelo in ('calculadora', 'consultiva'))` (182 via DO)
- `constraint cci_propostas_inv_per_chk check (investimento_periodicidade in ('mensal', 'anual', 'unico'))` (182 via DO)

**Índices:** `idx_propostas_status` (status) (092); `idx_propostas_cliente` (cliente_id) (092); `idx_propostas_data` (data_proposta desc) (092); `idx_propostas_token` UNIQUE (token) where token is not null (180)

**Triggers:**
- `trg_propostas_updated` — before update for each row → `update_updated_at()` (092) — seta `updated_at = now()`
- `trg_propostas_bloqueia_delete_aceita` — before delete for each row → `cci_propostas_bloqueia_delete_aceita()` (185) — impede DELETE de proposta com status `aceita`

**RLS:** habilitado (115)
- `propostas_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

**Notas:**
- Leitura pública da proposta via RPC `cci_proposta_publica(token)`.

### `cci_proposta_itens`

**Propósito:** Itens/serviços de uma proposta.  
**Migrations:** 092, 094, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 092 |  |
| `proposta_id` | uuid | ✔ |  | → cci_propostas(id) ON DELETE CASCADE |  | 092 |  |
| `servico_id` | uuid |  |  | → cci_servicos_oferecidos(id) ON DELETE SET NULL |  | 092 |  |
| `nome` | text | ✔ |  |  |  | 092 |  |
| `descricao` | text |  |  |  |  | 092 |  |
| `categoria` | text |  |  |  |  | 092 |  |
| `periodicidade` | text |  | `'mensal'` |  |  | 092 |  |
| `quantidade` | numeric(12,4) |  | `1` |  |  | 092 |  |
| `valor_unitario` | numeric(14,2) |  | `0` |  |  | 092 |  |
| `valor_total` | numeric(14,2) |  | `0` |  |  | 092 |  |
| `ordem` | int |  | `0` |  |  | 092 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 092 |  |
| `tipo_valor` | text |  | `'fixo'` |  | CHECK (tipo_valor in ('fixo', 'unitario')) | 094 |  |
| `unidade` | text |  |  |  |  | 094 |  |

**Índices:** `idx_proposta_itens_proposta` (proposta_id) (092)

**RLS:** habilitado (115)
- `proposta_itens_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_proposta_aceites`

**Propósito:** Prova do aceite público da proposta (IP, user-agent, dados).  
**Migrations:** 183

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 183 |  |
| `proposta_id` | uuid | ✔ |  | → cci_propostas(id) ON DELETE CASCADE |  | 183 |  |
| `aceito_em` | timestamptz | ✔ | `now()` |  |  | 183 |  |
| `ip` | text |  |  |  |  | 183 |  |
| `user_agent` | text |  |  |  |  | 183 |  |
| `dados` | jsonb |  |  |  |  | 183 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 183 |  |

**Índices:** `idx_prop_aceites_proposta` (proposta_id, aceito_em desc) (183)

**RLS:** habilitado (183)
- `aceites_admin_read`: for select using (cci_is_admin()) (183 via DO)

**Notas:**
- Inserção via RPC pública `cci_proposta_aceitar` (anônima, pelo token); exclusão via `cci_proposta_aceite_excluir`.

### `cci_contratos`

**Propósito:** Contratos gerados de propostas (snapshot em conteudo jsonb).  
**Migrations:** 105, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 105 |  |
| `proposta_id` | uuid |  |  | → cci_propostas(id) ON DELETE SET NULL |  | 105 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 105 |  |
| `cliente_nome` | text | ✔ |  |  |  | 105 |  |
| `cliente_cnpj` | text |  |  |  |  | 105 |  |
| `cliente_email` | text |  |  |  |  | 105 |  |
| `titulo` | text | ✔ |  |  |  | 105 |  |
| `valor_total` | numeric(14,2) |  | `0` |  |  | 105 |  |
| `observacoes` | text |  |  |  |  | 105 |  |
| `status` | text | ✔ | `'rascunho'` |  | CHECK (status in ('rascunho', 'enviado', 'assinado', 'ativo', 'cancelado')) | 105 |  |
| `conteudo` | jsonb |  |  |  |  | 105 |  |
| `enviado_em` | timestamptz |  |  |  |  | 105 |  |
| `assinado_em` | timestamptz |  |  |  |  | 105 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 105 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 105 |  |

**Índices:** `idx_contratos_status` (status) (105); `idx_contratos_cliente` (cliente_id) (105)

**Triggers:**
- `trg_contratos_updated` — before update for each row → `update_updated_at()` (105) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `contratos_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_clausulas`

**Propósito:** Catálogo de cláusulas contratuais (motor de cláusulas, condições e variáveis).  
**Migrations:** 163

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 163 |  |
| `chave` | text | ✔ |  | UQ |  | 163 |  |
| `titulo` | text | ✔ |  |  |  | 163 |  |
| `corpo` | jsonb | ✔ | `'[]'::jsonb` |  |  | 163 |  |
| `tipo` | text | ✔ | `'geral'` |  | CHECK (tipo in ('objeto','servico','geral','pagamento','juridica','lgpd','encerramento')) | 163 |  |
| `obrigatoria` | boolean | ✔ | `false` |  |  | 163 |  |
| `condicao` | jsonb | ✔ | `'{"modo":"sempre"}'::jsonb` |  |  | 163 |  |
| `ordem` | int | ✔ | `100` |  |  | 163 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 163 |  |
| `variaveis` | text[] | ✔ | `'{}'` |  |  | 163 |  |
| `revisar_juridico` | boolean | ✔ | `false` |  |  | 163 |  |
| `versao` | int | ✔ | `1` |  |  | 163 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 163 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 163 |  |

**Índices:** `idx_clausulas_ativo` (ativo) (163); `idx_clausulas_tipo` (tipo) (163)

**Triggers:**
- `trg_clausulas_updated` — before update for each row → `update_updated_at()` (163) — seta `updated_at = now()`

**RLS:** habilitado (163)
- `cci_clausulas_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (163)

### `cci_config_empresa`

**Propósito:** Singleton: dados da CONTRATADA (CCI) + regras gerais default dos contratos.  
**Migrations:** 160

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | int | ✔ | `1` | PK | CHECK (id = 1) | 160 |  |
| `razao_social` | text |  |  |  |  | 160 |  |
| `nome_fantasia` | text |  |  |  |  | 160 |  |
| `cnpj` | text |  |  |  |  | 160 |  |
| `inscricao_estadual` | text |  |  |  |  | 160 |  |
| `inscricao_municipal` | text |  |  |  |  | 160 |  |
| `endereco` | text |  |  |  |  | 160 |  |
| `numero` | text |  |  |  |  | 160 |  |
| `complemento` | text |  |  |  |  | 160 |  |
| `bairro` | text |  |  |  |  | 160 |  |
| `cidade` | text |  |  |  |  | 160 |  |
| `estado` | text |  |  |  |  | 160 |  |
| `cep` | text |  |  |  |  | 160 |  |
| `email` | text |  |  |  |  | 160 |  |
| `telefone` | text |  |  |  |  | 160 |  |
| `representante_nome` | text |  |  |  |  | 160 |  |
| `representante_cpf` | text |  |  |  |  | 160 |  |
| `representante_cargo` | text |  |  |  |  | 160 |  |
| `representante_email` | text |  |  |  |  | 160 |  |
| `regras` | jsonb |  | `'{}'::jsonb` |  |  | 160 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 160 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 160 |  |

**Triggers:**
- `trg_config_empresa_updated` — before update for each row → `update_updated_at()` (160) — seta `updated_at = now()`

**RLS:** habilitado (160)
- `cci_config_empresa_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (160)

### `cci_custo_funcionario_param`

**Propósito:** Singleton: parâmetros do cálculo de custo mensal de um funcionário (argumento nas propostas).  
**Migrations:** 191

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | smallint | ✔ | `1` | PK | CHECK (id = 1) | 191 |  |
| `salario_minimo` | numeric | ✔ | `1621.00` |  |  | 191 |  |
| `pct_periculosidade` | numeric | ✔ | `30` |  |  | 191 |  |
| `pct_assiduidade` | numeric | ✔ | `10` |  |  | 191 |  |
| `pct_inss_empresa` | numeric | ✔ | `20` |  |  | 191 |  |
| `pct_fgts` | numeric | ✔ | `8` |  |  | 191 |  |
| `pct_rat` | numeric | ✔ | `3` |  |  | 191 |  |
| `pct_terceiros` | numeric | ✔ | `5.8` |  |  | 191 |  |
| `pct_inss_empregado` | numeric | ✔ | `8` |  |  | 191 |  |
| `vt_unidades` | numeric | ✔ | `52` |  |  | 191 |  |
| `vt_valor_unitario` | numeric | ✔ | `4.50` |  |  | 191 |  |
| `pct_desconto_vt` | numeric | ✔ | `6` |  |  | 191 |  |
| `valor_alimentacao` | numeric | ✔ | `373.41` |  |  | 191 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 191 |  |

**Triggers:**
- `trg_cci_custo_func_updated` — before update for each row → `update_updated_at()` (191) — seta `updated_at = now()`

**RLS:** habilitado (191)
- `cci_custo_func_sel`: for select using (cci_is_admin()) (191)
- `cci_custo_func_upd`: for update using (cci_is_admin()) with check (cci_is_admin()) (191)

### `cci_orcamento_solicitacoes`

**Propósito:** Leads da landing page (solicitação de orçamento, insert anônimo).  
**Migrations:** 084, 085, 123

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 084 |  |
| `nome` | text | ✔ |  |  |  | 084 |  |
| `whatsapp` | text | ✔ |  |  |  | 084 |  |
| `email` | text | ✔ |  |  |  | 084 | NOT NULL adicionado (085) |
| `desejo` | text |  |  |  |  | 084 |  |
| `status` | text | ✔ | `'nova'` |  |  | 084 |  |
| `observacoes_admin` | text |  |  |  |  | 084 |  |
| `criada_em` | timestamptz |  | `now()` |  |  | 084 |  |
| `atualizada_em` | timestamptz |  | `now()` |  |  | 084 |  |
| `postos` | jsonb | ✔ | `'[]'::jsonb` |  |  | 085 |  |

**Índices:** `idx_cci_orcamento_status` (status) (084); `idx_cci_orcamento_criada_em` (criada_em desc) (084)

**Triggers:**
- `trg_cci_orcamento_atualizada_em` — before update for each row → `cci_orcamento_set_atualizada_em()` (084) — seta `atualizada_em = now()`

**RLS:** habilitado (123)
- `orcamento_insert_publico`: for insert with check (true) (123)
- `orcamento_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (123)

**Notas:**
- 085 removeu 14 colunas do wizard antigo (empresa, estrutura, notas_fiscais_mes, ... economia_anual) e trocou por `postos` jsonb.

### `cci_contato`

**Propósito:** Singleton: canais de contato públicos exibidos na landing (e-mail, WhatsApp).  
**Migrations:** 043, 123

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | int | ✔ | `1` | PK |  | 043 |  |
| `email_contato` | text |  |  |  |  | 043 |  |
| `whatsapp_numero` | text |  |  |  |  | 043 |  |
| `whatsapp_mensagem` | text |  |  |  |  | 043 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 043 |  |

**Constraints de tabela:**
- `constraint chk_singleton check (id = 1)` (043)

**Triggers:**
- `trg_cci_contato_updated` — before update for each row → `update_updated_at()` (043) — seta `updated_at = now()`

**RLS:** habilitado (123)
- `contato_read`: for select using (true) (123)
- `contato_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (123)

---
## 12. Tarefas / rotinas

### `cci_tarefa_setor`

**Propósito:** Setores para classificar rotinas/tarefas.  
**Migrations:** 192

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 192 |  |
| `nome` | text | ✔ |  | UQ | CHECK (char_length(nome) between 2 and 60) | 192 |  |
| `ordem` | int | ✔ | `100` |  |  | 192 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 192 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 192 |  |

**RLS:** habilitado (192)
- `cci_tarefa_setor_sel`: for select using (cci_jwt_tipo() is not null) (192)
- `cci_tarefa_setor_adm`: for all using (cci_is_admin()) with check (cci_is_admin()) (192)

### `cci_rotina`

**Propósito:** Rotinas recorrentes (geram tarefas diariamente via cron/trigger).  
**Migrations:** 192, 196, 228, 250

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 192 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 192 |  |
| `chave_api_id` | uuid |  |  |  |  | 192 |  |
| `as_rede_id` | uuid |  |  |  |  | 192 |  |
| `setor_id` | uuid |  |  | → cci_tarefa_setor(id) ON DELETE SET NULL |  | 192 |  |
| `responsavel_id` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 192 |  |
| `nome` | text | ✔ |  |  | CHECK (char_length(nome) between 3 and 160) | 192 |  |
| `descricao` | text |  |  |  |  | 192 |  |
| `frequencia` | text | ✔ | `'diaria'` |  |  | 192 |  |
| `dias_semana` | smallint[] | ✔ | `'{}'` |  |  | 192 |  |
| `dias_mes` | smallint[] | ✔ | `'{}'` |  |  | 192 |  |
| `horario` | time | ✔ | `'18:00'` |  |  | 192 |  |
| `prioridade` | text | ✔ | `'media'` |  | CHECK (prioridade in ('baixa', 'media', 'alta', 'critica')) | 192 |  |
| `exige_evidencia` | boolean | ✔ | `false` |  |  | 192 |  |
| `checklist` | text[] | ✔ | `'{}'` |  |  | 192 |  |
| `documentos` | text[] | ✔ | `'{}'` |  |  | 192 |  |
| `ativa` | boolean | ✔ | `true` |  |  | 192 |  |
| `data_inicio` | date | ✔ | `((now() at time zone 'America/Sao_Paulo')::date)` |  |  | 192 |  |
| `criado_por` | uuid |  |  |  |  | 192 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 192 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 192 |  |
| `dias_ano` | text[] | ✔ | `'{}'` |  |  | 196 |  |
| `referencia` | text | ✔ | `'mesmo_dia'` |  |  | 196 |  |
| `escala_trabalho` | smallint |  |  |  | 1–60 | 250 | escala: dias de trabalho do ciclo |
| `escala_folga` | smallint |  |  |  | 1–60 | 250 | escala: dias de folga do ciclo |
| `escala_ancora` | date |  |  |  |  | 250 | um dia que é o 1º dia de um bloco de trabalho |

**Constraints de tabela:**
- `constraint cci_rotina_frequencia_chk check (frequencia in ('diaria', 'dias_uteis', 'dias_semana', 'dias_mes', 'dias_ano', 'escala'))` (196, `escala` na 250)
- `constraint cci_rotina_escala_chk` — trabalho/folga entre 1 e 60; com `frequencia = 'escala'`, os três campos da escala são obrigatórios (250)
- `constraint cci_rotina_dias_ano_chk check (cci_dias_ano_validos(dias_ano))` (196 via DO)
- `constraint cci_rotina_referencia_chk check (referencia in ('mesmo_dia', 'dia_anterior', 'dia_util_anterior', 'mes_anterior'))` (196 via DO)

**Índices:** `ix_cci_rotina_cliente` (cliente_id) (192)

**Triggers:**
- `trg_cci_rotina_tenant` — before insert or update of cliente_id for each row → `cci_tarefa_tenant()` (192) — copia `chave_api_id`/`as_rede_id` do cliente e seta `updated_at`
- `trg_cci_rotina_updated` — before update for each row → `update_updated_at()` (192) — seta `updated_at = now()`
- `trg_cci_rotina_gerar_hoje` — after insert or update for each row → `cci_rotina_gerar_hoje()` (192) — se ativa, gera a tarefa de hoje (`cci_tarefas_gerar(hoje, id)`)
- `trg_cci_rotina_sync_abertas` — after update for each row → `cci_rotina_sync_abertas()` (196) — propaga referência/documentos/exige_evidencia para tarefas abertas da rotina
- `trg_cci_rotina_cancelar_abertas` — before delete for each row → `cci_rotina_cancelar_abertas()` (196) — cancela tarefas abertas da rotina antes do DELETE

**RLS:** habilitado (192)
- `cci_rotina_adm`: for all using (cci_is_admin()) with check (cci_is_admin()) (192)
**Realtime:** publicada em `supabase_realtime` (228, bloco DO)

**Notas:**
- O check inline de `frequencia` (nome automático da 192) foi removido por DO-loop na 196 e substituído por `cci_rotina_frequencia_chk`.
- `chave_api_id`/`as_rede_id` sem FK: preenchidos pelo trigger `cci_tarefa_tenant`.

### `cci_tarefa`

**Propósito:** Tarefas (avulsas ou geradas por rotina) para funcionários dos clientes; CCI valida.  
**Migrations:** 192, 196, 230

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 192 |  |
| `cliente_id` | uuid | ✔ |  | → clientes(id) ON DELETE CASCADE |  | 192 |  |
| `chave_api_id` | uuid |  |  |  |  | 192 |  |
| `as_rede_id` | uuid |  |  |  |  | 192 |  |
| `setor_id` | uuid |  |  | → cci_tarefa_setor(id) ON DELETE SET NULL |  | 192 |  |
| `rotina_id` | uuid |  |  | → cci_rotina(id) ON DELETE SET NULL |  | 192 |  |
| `responsavel_id` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 192 |  |
| `titulo` | text | ✔ |  |  | CHECK (char_length(titulo) between 2 and 200) | 192 |  |
| `descricao` | text |  |  |  |  | 192 |  |
| `status` | text | ✔ | `'a_fazer'` |  | CHECK (status in ('a_fazer', 'em_andamento', 'aguardando_validacao', 'concluida', 'cancelada')) | 192 |  |
| `prioridade` | text | ✔ | `'media'` |  | CHECK (prioridade in ('baixa', 'media', 'alta', 'critica')) | 192 |  |
| `vence_em` | timestamptz | ✔ |  |  |  | 192 |  |
| `dia_rotina` | date |  |  |  |  | 192 |  |
| `exige_evidencia` | boolean | ✔ | `false` |  |  | 192 |  |
| `documentos` | text[] | ✔ | `'{}'` |  |  | 192 |  |
| `iniciada_em` | timestamptz |  |  |  |  | 192 |  |
| `enviada_em` | timestamptz |  |  |  |  | 192 |  |
| `concluida_em` | timestamptz |  |  |  |  | 192 |  |
| `validada_por` | uuid |  |  |  |  | 192 |  |
| `validada_por_nome` | text |  |  |  |  | 192 |  |
| `criado_por` | uuid |  |  |  |  | 192 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 192 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 192 |  |
| `referencia_tipo` | text |  |  |  |  | 196 |  |
| `referencia_data` | date |  |  |  |  | 196 |  |

**Constraints de tabela:**
- `constraint cci_tarefa_referencia_chk check ((referencia_tipo is null and referencia_data is null) or (referencia_tipo in ('dia', 'mes') and referencia_data is not null))` (196 via DO)

**Índices:** `ux_cci_tarefa_rotina_dia` UNIQUE (rotina_id, dia_rotina) (192); `ix_cci_tarefa_resp` (responsavel_id, status) (192); `ix_cci_tarefa_venc` (vence_em) (192); `ix_cci_tarefa_cliente` (cliente_id) (192)

**Triggers:**
- `trg_cci_tarefa_tenant` — before insert or update of cliente_id for each row → `cci_tarefa_tenant()` (192) — copia `chave_api_id`/`as_rede_id` do cliente e seta `updated_at`
- `trg_cci_tarefa_regras` — before update for each row → `cci_tarefa_regras()` (192) — não-admin só muda status/execução (campos de gestão bloqueados) e valida transições/evidências
- `trg_cci_tarefa_eventos` — after insert or update for each row → `cci_tarefa_eventos()` (192) — grava timeline em cci_tarefa_evento e cria checklist da rotina no INSERT
- `trg_cci_tarefa_guard_referencia` — before update for each row → `cci_tarefa_guard_referencia()` (196) — só admin altera referencia_tipo/data
- `trg_cci_tarefa_avisos` — after insert or update of responsavel_id, vence_em, status for each row → `cci_tarefa_avisos_trg()` (230) — (re)agenda avisos em cci_tarefa_aviso

**RLS:** habilitado (192)
- `cci_tarefa_sel`: for select using (cci_is_admin() or (responsavel_id is not null and responsavel_id = cci_jwt_usuario_id())) (192)
- `cci_tarefa_upd`: for update using (cci_is_admin() or (responsavel_id is not null and responsavel_id = cci_jwt_usuario_id())) with check (cci_is_admin() or (responsavel_id is not null and responsavel_id = cci_jwt_usuario_id())) (192)
- `cci_tarefa_ins`: for insert with check (cci_is_admin()) (192)
**Realtime:** publicada em `supabase_realtime` (211 (DO loop))

**Notas:**
- `chave_api_id`/`as_rede_id` sem FK: preenchidos pelo trigger `cci_tarefa_tenant` a partir de clientes.

### `cci_tarefa_checklist`

**Propósito:** Itens de checklist de uma tarefa.  
**Migrations:** 192

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 192 |  |
| `tarefa_id` | uuid | ✔ |  | → cci_tarefa(id) ON DELETE CASCADE |  | 192 |  |
| `rotulo` | text | ✔ |  |  |  | 192 |  |
| `ordem` | int | ✔ | `0` |  |  | 192 |  |
| `feito` | boolean | ✔ | `false` |  |  | 192 |  |
| `feito_em` | timestamptz |  |  |  |  | 192 |  |
| `feito_por` | uuid |  |  |  |  | 192 |  |
| `feito_por_nome` | text |  |  |  |  | 192 |  |

**Índices:** `ix_cci_tarefa_checklist` (tarefa_id, ordem) (192)

**Triggers:**
- `trg_cci_tarefa_checklist_regras` — before update for each row → `cci_tarefa_checklist_regras()` (192) — não-admin só marca feito, e só com tarefa em execução

**RLS:** habilitado (192)
- `cci_tarefa_checklist_sel`: for select using (cci_tarefa_visivel(tarefa_id)) (192)
- `cci_tarefa_checklist_upd`: for update using (cci_tarefa_visivel(tarefa_id)) with check (cci_tarefa_visivel(tarefa_id)) (192)
- `cci_tarefa_checklist_ins`: for insert with check (cci_is_admin()) (192)
- `cci_tarefa_checklist_del`: for delete using (cci_is_admin()) (192)
**Realtime:** publicada em `supabase_realtime` (211 (DO loop))

### `cci_tarefa_evidencia`

**Propósito:** Evidências (foto/documento/comentário) de uma tarefa (bucket tarefas-evidencias).  
**Migrations:** 192

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 192 |  |
| `tarefa_id` | uuid | ✔ |  | → cci_tarefa(id) ON DELETE CASCADE |  | 192 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('foto', 'documento', 'comentario')) | 192 |  |
| `nome` | text |  |  |  |  | 192 |  |
| `conteudo` | text |  |  |  |  | 192 |  |
| `storage_path` | text |  |  |  |  | 192 |  |
| `tamanho` | bigint |  |  |  |  | 192 |  |
| `documento` | text |  |  |  |  | 192 |  |
| `usuario_id` | uuid |  |  |  |  | 192 |  |
| `usuario_nome` | text |  |  |  |  | 192 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 192 |  |

**Índices:** `ix_cci_tarefa_evidencia` (tarefa_id, criado_em) (192)

**Triggers:**
- `trg_cci_tarefa_evidencia_regras` — before insert for each row → `cci_tarefa_evidencia_regras()` (192) — não-admin só anexa com tarefa em execução; carimba usuário

**RLS:** habilitado (192)
- `cci_tarefa_evidencia_sel`: for select using (cci_tarefa_visivel(tarefa_id)) (192)
- `cci_tarefa_evidencia_ins`: for insert with check (cci_tarefa_visivel(tarefa_id)) (192)
- `cci_tarefa_evidencia_del`: for delete using (cci_is_admin() or (cci_tarefa_visivel(tarefa_id) and usuario_id = cci_jwt_usuario_id())) (192)
**Realtime:** publicada em `supabase_realtime` (211 (DO loop))

### `cci_tarefa_evento`

**Propósito:** Timeline/log de eventos de uma tarefa (gravado por trigger).  
**Migrations:** 192

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | bigserial | ✔ |  | PK |  | 192 |  |
| `tarefa_id` | uuid | ✔ |  | → cci_tarefa(id) ON DELETE CASCADE |  | 192 |  |
| `tipo` | text | ✔ |  |  |  | 192 |  |
| `descricao` | text |  |  |  |  | 192 |  |
| `usuario_id` | uuid |  |  |  |  | 192 |  |
| `usuario_nome` | text |  |  |  |  | 192 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 192 |  |

**Índices:** `ix_cci_tarefa_evento` (tarefa_id, criado_em) (192)

**RLS:** habilitado (192)
- `cci_tarefa_evento_sel`: for select using (cci_tarefa_visivel(tarefa_id)) (192)

### `cci_tarefa_pedido`

**Propósito:** Pedidos de prorrogação/reabertura de tarefa (CCI decide).  
**Migrations:** 193

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 193 |  |
| `tarefa_id` | uuid | ✔ |  | → cci_tarefa(id) ON DELETE CASCADE |  | 193 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('prorrogacao', 'reabertura')) | 193 |  |
| `solicitante_id` | uuid |  |  |  |  | 193 |  |
| `solicitante_nome` | text |  |  |  |  | 193 |  |
| `motivo` | text | ✔ |  |  | CHECK (char_length(trim(motivo)) between 10 and 1000) | 193 |  |
| `prazo_anterior` | timestamptz |  |  |  |  | 193 |  |
| `prazo_solicitado` | timestamptz |  |  |  |  | 193 |  |
| `prazo_concedido` | timestamptz |  |  |  |  | 193 |  |
| `status` | text | ✔ | `'pendente'` |  | CHECK (status in ('pendente', 'aprovado', 'recusado')) | 193 |  |
| `decidido_por` | uuid |  |  |  |  | 193 |  |
| `decidido_por_nome` | text |  |  |  |  | 193 |  |
| `decidido_em` | timestamptz |  |  |  |  | 193 |  |
| `resposta` | text |  |  |  |  | 193 |  |
| `criado_em` | timestamptz | ✔ | `now()` |  |  | 193 |  |

**Índices:** `ux_cci_tarefa_pedido_pendente` UNIQUE (tarefa_id, tipo) where status = 'pendente' (193); `ix_cci_tarefa_pedido_status` (status, criado_em) (193)

**RLS:** habilitado (193)
- `cci_tarefa_pedido_sel`: for select using (cci_tarefa_visivel(tarefa_id)) (193)
**Realtime:** publicada em `supabase_realtime` (211 (DO loop))

### `cci_tarefa_aviso`

**Propósito:** Fila de avisos (push/notificação) de tarefa agendados no expediente do responsável.  
**Migrations:** 230

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | bigint | ✔ |  | PK | GENERATED ALWAYS AS IDENTITY | 230 |  |
| `tarefa_id` | uuid | ✔ |  | → cci_tarefa(id) ON DELETE CASCADE |  | 230 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 230 |  |
| `tipo` | text | ✔ |  |  | CHECK (tipo in ('criada', 'vencendo')) | 230 |  |
| `enviar_em` | timestamptz | ✔ |  |  |  | 230 |  |
| `enviado_em` | timestamptz |  |  |  |  | 230 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 230 |  |

**Índices:** `ix_cci_tarefa_aviso_pendente` (enviar_em) where enviado_em is null (230); `ix_cci_tarefa_aviso_tarefa` (tarefa_id) (230)

**RLS:** habilitado (230)
- (sem policies → acesso só via service_role / funções SECURITY DEFINER)

**Notas:**
- RLS ligado e **sem policies** + `revoke all from anon, authenticated` (230): só funções SECURITY DEFINER / cron.

---
## 13. IA (Claude)

### `configuracoes_ia`

**Propósito:** Singleton: chave/modelo/params da Claude API (segredo; `api_key` **sem SELECT para authenticated** desde a 249 — o navegador vê só `tem_chave`; usado pelo ia-proxy via service_role).  
**Migrations:** 047, 124, 249

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | int | ✔ | `1` | PK |  | 047 |  |
| `api_key` | text |  |  |  |  | 047 |  |
| `modelo` | text | ✔ | `'claude-opus-4-7'` |  |  | 047 |  |
| `max_tokens` | int | ✔ | `20000` |  |  | 047 |  |
| `adaptive_thinking` | boolean | ✔ | `true` |  |  | 047 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 047 |  |
| `atualizado_em` | timestamptz |  | `now()` |  |  | 047 |  |
| `atualizado_por` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 047 |  |
| `tem_chave` | boolean |  |  |  | gerada: `coalesce(api_key,'') <> ''` (stored) | 249 | o que o navegador lê no lugar da chave |

**Constraints de tabela:**
- `constraint chk_configuracoes_ia_singleton check (id = 1)` (047)

**RLS:** habilitado (124)
- `configuracoes_ia_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (124)

**Notas:**
- `revoke all ... from anon` (124). Default de `modelo` = `claude-opus-4-7` (047) — valor de dados, não validado aqui.

### `analise_ia_relatorios`

**Propósito:** Cache das análises de IA por (escopo, aba, ano, mês) + notas explicativas do consultor.  
**Migrations:** 165, 166, 201, 232

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 165 |  |
| `escopo` | text | ✔ |  |  |  | 165 |  |
| `aba` | text | ✔ |  |  |  | 165 |  |
| `ano` | int | ✔ |  |  |  | 165 |  |
| `mes` | int | ✔ |  |  | CHECK (mes between 1 and 12) | 165 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE CASCADE |  | 165 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE CASCADE |  | 165 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE CASCADE |  | 165 |  |
| `insights` | jsonb |  |  |  |  | 165 |  |
| `dados` | jsonb |  |  |  |  | 165 |  |
| `usage` | jsonb |  |  |  |  | 165 |  |
| `gerado_em` | timestamptz |  |  |  |  | 165 |  |
| `gerado_por` | uuid |  |  |  |  | 165 |  |
| `nota` | text | ✔ | `''` |  |  | 165 |  |
| `nota_atualizada_em` | timestamptz |  |  |  |  | 165 |  |
| `nota_por` | uuid |  |  |  |  | 165 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 165 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 165 |  |
| `notas_itens` | jsonb | ✔ | `'{}'::jsonb` |  |  | 166 |  |

**Constraints de tabela:**
- `unique (escopo, aba, ano, mes)` (165)
- `constraint analise_ia_relatorios_aba_check check (aba in ('vendas', 'dre', 'fluxo', 'geral', 'fluxo_quedas', 'controller'))` (232)

**Índices:** `idx_analise_ia_rel_periodo` (escopo, ano, mes) (165)

**Triggers:**
- `trg_analise_ia_rel_updated` — before update for each row → `update_updated_at()` (165) — seta `updated_at = now()`

**RLS:** habilitado (165)
- `analise_ia_rel_sel`: for select using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id)) (165)
- `analise_ia_rel_ins`: for insert with check (cci_is_admin()) (165)
- `analise_ia_rel_upd`: for update using (cci_is_admin()) with check (cci_is_admin()) (165)
- `analise_ia_rel_del`: for delete using (cci_is_admin()) (165)

**Notas:**
- O check de `aba` foi trocado por DO-loop (drop por nome descoberto em pg_constraint) em 201 e 232; estado final = o da 232.

---
## 14. Asaas / NFS-e / Banco Inter

### `configuracoes_asaas`

**Propósito:** Credenciais e defaults Asaas (NFS-e) — segredo, admin-only.  
**Migrations:** 004, 125, 169, 282

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 004 |  |
| `nome` | text | ✔ | `'Padrao'` |  |  | 004 |  |
| `api_key` | text | ✔ |  |  |  | 004 |  |
| `ambiente` | text | ✔ | `'sandbox'` |  | CHECK (ambiente in ('sandbox', 'producao')) | 004 |  |
| `wallet_id` | text |  |  |  |  | 004 |  |
| `municipio_servico_id` | text |  |  |  |  | 004 |  |
| `municipio_servico_codigo` | text |  |  |  |  | 004 |  |
| `municipio_servico_descricao` | text |  |  |  |  | 004 |  |
| `aliquota_iss` | numeric(5,2) |  | `0` |  |  | 004 |  |
| `observacoes_padrao` | text |  |  |  |  | 004 |  |
| `ativo` | boolean |  | `true` |  |  | 004 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 004 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 004 |  |
| `national_service_code` | text |  |  |  |  | 169 | 💬 Código de Tributação Nacional / NBS padrão (Portal Nacional NFS-e). Ex: 17.03.03. Usado quando a nota/agendamento não informa um específico. |
| `serie` | text |  | `'1'` |  |  | 169 | 💬 Série padrão da NFS-e no Portal Nacional. Ex: 1. |
| `tem_chave` | boolean |  |  |  | gerada: `coalesce(api_key, '') <> ''` | 282 |  |

**Triggers:**
- `trg_configuracoes_asaas_updated` — before update for each row → `update_updated_at()` (004) — seta `updated_at = now()`

**RLS:** habilitado (125)
- `configuracoes_asaas_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (125)

**Notas:**
- `revoke all ... from anon` (125).
- SELECT **por coluna**, sem `api_key` (282): coluna nova precisa de `grant select (col) ... to authenticated`. A tela grava a chave, mas não a lê; as Edges leem com service_role.

### `asaas_customers`

**Propósito:** Cache de customers criados no Asaas.  
**Migrations:** 004, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 004 |  |
| `config_id` | uuid | ✔ |  | → configuracoes_asaas(id) ON DELETE CASCADE |  | 004 |  |
| `cliente_nome` | text | ✔ |  |  |  | 004 |  |
| `cliente_cnpj` | text |  |  |  |  | 004 |  |
| `asaas_customer_id` | text | ✔ |  |  |  | 004 |  |
| `email` | text |  |  |  |  | 004 |  |
| `phone` | text |  |  |  |  | 004 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 004 |  |

**Constraints de tabela:**
- `unique(config_id, asaas_customer_id)` (004)

**Índices:** `idx_asaas_customers_config` (config_id) (004); `idx_asaas_customers_cnpj` (cliente_cnpj) (004)

**RLS:** habilitado (115)
- `asaas_customers_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `notas_fiscais_asaas`

**Propósito:** Cache local das NFS-e emitidas via Asaas.  
**Migrations:** 004, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 004 |  |
| `config_id` | uuid | ✔ |  | → configuracoes_asaas(id) ON DELETE CASCADE |  | 004 |  |
| `asaas_invoice_id` | text | ✔ |  |  |  | 004 |  |
| `numero` | text |  |  |  |  | 004 |  |
| `cliente_nome` | text | ✔ |  |  |  | 004 |  |
| `cliente_cnpj` | text |  |  |  |  | 004 |  |
| `valor` | numeric(14,2) | ✔ |  |  |  | 004 |  |
| `valor_iss` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `valor_pis` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `valor_cofins` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `valor_inss` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `valor_ir` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `valor_csll` | numeric(14,2) |  | `0` |  |  | 004 |  |
| `data_emissao` | date |  |  |  |  | 004 |  |
| `data_autorizacao` | timestamptz |  |  |  |  | 004 |  |
| `status` | text |  | `'PENDING'` |  |  | 004 |  |
| `servico_descricao` | text |  |  |  |  | 004 |  |
| `observacoes` | text |  |  |  |  | 004 |  |
| `pdf_url` | text |  |  |  |  | 004 |  |
| `xml_url` | text |  |  |  |  | 004 |  |
| `erro_mensagem` | text |  |  |  |  | 004 |  |
| `raw_json` | jsonb |  |  |  |  | 004 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 004 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 004 |  |

**Constraints de tabela:**
- `unique(config_id, asaas_invoice_id)` (004)

**Índices:** `idx_asaas_nf_config` (config_id) (004); `idx_asaas_nf_status` (status) (004); `idx_asaas_nf_data` (data_emissao desc) (004)

**Triggers:**
- `trg_notas_fiscais_asaas_updated` — before update for each row → `update_updated_at()` (004) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `nf_asaas_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `nfse_agendamentos`

**Propósito:** Agendamento recorrente de NFS-e (modelo antigo, 029) (inferido: substituído por agendamentos_nf).  
**Migrations:** 029, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 029 |  |
| `asaas_config_id` | uuid | ✔ |  | → configuracoes_asaas(id) ON DELETE CASCADE |  | 029 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 029 |  |
| `cliente_nome` | text | ✔ |  |  |  | 029 |  |
| `cliente_cnpj` | text | ✔ |  |  |  | 029 |  |
| `cliente_email` | text |  |  |  |  | 029 |  |
| `descricao_servico` | text | ✔ |  |  |  | 029 |  |
| `observacoes` | text |  |  |  |  | 029 |  |
| `valor` | numeric(14, 2) | ✔ |  |  |  | 029 |  |
| `deducoes` | numeric(14, 2) |  | `0` |  |  | 029 |  |
| `aliquota_iss` | numeric(6, 4) |  |  |  |  | 029 |  |
| `municipio_servico_id` | text |  |  |  |  | 029 |  |
| `municipio_servico_codigo` | text |  |  |  |  | 029 |  |
| `municipio_servico_descricao` | text |  |  |  |  | 029 |  |
| `frequencia` | text | ✔ | `'mensal'` |  | CHECK (frequencia in ('mensal')) | 029 |  |
| `dia_do_mes` | int | ✔ |  |  | CHECK (dia_do_mes between 1 and 31) | 029 |  |
| `data_inicio` | date | ✔ | `current_date` |  |  | 029 |  |
| `data_fim` | date |  |  |  |  | 029 |  |
| `proxima_emissao` | date |  |  |  |  | 029 |  |
| `ultima_emissao` | date |  |  |  |  | 029 |  |
| `ultimo_erro` | text |  |  |  |  | 029 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 029 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 029 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 029 |  |

**Índices:** `idx_nfse_agend_config` (asaas_config_id) (029); `idx_nfse_agend_cliente` (cliente_id) (029); `idx_nfse_agend_proxima` (proxima_emissao) where ativo = true (029)

**Triggers:**
- `trg_nfse_agend_updated` — before update for each row → `update_updated_at()` (029) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `nfse_agendamentos_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

**Notas:**
- Sem uso aparente pelo cron atual (o cron 089 chama `agendamentos-nf-emitir`, que usa agendamentos_nf) — tabela legada; o único service que a usa (nfseAgendamentosService.js) não é importado em lugar nenhum.

### `agendamentos_nf`

**Propósito:** Regras de emissão recorrente de NFS-e (cron diário agendamentos_nf_emitir_diario → Edge Function).  
**Migrations:** 088, 090, 101, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 088 |  |
| `config_id` | uuid | ✔ |  | → configuracoes_asaas(id) ON DELETE CASCADE |  | 088 |  |
| `cliente_id` | uuid |  |  |  |  | 088 |  |
| `cliente_nome` | text | ✔ |  |  |  | 088 |  |
| `cliente_cnpj` | text |  |  |  |  | 088 |  |
| `cliente_email` | text |  |  |  |  | 088 |  |
| `descricao` | text | ✔ |  |  |  | 088 |  |
| `observacoes` | text |  |  |  |  | 088 |  |
| `valor` | numeric(15,2) | ✔ |  |  |  | 088 |  |
| `deducoes` | numeric(15,2) |  | `0` |  |  | 088 |  |
| `aliquota_iss` | numeric(5,2) |  |  |  |  | 088 |  |
| `national_service_code` | text | ✔ |  |  |  | 088 |  |
| `serie` | text |  | `'1'` |  |  | 088 |  |
| `periodicidade` | text | ✔ | `'mensal'` |  | CHECK (periodicidade in ('mensal')) | 088 |  |
| `dia_emissao` | text | ✔ | `'ultimo'` |  |  | 088 |  |
| `ativo` | boolean |  | `true` |  |  | 088 |  |
| `proxima_emissao` | date |  |  |  |  | 088 |  |
| `ultima_emissao` | date |  |  |  |  | 088 |  |
| `notas_emitidas` | int |  | `0` |  |  | 088 |  |
| `ultimo_erro` | text |  |  |  |  | 088 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 088 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 088 |  |
| `cliente_cep` | text |  |  |  |  | 090 |  |
| `cliente_endereco` | text |  |  |  |  | 090 |  |
| `cliente_numero` | text |  |  |  |  | 090 |  |
| `cliente_bairro` | text |  |  |  |  | 090 |  |
| `cliente_cidade` | text |  |  |  |  | 090 |  |
| `cliente_estado` | text |  |  |  |  | 090 |  |

**Constraints de tabela:**
- `constraint agendamentos_nf_dia_emissao_check check (dia_emissao = 'ultimo' or dia_emissao ~ '^[1-9]$\|^[12][0-9]$\|^3[01]$')` (101)

**Índices:** `idx_agendamentos_nf_config` (config_id) (088); `idx_agendamentos_nf_proxima` (proxima_emissao) where ativo (088); `idx_agendamentos_nf_cliente` (cliente_id) (088)

**Triggers:**
- `trg_agendamento_nf_proxima` — before insert or update for each row → `trg_agendamento_nf_calcular_proxima()` (088) — recalcula `proxima_emissao` quando muda periodicidade/dia/ultima_emissao ou no INSERT
- `trg_agendamentos_nf_updated` — before update for each row → `update_updated_at()` (088) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `agendamentos_nf_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_inter_conta`

**Propósito:** Conta Banco Inter (API PJ) da própria CCI (singleton). Segredos no Vault.  
**Migrations:** 186, 187, 190

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 186 |  |
| `nome` | text | ✔ | `'Banco Inter'` |  |  | 186 |  |
| `conta_corrente` | text |  |  |  |  | 186 |  |
| `client_id` | text | ✔ |  |  |  | 186 |  |
| `escopos` | text | ✔ | `'extrato.read boleto-cobranca.read boleto-cobranca.write'` |  |  | 186 | default alterado (190) |
| `certificado_validade` | timestamptz |  |  |  |  | 186 |  |
| `tem_segredos` | boolean | ✔ | `false` |  |  | 186 |  |
| `ativo` | boolean | ✔ | `true` |  |  | 186 |  |
| `ultimo_teste_em` | timestamptz |  |  |  |  | 186 |  |
| `ultimo_teste_ok` | boolean |  |  |  |  | 186 |  |
| `ultimo_teste_msg` | text |  |  |  |  | 186 |  |
| `ultima_sincronizacao_em` | timestamptz |  |  |  |  | 186 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 186 |  |
| `updated_at` | timestamptz | ✔ | `now()` |  |  | 186 |  |
| `ambiente` | text | ✔ | `'producao'` |  |  | 187 |  |

**Constraints de tabela:**
- `constraint cci_inter_conta_ambiente_check check (ambiente in ('producao', 'sandbox'))` (187)

**Índices:** `ux_cci_inter_conta_unica` UNIQUE ((true)) (186)

**Triggers:**
- `trg_cci_inter_conta_updated` — before update for each row → `update_updated_at()` (186) — seta `updated_at = now()`

**RLS:** habilitado (186)
- `cci_inter_conta_sel`: for select using (cci_pode_banco_inter() or cci_pode_receber_inter()) (190)

**Notas:**
- Escrita só pela Edge Function `inter-api` (service_role). Segredos (client_secret, cert, key) no Vault via `cci_inter_set_segredos`/`cci_inter_get_segredos`. Índice único em `(true)` força uma única linha.

### `cci_inter_extrato`

**Propósito:** Extrato sincronizado da conta Inter da CCI.  
**Migrations:** 186, 189

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id_transacao` | text | ✔ |  | PK |  | 186 |  |
| `conta_id` | uuid | ✔ |  | → cci_inter_conta(id) ON DELETE CASCADE |  | 186 |  |
| `data_transacao` | date | ✔ |  |  |  | 186 |  |
| `data_inclusao` | timestamptz |  |  |  |  | 186 |  |
| `tipo_operacao` | char(1) | ✔ |  |  | CHECK (tipo_operacao in ('C','D')) | 186 |  |
| `tipo_transacao` | text |  |  |  |  | 186 |  |
| `valor` | numeric | ✔ |  |  |  | 186 | tipo era numeric(14,2) (189) |
| `titulo` | text |  |  |  |  | 186 |  |
| `descricao` | text |  |  |  |  | 186 |  |
| `detalhes` | jsonb |  |  |  |  | 186 |  |
| `sincronizado_em` | timestamptz | ✔ | `now()` |  |  | 186 |  |

**Índices:** `ix_cci_inter_extrato_data` (conta_id, data_transacao) (186)

**RLS:** habilitado (186)
- `cci_inter_extrato_sel`: for select using (cci_pode_banco_inter()) (186)

### `cci_inter_cobranca`

**Propósito:** Boletos (Cobrança v3) da conta Inter da CCI — contas a receber da CCI.  
**Migrations:** 190

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `codigo_solicitacao` | text | ✔ |  | PK |  | 190 |  |
| `conta_id` | uuid | ✔ |  | → cci_inter_conta(id) ON DELETE CASCADE |  | 190 |  |
| `seu_numero` | text |  |  |  |  | 190 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 190 |  |
| `pagador_nome` | text |  |  |  |  | 190 |  |
| `pagador_cpf_cnpj` | text |  |  |  |  | 190 |  |
| `data_emissao` | date |  |  |  |  | 190 |  |
| `data_vencimento` | date |  |  |  |  | 190 |  |
| `valor_nominal` | numeric |  |  |  |  | 190 |  |
| `situacao` | text |  |  |  |  | 190 |  |
| `data_situacao` | date |  |  |  |  | 190 |  |
| `valor_recebido` | numeric |  |  |  |  | 190 |  |
| `nosso_numero` | text |  |  |  |  | 190 |  |
| `linha_digitavel` | text |  |  |  |  | 190 |  |
| `pix_copia_cola` | text |  |  |  |  | 190 |  |
| `detalhes` | jsonb |  |  |  |  | 190 |  |
| `emitido_por` | uuid |  |  |  |  | 190 |  |
| `sincronizado_em` | timestamptz | ✔ | `now()` |  |  | 190 |  |

**Índices:** `ix_cci_inter_cobranca_venc` (conta_id, data_vencimento) (190); `ix_cci_inter_cobranca_cliente` (cliente_id) (190)

**RLS:** habilitado (190)
- `cci_inter_cobranca_sel`: for select using (cci_pode_receber_inter()) (190)

---
## 15. Financeiro interno da CCI

### `cci_plano_contas`

**Propósito:** Plano de contas contábil interno da CCI.  
**Migrations:** 012, 013, 014, 116

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 012 |  |
| `codigo` | text | ✔ |  |  |  | 012 |  |
| `nome` | text | ✔ |  |  |  | 012 |  |
| `classificacao` | text | ✔ | `'analitica'` |  |  | 012 |  |
| `natureza` | text | ✔ | `'despesa'` |  |  | 012 |  |
| `parent_id` | uuid |  |  | → cci_plano_contas(id) ON DELETE SET NULL |  | 012 |  |
| `ativo` | boolean |  | `true` |  |  | 012 |  |
| `observacoes` | text |  |  |  |  | 012 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 012 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 012 |  |
| `grupo` | text | ✔ | `'despesa'` |  |  | 013 |  |

**Constraints de tabela:**
- `unique(codigo)` (012)
- `constraint cci_plano_contas_classificacao_check check (classificacao in ('A', 'S'))` (013)
- `constraint cci_plano_contas_natureza_check check (natureza in ('devedora', 'credora'))` (013)
- `constraint cci_plano_contas_grupo_check check (grupo in ('ativo', 'passivo', 'patrimonio', 'receita', 'despesa', 'custo'))` (014)

**Índices:** `idx_cci_plano_parent` (parent_id) (012); `idx_cci_plano_codigo` (codigo) (012); `idx_cci_plano_natureza` (natureza) (012)

**Triggers:**
- `trg_cci_plano_updated` — before update for each row → `update_updated_at()` (012) — seta `updated_at = now()`

**RLS:** habilitado (116)
- `plano_contas_read`: for select using (true) (116)
- `plano_contas_write`: for all using (cci_is_admin()) with check (cci_is_admin()) (116)

**Notas:**
- ⚠ Defaults inconsistentes com os CHECKs: `classificacao` default `'analitica'` mas check só aceita ('A','S'); `natureza` default `'despesa'` mas check só aceita ('devedora','credora') (013 renomeou/trocou os checks e não ajustou os defaults). Insert sem informar esses campos falha.

### `cci_fornecedores`

**Propósito:** Fornecedores da CCI.  
**Migrations:** 012, 112

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 012 |  |
| `nome` | text | ✔ |  |  |  | 012 |  |
| `cpf_cnpj` | text |  |  |  |  | 012 |  |
| `email` | text |  |  |  |  | 012 |  |
| `telefone` | text |  |  |  |  | 012 |  |
| `observacoes` | text |  |  |  |  | 012 |  |
| `ativo` | boolean |  | `true` |  |  | 012 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 012 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 012 |  |

**Índices:** `idx_cci_fornecedor_nome` (nome) (012); `idx_cci_fornecedor_cnpj` (cpf_cnpj) (012)

**Triggers:**
- `trg_cci_fornecedor_updated` — before update for each row → `update_updated_at()` (012) — seta `updated_at = now()`

**RLS:** habilitado (112)
- `fornecedores_admin_all`: for all using (cci_is_admin()) with check (cci_is_admin()) (112)

### `cci_contas_pagar`

**Propósito:** Contas a pagar da CCI.  
**Migrations:** 012, 013, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 012 |  |
| `fornecedor_id` | uuid |  |  | → cci_fornecedores(id) ON DELETE SET NULL |  | 012 |  |
| `plano_conta_id` | uuid |  |  | → cci_plano_contas(id) ON DELETE SET NULL |  | 012 |  |
| `descricao` | text | ✔ |  |  |  | 012 |  |
| `numero_documento` | text |  |  |  |  | 012 |  |
| `data_emissao` | date |  |  |  |  | 012 |  |
| `vencimento` | date | ✔ |  |  |  | 012 |  |
| `data_pagamento` | date |  |  |  |  | 012 |  |
| `valor` | numeric(14, 2) | ✔ |  |  |  | 012 |  |
| `valor_pago` | numeric(14, 2) |  |  |  |  | 012 |  |
| `juros` | numeric(14, 2) |  | `0` |  |  | 012 |  |
| `desconto` | numeric(14, 2) |  | `0` |  |  | 012 |  |
| `forma_pagamento` | text |  |  |  |  | 012 |  |
| `status` | text | ✔ | `'aberto'` |  | CHECK (status in ('aberto', 'pago', 'vencido', 'cancelado', 'parcial')) | 012 |  |
| `parcela` | integer |  | `1` |  |  | 012 |  |
| `quantidade_parcelas` | integer |  | `1` |  |  | 012 |  |
| `observacoes` | text |  |  |  |  | 012 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 012 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 012 |  |
| `motivo_lancamento_id` | uuid |  |  | → cci_motivos_movimentacao(id) ON DELETE SET NULL |  | 013 |  |
| `motivo_pagamento_id` | uuid |  |  | → cci_motivos_movimentacao(id) ON DELETE SET NULL |  | 013 |  |

**Índices:** `idx_cci_cp_fornecedor` (fornecedor_id) (012); `idx_cci_cp_plano` (plano_conta_id) (012); `idx_cci_cp_status` (status) (012); `idx_cci_cp_vencimento` (vencimento) (012)

**Triggers:**
- `trg_cci_cp_updated` — before update for each row → `update_updated_at()` (012) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `contas_pagar_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_motivos_movimentacao`

**Propósito:** Motivos de movimentação (débito/crédito padrão) para lançamentos da CCI.  
**Migrations:** 013, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 013 |  |
| `codigo` | text | ✔ |  | UQ |  | 013 |  |
| `nome` | text | ✔ |  |  |  | 013 |  |
| `descricao` | text |  |  |  |  | 013 |  |
| `tipo_operacao` | text | ✔ | `'outro'` |  | CHECK (tipo_operacao in ( 'lancamento_pagar', 'pagamento_pagar', 'lancamento_receber', 'recebimento', 'transferencia', 'ajuste', 'outro' )) | 013 |  |
| `conta_debito_id` | uuid |  |  | → cci_plano_contas(id) ON DELETE RESTRICT |  | 013 |  |
| `conta_credito_id` | uuid |  |  | → cci_plano_contas(id) ON DELETE RESTRICT |  | 013 |  |
| `ativo` | boolean |  | `true` |  |  | 013 |  |
| `observacoes` | text |  |  |  |  | 013 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 013 |  |
| `updated_at` | timestamptz |  | `now()` |  |  | 013 |  |

**Índices:** `idx_motivos_tipo` (tipo_operacao) (013); `idx_motivos_debito` (conta_debito_id) (013); `idx_motivos_credito` (conta_credito_id) (013)

**Triggers:**
- `trg_cci_motivos_updated` — before update for each row → `update_updated_at()` (013) — seta `updated_at = now()`

**RLS:** habilitado (115)
- `motivos_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

### `cci_lancamentos_contabeis`

**Propósito:** Lançamentos contábeis (partidas dobradas) da CCI.  
**Migrations:** 013, 115

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 013 |  |
| `data_competencia` | date | ✔ |  |  |  | 013 |  |
| `data_lancamento` | timestamptz |  | `now()` |  |  | 013 |  |
| `motivo_id` | uuid |  |  | → cci_motivos_movimentacao(id) ON DELETE SET NULL |  | 013 |  |
| `conta_debito_id` | uuid | ✔ |  | → cci_plano_contas(id) ON DELETE RESTRICT |  | 013 |  |
| `conta_credito_id` | uuid | ✔ |  | → cci_plano_contas(id) ON DELETE RESTRICT |  | 013 |  |
| `valor` | numeric(14, 2) | ✔ |  |  |  | 013 |  |
| `historico` | text | ✔ |  |  |  | 013 |  |
| `origem_tipo` | text |  |  |  | CHECK (origem_tipo in ('conta_pagar', 'conta_receber', 'pagamento', 'ajuste', 'manual')) | 013 |  |
| `origem_id` | uuid |  |  |  |  | 013 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 013 |  |

**Índices:** `idx_lanc_data` (data_competencia) (013); `idx_lanc_debito` (conta_debito_id) (013); `idx_lanc_credito` (conta_credito_id) (013); `idx_lanc_origem` (origem_tipo, origem_id) (013)

**RLS:** habilitado (115)
- `lancamentos_admin`: for all using (cci_is_admin()) with check (cci_is_admin()) (115)

---
## 16. Notificações / push

### `notificacoes`

**Propósito:** Notificações in-app (o "sino"), uma linha por destinatário; insert dispara push.  
**Migrations:** 044, 122, 219, 224

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 044 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 044 |  |
| `remetente_id` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE SET NULL |  | 044 |  |
| `titulo` | text | ✔ |  |  |  | 044 |  |
| `mensagem` | text |  |  |  |  | 044 |  |
| `tipo` | text | ✔ | `'info'` |  | CHECK (tipo in ('info', 'sucesso', 'aviso', 'erro')) | 044 |  |
| `link` | text |  |  |  |  | 044 |  |
| `lida_em` | timestamptz |  |  |  |  | 044 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 044 |  |

**Índices:** `idx_notif_usuario` (usuario_id) (044); `idx_notif_lida` (usuario_id, lida_em) (044); `idx_notif_created` (created_at desc) (044)

**Triggers:**
- `trg_notificacoes_push` — after insert for each row → `cci_push_disparar()` (219) — se o usuário tem push_inscricoes, chama a Edge Function `push-enviar` via `net.http_post` (service_role key lida do Vault; URL do projeto hardcoded); erros não bloqueiam o insert

**RLS:** habilitado (122)
- `notificacoes_owner`: for all using (cci_is_admin() or usuario_id = cci_jwt_usuario_id()) with check (cci_is_admin() or usuario_id = cci_jwt_usuario_id()) (122)
**Realtime:** publicada em `supabase_realtime` (224, bloco DO)

**Notas:**
- Inserção normalmente via função `cci_notificar(...)` (SECURITY DEFINER).

### `push_inscricoes`

**Propósito:** Inscrições Web Push (aparelhos) de cada usuário.  
**Migrations:** 219

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 219 |  |
| `usuario_id` | uuid | ✔ |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 219 |  |
| `endpoint` | text | ✔ |  |  |  | 219 |  |
| `p256dh` | text | ✔ |  |  |  | 219 |  |
| `auth` | text | ✔ |  |  |  | 219 |  |
| `user_agent` | text |  |  |  |  | 219 |  |
| `created_at` | timestamptz | ✔ | `now()` |  |  | 219 |  |
| `atualizado_em` | timestamptz | ✔ | `now()` |  |  | 219 |  |

**Constraints de tabela:**
- `constraint push_inscricoes_unica unique (usuario_id, endpoint)` (219)

**Índices:** `idx_push_inscricoes_usuario` (usuario_id) (219)

**RLS:** habilitado (219)
- `push_insc_dono`: for all using (usuario_id = cci_jwt_usuario_id()) with check (usuario_id = cci_jwt_usuario_id()) (219)

---
## 17. Misc / telemetria

### `cci_uso_portal`

**Propósito:** Telemetria de pageviews do portal cliente (1 insert por pageview).  
**Migrations:** 058, 122

| Coluna | Tipo | NN | Default | PK/UQ/FK | Check / gerada | Mig | Obs |
|---|---|---|---|---|---|---|---|
| `id` | uuid | ✔ | `gen_random_uuid()` | PK |  | 058 |  |
| `usuario_id` | uuid |  |  | → cci_usuarios_sistema(id) ON DELETE CASCADE |  | 058 |  |
| `tipo_portal` | text |  |  |  | CHECK (tipo_portal in ('webposto', 'autosystem')) | 058 |  |
| `chave_api_id` | uuid |  |  | → chaves_api(id) ON DELETE SET NULL |  | 058 |  |
| `as_rede_id` | uuid |  |  | → as_rede(id) ON DELETE SET NULL |  | 058 |  |
| `cliente_id` | uuid |  |  | → clientes(id) ON DELETE SET NULL |  | 058 |  |
| `path` | text | ✔ |  |  |  | 058 |  |
| `user_agent` | text |  |  |  |  | 058 |  |
| `created_at` | timestamptz |  | `now()` |  |  | 058 |  |

**Índices:** `idx_uso_usuario` (usuario_id, created_at desc) (058); `idx_uso_path` (path) (058); `idx_uso_created_at` (created_at desc) (058); `idx_uso_rede_wp` (chave_api_id, created_at desc) (058); `idx_uso_rede_as` (as_rede_id, created_at desc) (058)

**RLS:** habilitado (122)
- `uso_portal_ins`: for insert with check (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id)) (122)
- `uso_portal_sel`: for select using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id)) (122)

---
## 18. Tabelas criadas e depois DROPADAS (não existem no estado final)

| Tabela | Criada | Dropada | O que era |
|---|---|---|---|
| `bpo_conciliacoes_caixas` | 026 (RLS na 120) | 240 | Status de conciliação de caixas por cliente/data (cliente via relatório de fechamento). |
| `cci_reunioes`, `cci_reunioes_kpis` | 055 | 056 | CRUD de reuniões + KPIs — feature descartada (055 mantida só como histórico). |
| `as_rede_conta_receber_categoria` | 059 | 060 (cascade) | Classificação por conta individual de contas a receber Autosystem — substituída por `as_rede_categoria_prefixo`. |
| `cliente_mascara_dre`, `cliente_mascara_fluxo` | 152 | 153 | Allowlist de máscaras por empresa — voltou a ser por rede (`mascara_*_rede`). |
| `mascara_dre_rede`, `mascara_fluxo_rede` (1ª versão) | 151 | 152 | Recriadas na 153 (ver seção 5). |
| `cci_precificacao_vinculo` | 103 | 164 | Vínculo item da calculadora de precificação ↔ serviço (feature removida). |
| `cci_suporte_conversa`, `cci_suporte_mensagem` | 066 (+067) | 229 (cascade) | Chat de suporte (estavam no realtime; funções `f_suporte_mensagem_inserida`, `cci_pode_ver_conversa`, `cci_e_dono_conversa`, `cci_suporte_marcar_lido` também dropadas na 229). Bucket `suporte-anexos` removido na 229. |
| `cci_melhorias`, `cci_melhorias_comentarios`, `cci_melhorias_anexos` | 054 / 099 | 229 (cascade) | Solicitações de melhoria/falha dos clientes. Bucket `melhorias` removido na 229. |
| `cci_mensagens_iniciais`, `cci_mensagens_iniciais_views` | 053 | 229 (cascade) | Modal de mensagem inicial ao logar (1x por usuário). |

Nenhuma dessas tabelas dropadas é referenciada em `src/` ou `supabase/functions/` (só em `docs/seguranca/*.md`, que ficaram históricos), e nenhuma função ainda existente no estado final as referencia (as que referenciavam foram dropadas na 229).

---

## 19. Storage (schema `storage`)

Buckets (todos `public = false`):

| Bucket | Criado | Usado por | Policies em `storage.objects` (estado final) |
|---|---|---|---|
| `extratos-bancarios` | 021, 249 | `extratos_sel` (authenticated, `cci_storage_empresa_visivel(name, 2)` — pasta 2 = cliente_id); ins/upd/del só `cci_is_admin()` | tenant ✅ (249) |
| `nfs-manifestacao` | 061, 249 | `nfs_manif_sel/ins/upd/del` (authenticated, `cci_storage_empresa_visivel(name, 1)` — pasta 1 = cliente_id) | tenant ✅ (249) |
| `outras-contas` | 065, 249 | `outras_contas_sel/ins/upd/del` (authenticated, `cci_storage_empresa_visivel(name, 1)`) | tenant ✅ (249) |
| `pendencias-anexos` | 257 (15 MB; imagens/PDF/planilhas/docs/csv/txt/xml/zip/octet-stream) | `cci_pendencia_anexo.storage_path` | `pendencias_anexos_sel/ins` — `bucket_id = 'pendencias-anexos' and cci_pendencia_visivel_path(name)` (1º segmento = pendencia_id; mesma regra de quem vê a pendência); `pendencias_anexos_del` só `cci_is_admin()` |
| `tarefas-evidencias` | 192 (15 MB; imagens/PDF/docs) | `cci_tarefa_evidencia.storage_path` | `tarefas_evid_sel/ins/del` — `bucket_id = 'tarefas-evidencias' and cci_tarefa_visivel_path(name)` (1º segmento do path = tarefa_id) |
| `sangrias-retiradas` | 198 (15 MB; imagens/PDF) | `cliente_sangrias_fechamento.retiradas` (comprovantes) | `sangrias_ret_sel/ins` TO authenticated — `bucket_id = 'sangrias-retiradas' and cci_sangria_path_visivel(name)` (1º segmento = cliente_id) |
| ~~`melhorias`~~, ~~`suporte-anexos`~~ | 099 / 066 | — | removidos na 229 (policies dropadas; o DELETE do bucket pode falhar por SQL — a 229 avisa para remover pela API do Storage) |

Os três buckets antigos (`extratos-bancarios`, `nfs-manifestacao`, `outras-contas`) seguem com policy só por `bucket_id` — confere com o resíduo "Storage buckets still allow-all" do CLAUDE.md.

---

## 20. Views e materialized views

| View | Tipo | Migration | Definição | Grants |
|---|---|---|---|---|
| `v_cci_webposto_vendas_validas` | view comum | 074, 248 | `cci_webposto_venda_item i JOIN cci_webposto_venda v` (mesma chave rede+empresa+venda) `WHERE v.cancelada = 'N'` **e** (248) `cci_is_admin()` ou service_role ou `i.chave_api_id = cci_jwt_chave_api_id()` (via `(select …)` = initplan); colunas do item + `v.raw->>'funcionarioCodigo' AS funcionario_codigo` | `GRANT SELECT ... TO authenticated` (anon revogado na 248) |

- **Não há materialized views.**
- A view é a base dos RPCs de vendas webposto (074–081, 132–147: `cci_webposto_*`), que são `SECURITY DEFINER` com gate de rede/permissão (137/141/147).
- A view roda como dona (sem `security_invoker`), por isso a RLS de `cci_webposto_venda(_item)` não se aplica a ela; até a 248 isso expunha vendas de todas as redes (inclusive a anon). **Corrigido na 248**: o `WHERE` da view repete a regra da RLS (admin / service_role / rede do JWT) e o SELECT de anon foi revogado.

---

## 21. Funções auxiliares de RLS (referência para as policies acima)

Todas leem claims do JWT custom (`auth.jwt()`), emitido pela Edge Function `auth-login`.

| Função | Última definição | O que faz |
|---|---|---|
| `cci_is_admin()` | 111 | `auth.jwt()->>'cci_tipo' = 'admin'` |
| `cci_jwt_tipo()` | 111 | claim `cci_tipo` (null = sem login) |
| `cci_jwt_usuario_id()` | 111 | claim `cci_usuario_id` |
| `cci_jwt_chave_api_id()` / `cci_jwt_as_rede_id()` | 111 | claims de rede do cliente |
| `cci_jwt_empresas()` | 234 | claim `empresas_permitidas` como uuid[] (null = todas) |
| `cci_nivel_admin()` | 149 | claim `cci_nivel_admin` (1/2/3) |
| `cci_rede_bate(chave, as)` | 111 | a linha é da rede do JWT (Webposto ou Autosystem) |
| `cci_pode_ver_cliente(cliente_id)` | 146 | admin OU (cliente pertence à rede do JWT E `cci_empresa_liberada`) |
| `cci_tem_permissao(p)` | 146 | admin OU `p ∈ cci_permissoes` |
| `cci_admin_acesso()` | 238 | `acesso_redes` do admin N1 logado (lido do banco, não do JWT) |
| `cci_admin_ve_rede(chave, as)` / `cci_acesso_ve_empresa(...)` | 238 | restrição de redes/empresas do admin N1 (usado em clientes, chaves_api, as_rede, empresas_api) |
| `cci_pode_ver_manifestacao(id)`, `cci_pode_ver_outra_conta(id)`, `cci_pode_ver_pendencia(id)`, `cci_pode_ver_pedido_compra(id)` | 121 | tabelas-filhas herdam o tenant da mãe (`cci_pode_ver_pendencia` reescrita na 246: escopo WP/AS/empresa **e** destinatário) |
| `cci_pendencia_para_mim(uuid[])` | 246 | lista nula/vazia = todos; senão o usuário do JWT precisa estar nela (invoker) |
| `cci_pode_ver_relatorio_bi(id)` | 145 | sem linhas em `cliente_relatorios_bi_usuario` = todos; senão só os usuários listados |
| `cci_tarefa_visivel(tarefa)` / `cci_tarefa_visivel_path(name)` | 192 | admin ou responsável da tarefa |
| `cci_sangria_path_visivel(name)` | 198 | 1º segmento do path = cliente_id visível |
| `cci_acesso_visivel(cliente, chave, as)` | 197 | admin OU (permissão `acessos` + rede + empresa) |
| `cci_pode_banco_inter()` / `cci_pode_receber_inter()` | 188 / 190 | admin N3 ou permissão `banco_inter` (/`contas_receber`) |

Observação: a restrição N1 da 238 só se aplica a `clientes`, `chaves_api`, `as_rede`, `empresas_api`; as demais tabelas usam `cci_is_admin()` puro (limitação documentada na própria 238).

---

## 22. Cron jobs (pg_cron) e configurações de banco

| Job | Agenda | Migration | O que chama |
|---|---|---|---|
| `webposto_sync_diario` | `0 4 * * *` (01:00 BRT) | 069 | `net.http_post` → Edge Function `webposto-sync-vendas-batch` (Bearer service_role do Vault) |
| `agendamentos_nf_emitir_diario` | `0 7 * * *` | 089 | `net.http_post` → Edge Function `agendamentos-nf-emitir` (status consultável via RPC `verificar_status_cron_nf`, 102) |
| `cci-tarefas-gerar-diario` | `5 3 * * *` | 192 | `select public.cci_tarefas_gerar()` (gera tarefas das rotinas) |
| `cci-purgar-redes-excluidas` | `* * * * *` | 200 | `select public.cci_purgar_redes_excluidas()` (purga cache/rede com `chaves_api.excluida_em`) |
| `cci-tarefas-avisos` | `*/5 * * * *` | 230 | `select public.cci_tarefas_avisos_enviar()` (dispara `cci_tarefa_aviso` pendentes) |
| `nf_manifestacao_sync` | `17 0,1,9-23 * * *` (06h–22h BRT, de hora em hora) | 261 | `select public.cci_nf_sync_disparar()` → `net.http_post` → Edge `nf-manifestacao-sync`, uma chamada por rede com `nf_manifestacao_sync_rede.automatico` |

- 222: `alter database postgres set timezone to 'America/Sao_Paulo'` (timestamptz continuam em UTC; pg_cron segue no fuso próprio).
- URL do projeto Supabase está hardcoded nas migrations 069, 089 e na função `cci_push_disparar` (219); a service_role key é lida do Vault (`vault.decrypted_secrets`), não está no SQL.

---

---

## Parte C — Funções, triggers e infraestrutura

> Coluna **EXECUTE (presumido)**: `PUBLIC` = default do Postgres não revogado; `anon*`/`authenticated*` = herdado das default privileges do Supabase (❓ confirmar no banco); sem asterisco = grant explícito na migration. Abrev.: **SD** = SECURITY DEFINER, **sp** = tem `set search_path`.

## C.1 Catálogo de funções (versão final)

Legenda: **SD** = `SECURITY DEFINER`; **sp** = tem `set search_path`. Chamador = `src/...` ou `functions/...` (grep de `.rpc('nome'`). "—" = sem chamador direto (helper/trigger/cron).

### C.11 Autosystem — credenciais e cripto

| Função (args) → retorno | SD/sp | Mig. | EXECUTE (presumido) | Propósito | Chamador |
|---|---|---|---|---|---|
| `as_rede_crypto_key()` → text | SD | 031 | service_role (248) | lê `vault.decrypted_secrets['as_rede_encryption_key']` | — |
| `as_rede_encrypt(text)` / `as_rede_decrypt(text)` → text | SD sp | 031 | service_role (248) | `pgp_sym_*` com a chave do Vault | — (usadas internamente por funções SD) |
| `as_rede_get_credenciais(p_id)` → table | SD sp | 248 | authenticated, service_role | só devolve linha se `auth.role()='service_role'` ou `cci_is_admin()` (248); ip/porta/banco/usuário decifrados; senha/token/URL completa **só p/ service_role** (URL mascarada p/ admin) | `src/services/autosystemService.js` (edição de rede, admin), `functions/_shared/autosystem-query.ts` |
| `as_rede_set_credenciais(p_id, ip, porta, banco, usuario, senha, tipo, https_url, https_token)` → void | SD sp | 248 | authenticated, service_role | atualiza colunas `*_enc` (null = mantém). Exige `cci_is_admin()` ou service_role (248), senão erro 42501 | `autosystemService.js` |
| `as_rede_create_full(nome, slug, ativo, ip, porta, banco, usuario, senha, tipo, https_url, https_token)` → uuid | SD sp | 248 | authenticated, service_role | insere `as_rede` + credenciais. Exige `cci_is_admin()` ou service_role (248) | `autosystemService.js` |
| `as_rede_get_https_token(p_id)` → text | SD sp | 207 | authenticated | só admin N3; devolve token do túnel | `autosystemService.js` |
| `as_rede_mascarar_url(text)` → text | — | 098 | PUBLIC… | utilitário de máscara do subdomínio | — |
| `as_rede_produto_mix_listar(p_rede_id)` / `_salvar(p_rede_id, jsonb)` | SD | 040 | PUBLIC, anon\*, authenticated\* | lista / replace-all da classificação de produtos. **Sem checagem** (bypassa a RLS admin-only da 120) | `autosystemService.js` |

### C.12 Webposto — cache de vendas (RPCs de leitura) e sync

| Função | SD/sp | Mig. | EXECUTE | Gate interno | Chamador |
|---|---|---|---|---|---|
| `cci_webposto_vendas_comercial(chave, int[], de, ate)` → jsonb | SD sp | 147 | anon, authenticated | admin ou chave=jwt + `cci_tem_permissao` (comercial_vendas/dashboard) + `empresas_liberadas` | `src/utils/vendasArvoreWebposto.js` |
| `cci_webposto_dia_produto_categoria(chave, int[], de, ate, bigint[], text[], text)` | SD sp | 147 | anon, authenticated | idem | `vendasArvoreWebposto.js` |
| `cci_webposto_dia_totais_categoria(...)` | SD sp | 147 | anon, authenticated | idem | `vendasArvoreWebposto.js` |
| `cci_webposto_evolucao_mensal_produto(chave, int[], de, ate, bigint[])` | SD sp | 147 | anon, authenticated | idem | `src/pages/cliente/webposto/ClienteComercialVendas.jsx` |
| `cci_webposto_lucro_bruto_categoria_mensal(...)` | SD sp | 137 | anon, authenticated | admin ou chave=jwt (sem permissão/empresas) | **sem chamador** |
| `cci_webposto_vendas_resumo_periodo(chave, int[], de, ate)` | SD sp | 137 | anon, authenticated | admin ou chave=jwt | **sem chamador** |
| `cci_webposto_empresas_liberadas(chave, int[])` | SD sp | 147 | anon, authenticated | helper | — |
| `cci_webposto_evolucao_mensal`, `_resumo_3periodos`, `_dia_produto` | invoker | 073 | PUBLIC, anon, authenticated | RLS de `cci_webposto_venda*` (só chave) | `evolucao_mensal`: `vendasArvoreWebposto.js`; outras duas **sem chamador** |
| `cci_webposto_combustiveis_overview`, `_kpis_periodo`, `_pares_carrinho` | invoker | 074/077/078 | PUBLIC, anon, authenticated | nenhum no corpo — leem a view `v_cci_webposto_vendas_validas`, que desde a 248 filtra pela rede do JWT (admin/service_role veem tudo) | `vendasArvoreWebposto.js` |
| `cci_webposto_cobertura_por_mes(chave)` / `_empresa(chave, int)` | invoker | 079 | PUBLIC, anon, authenticated | RLS da tabela | `src/services/webpostoSyncService.js` |
| `cci_webposto_dispara_worker(url, service_key, chave, empresa, de, ate, tipo, job_id)` → bigint | SD (sem sp) | 080 | service_role (248) | `net.http_post(p_supabase_url || '/functions/v1/webposto-sync-vendas', Bearer p_service_key)` — URL e bearer vindos do chamador (por isso só service_role) | `functions/webposto-sync-vendas-batch` |

### C.13 Autenticação / usuários / permissões

| Função | SD/sp | Mig. | EXECUTE | Propósito / checagem | Chamador |
|---|---|---|---|---|---|
| `cci_verificar_senha(email, senha)` → (id, valido) | SD sp | 131 | service_role (248) | compara bcrypt (hash-only) | `functions/auth-login` |
| `cci_definir_senha(usuario_id, senha)` → void | SD sp | 131 | service_role (248) | grava bcrypt de qualquer usuário, sem checagem interna (por isso só service_role) | `functions/auth-reset`, `functions/auth-primeiro-acesso` |
| `cci_admin_definir_senha(usuario_id, senha)` | SD sp | 234, 254 | authenticated (anon revogado na 254) | só quem gere o alvo (`cci_pode_gerir_usuario`) ou o criador antes da 1ª senha. **254:** revoga os `cci_refresh_tokens` abertos do alvo | `src/services/usuariosSistemaService.js` |
| `cci_alterar_minha_senha(atual, nova)` | SD sp | 202 | authenticated | confere a atual (bcrypt) do usuário do JWT | `usuariosSistemaService.js` |
| `cci_gerir_criar_usuario(jsonb)` → uuid | SD sp | 234 | authenticated (+anon\*) | hierarquia + `cci_validar_concessao`; cliente não troca rede | `usuariosSistemaService.js` |
| `cci_gerir_atualizar_usuario(id, jsonb)` → uuid | SD sp | 234 | authenticated (+anon\*) | idem; sem `permissoes` no payload = mantém | `usuariosSistemaService.js` |
| `cci_gerir_excluir_usuario(id)` | SD sp | 149 | authenticated (+anon\*) | `cci_pode_gerir_usuario`, sem self-delete | `usuariosSistemaService.js` |
| `cci_pode_gerir_usuario(alvo)` | SD sp | 234, 254 | authenticated, service_role (anon revogado na 254) | helper. **254:** gerente cliente não gere outro gerente (`gerenciar_usuarios`) nem alvo com empresas fora das suas (`empresas_permitidas ⊆ cci_jwt_empresas()`) | — |
| `cci_validar_concessao(...)` | invoker sp | 234 | anon\*, authenticated\* | helper (levanta exceção) | — |
| `cci_definir_acesso_redes(id, jsonb)` | SD sp | 238 | authenticated (+anon\*) | N2 gere N1; N3 gere N1/N2 | `usuariosSistemaService.js` |
| `cci_definir_expediente(usuario, jsonb)` | SD sp | 230 | authenticated (+anon\*) | CCI ou gestor da rede; valida JSON de horários | `usuariosSistemaService.js` |
| `cascata_revogar_permissoes(admin_id, text[])` → int | invoker | 095 | **service_role\* apenas** (234 fechou) | propaga remoção de permissões a admins criados (recursivo) | `usuariosSistemaService.js` (**export morto** — `cascataRevogarPermissoes` não é importado; se fosse chamado, falharia) |
| `cci_admin_acesso()`, `cci_admin_ve_rede()`, `cci_acesso_ve_empresa()` | — | 238 | authenticated, service_role (+anon\*) | helpers de escopo de admin N1 | — |
| `cci_permissao_rotulo(tipo, chave)` | invoker | 229 | PUBLIC… | catálogo de nomes de permissões (p/ notificação) | — |

### C.14 Clientes / redes / BPO

| Função | SD/sp | Mig. | EXECUTE | Propósito / checagem | Chamador |
|---|---|---|---|---|---|
| `cci_excluir_rede(chave, as)` → jsonb | SD sp | 200 | authenticated | só admin; apaga empresas/usuários/pendências/config e marca `chaves_api.excluida_em` (cache purgado pelo cron) | `src/services/clientesService.js` |
| `cci_purgar_redes_excluidas(lote)` → int | SD sp | 200 | service_role\* (cron roda como postgres) | apaga `cci_webposto_venda(_item)` em lotes (≤40 s), depois a `chaves_api` | cron |
| `cliente_apelido_salvar(cliente, text)` / `cliente_ordem_salvar(cliente, int)` | SD sp | 150/171 | anon, authenticated | `cci_pode_ver_cliente` | `clientesService.js` |
| `chave_api_produto_mix_listar(chave)` / `_salvar(chave, jsonb)` | SD | 045 | PUBLIC, anon\*, authenticated\* | **sem checagem** (bypassa RLS 120) | `src/services/mapeamentoService.js` |
| `ofx_correlacao_criar(...)` / `ofx_correlacao_excluir(id)` | SD sp | 046, 249 | authenticated, service_role (anon revogado) | `cci_is_admin()` (249) | `ofxCorrelacaoService.js` (removido em 05/12/2026 — sem chamador no front) |
| `ofx_correlacoes_listar(cliente, conta)` | SD sp | 046, **253** | authenticated, service_role (anon revogado na 253) | `cci_is_admin()` (253). ⚠ Até a 253 ficou **sem checagem** e executável por anon — a 249 fechou só criar/excluir | sem chamador no front (o service foi removido em 05/12/2026) |
| `cci_inter_set_segredos(secret, cert, key)` / `cci_inter_get_segredos()` | SD sp | 186 | service_role | grava/lê `inter_client_secret`, `inter_cert`, `inter_key` no Vault | `functions/inter-api` |
| `calcular_proxima_emissao_nf(base, periodicidade, dia)` → date | invoker | 101 | PUBLIC… | próxima emissão NFS-e com clamp de fim de mês | — (trigger) |
| `verificar_status_cron_nf()` → jsonb | SD (sem sp) | 102 | authenticated, service_role (anon revogado na 248) | lê `cron.job`, `cron.job_run_details`, existência do segredo `service_role_key` | `src/services/agendamentosNfService.js` |
| `uso_portal_serie_diaria / _top_paginas / _resumo(de, ate, usuario?, chave?, as?)` | invoker | 058 | PUBLIC… | analytics de `cci_uso_portal` (RLS aplica) | `src/services/usoPortalService.js` |

### C.15 Propostas (página pública)

| Função | SD/sp | Mig. | EXECUTE | Propósito | Chamador |
|---|---|---|---|---|---|
| `cci_proposta_publica(token)` → jsonb | SD sp | 191 | anon, authenticated | dados da proposta por token (uuid) + custo_funcionario | `src/services/propostaPublicaService.js` |
| `cci_proposta_aceitar(token, jsonb)` → jsonb | SD sp | 183 | anon, authenticated | registra aceite (IP/UA de `request.headers`), status `aceita` | `propostaPublicaService.js` |
| `cci_proposta_aceite_excluir(proposta)` → jsonb | SD sp | 184 | authenticated (+anon\*) | só admin; reverte para `enviada` | `src/services/propostasService.js` |

### C.16 Tarefas / rotinas / expediente / sangrias

| Função | SD/sp | Mig. | EXECUTE | Propósito | Chamador |
|---|---|---|---|---|---|
| `cci_tarefas_gerar(data, rotina?)` → int | SD sp | 196 | service_role | gera tarefas do dia a partir de `cci_rotina` | cron 03:05 |
| `cci_tarefa_validar(t, aprovar, motivo)` | SD sp | 192 | authenticated | só admin; aprova/devolve | `src/services/tarefasService.js` |
| `cci_tarefa_solicitar(t, tipo, motivo, prazo)` → uuid | SD sp | 193 | authenticated | só o responsável pede prorrogação etc. | `tarefasService.js` |
| `cci_tarefa_decidir_pedido(p, aprovar, resp, prazo)` | SD sp | 193 | authenticated | só admin | `tarefasService.js` |
| `cci_tarefa_log(t, tipo, desc)` | SD sp | 192 | service_role\* | grava `cci_tarefa_evento` | — |
| `cci_tarefa_agendar_avisos(t, criada)` | SD sp | 230 | service_role\* | (re)agenda `cci_tarefa_aviso` respeitando expediente | — |
| `cci_tarefas_avisos_enviar()` → int | SD sp | 230 | service_role | envia avisos vencidos → `notificacoes` | cron */5 |
| `cci_rotina_no_dia(r, data)`, `cci_rotina_referencia(ref, d)`, `cci_dias_ano_validos(text[])` | invoker | 196 | PUBLIC… | recorrência/referência (puras) | — |
| `cci_expediente_tem/_periodos/_dentro/_proximo/_ultimo_antes` | invoker | 230 | PUBLIC… | cálculo de horário de expediente (America/Sao_Paulo) | — |
| `cci_usuario_atual_nome()` | SD sp | 192 | PUBLIC… | nome do usuário do JWT | — |
| `cci_sangria_responsaveis(cliente)` | SD sp | 198 | authenticated | funcionários da rede com Tarefas e acesso à empresa | `src/services/clienteSangriasService.js` |
| `cci_sangria_criar_tarefa_deposito(fech, resp)` → uuid | SD sp | 198 | authenticated | `cci_pode_ver_cliente` + `cci_tem_permissao` | `clienteSangriasService.js` |
| `cci_sangria_reabrir(fech, motivo)` → uuid | SD sp | 233 | authenticated | só admin | `clienteSangriasService.js` |

### C.17 LMC

| Função | SD/sp | Mig. | EXECUTE | Propósito | Chamador |
|---|---|---|---|---|---|
| `lmc_real_salvar_dia(cliente, data, jsonb)` | SD sp | 239 | authenticated | `cci_pode_ver_cliente` + `lmc_editar`; advisory lock; grava e fecha o dia | `src/services/lmcRealService.js` |
| `lmc_real_reabrir_dia(cliente, data, motivo)` | SD sp | 239 | authenticated | só admin | `lmcRealService.js` |
| `lmc_real_json(r)` | invoker | 239 | PUBLIC… | snapshot jsonb p/ histórico | — |

### C.18 Notificações / push

| Função | SD/sp | Mig. | EXECUTE | Propósito | Chamador |
|---|---|---|---|---|---|
| `cci_notificar(uuid[], titulo, msg, tipo, link)` | SD sp | 219 | service_role (248) | insere em `notificacoes` p/ qualquer usuário | — (triggers/funções SD) |
| `cci_usuarios_da_empresa(cliente, perm)` → setof uuid | SD sp | 219 | service_role (248) | destinatários cliente | — |
| `cci_admins_com_permissao(perm)` → setof uuid | SD sp | 219 | service_role (248) | destinatários admin (N3 sempre) | — |
| `cci_prefixo_cliente(cliente)` → text | SD sp | 219 | PUBLIC… | `webposto`/`autosystem` p/ link | — |
| `cci_pendencia_usuarios(cci_pendencias)` → setof uuid | SD sp | 246 | nenhum papel (revogado de public, anon, authenticated) | usuários ativos do cliente que enxergam a pendência (destinatários; sem lista = quem tem `pendencias` ou é master) | — (triggers) |
| `cci_pendencia_link_cliente(cci_pendencias)` → text | SD sp | 246 | nenhum papel | `/cliente/{erp}/pendencias?pendencia=<id>` | — (triggers) |
| `cci_pendencia_avisar(cci_pendencias, uuid[])` | SD sp | 247 | nenhum papel | monta e grava a notificação "Nova pendência da CCI" | — (trigger e job) |
| `cci_pendencias_notificar_agendadas()` → integer | SD sp | 247 | nenhum papel | avisa as abertas, dentro da janela, com `notificada_em` NULL (até 200 por rodada) e marca como avisadas | pg_cron `cci-pendencias-agendadas` |
| `cci_fmt_brl(numeric)` | invoker | 219 | PUBLIC… | formata R$ | — |
| `push_remover_inscricao(endpoint, usuario)` | SD sp | 219 | anon, authenticated | apaga inscrição push (exige endpoint+usuário) | `src/services/pushService.js` |

### C.19 Funções de trigger (37) — ver §4.

---

## C.2 Triggers (75 vivos)

### C.21 `updated_at` / `atualizada_em` (genéricos)
`update_updated_at()` (001) — `BEFORE UPDATE` em: agendamentos_nf, analise_ia_relatorios, as_rede, as_rede_categoria_prefixo, cci_clausulas, cci_config_empresa, cci_contas_pagar, cci_contato, cci_contratos, cci_custo_funcionario_param, cci_fornecedores, cci_inter_conta, cci_motivos_movimentacao, cci_plano_contas, cci_propostas, cci_rotina, cci_servicos_oferecidos, cci_usuarios_sistema, chaves_api, cliente_administradoras, cliente_contas_bancarias, cliente_relatorios_bi, cliente_sangrias_fechamento, clientes, configuracoes_asaas, grupos_dre, grupos_fluxo_caixa, mapeamento_empresa_contas_fluxo, mapeamento_manual_contas(_fluxo), mapeamento_vendas_dre, mascaras_dre, mascaras_fluxo_caixa, nf_manifestacao, nfse_agendamentos, notas_fiscais_asaas, outra_conta_pagar (≈ 37).
Variantes: `trg_pendencias_atualizada` (cci_pendencias), `cci_orcamento_set_atualizada_em` (cci_orcamento_solicitacoes), `cci_pedidos_set_atualizada_em` (cci_pedidos_compra, _item).

### C.22 Carimbo de autoria (servidor não confia no front)
| Tabela | Trigger → função | Regra |
|---|---|---|
| bpo_contas_pagar_status | `trg_bpo_cp_status_carimbo` BEFORE I/U → `bpo_contas_pagar_status_carimbo` (245) | INSERT: `incluida_em/por_id` do JWT. UPDATE por **não-admin**: congela cliente_id, título, vencimento, valor, fornecedor, documento, observação, data_pagamento, **conta_pagamento**, inclusão. `status='autorizada'` carimba `autorizada_em/por_id` (do JWT) na transição; outro status zera |
| bpo_contas_pagar_config | `trg_bpo_cp_config_carimbo` → `bpo_contas_pagar_config_carimbo` (216) | carimbo JWT |
| bpo_contas_pagar_avulsos | `trg_bpo_cp_avulsos_carimbo` → (244) | INSERT: `criado_por_id` do JWT; UPDATE preserva criação |
| cci_pendencias | `trg_pendencias_carimbo` BEFORE I/U → `cci_pendencias_carimbo` (246) | `criada_por` do JWT; destinatários normalizados e validados (cliente da mesma rede) |
| cci_pendencia_resposta | `trg_pendencia_resposta_carimbo` BEFORE INSERT → `cci_pendencia_resposta_carimbo` (246) | autor (tipo, id, nome) do JWT; `criada_em = now()` |
| lmc_real | `trg_lmc_real_carimbo` → `lmc_real_carimbo` (212) | `atualizado_por_id` = JWT |
| cliente_conferencia_recebimentos | `trg_conf_receb_autor` BEFORE INSERT → `cci_conf_receb_autor` (206) | autor = JWT |
| cliente_conferencia_recebimentos_rascunho | `trg_conf_receb_rascunho_autor` → (208) | autor = JWT |
| cci_acesso | `trg_cci_acesso_tenant` → `cci_acesso_tenant` (197) | rede derivada de `clientes`; `atualizado_por_nome` |
| cci_tarefa / cci_rotina | `trg_cci_tarefa_tenant` / `trg_cci_rotina_tenant` (BEFORE I/U OF cliente_id) → `cci_tarefa_tenant` | rede derivada do cliente |

### C.23 Travas / regras de negócio
| Tabela | Trigger → função | Regra |
|---|---|---|
| lmc_real | `trg_lmc_real_trava` BEFORE I/U/D → `lmc_real_trava` (239) | dia fechado em `lmc_real_dia` ⇒ exceção (exceto cascata, `pg_trigger_depth()>1`) |
| lmc_real | `trg_lmc_real_log` AFTER I/U/D → `lmc_real_log` | histórico em `lmc_real_historico` |
| cci_propostas | `trg_propostas_bloqueia_delete_aceita` BEFORE DELETE (185) | não exclui proposta `aceita` |
| cci_tarefa | `trg_cci_tarefa_regras` BEFORE UPDATE → `cci_tarefa_regras` | não-admin só muda status para frente (a_fazer→em_andamento/aguardando_validacao; em_andamento→aguardando_validacao); envio exige checklist/evidências; carimba iniciada_em |
| cci_tarefa | `trg_cci_tarefa_guard_referencia` BEFORE UPDATE (196) | funcionário não altera referência |
| cci_tarefa | `trg_cci_tarefa_eventos` AFTER I/U | histórico automático + copia checklist da rotina |
| cci_tarefa | `trg_cci_tarefa_avisos` AFTER I/U OF responsavel_id, vence_em, status (230) | reagenda avisos |
| cci_tarefa_checklist | `trg_cci_tarefa_checklist_regras` BEFORE UPDATE | funcionário só marca/desmarca; marcar inicia a tarefa |
| cci_tarefa_evidencia | `trg_cci_tarefa_evidencia_regras` BEFORE INSERT | autoria do servidor + histórico |
| cci_rotina | `trg_cci_rotina_gerar_hoje` AFTER I/U; `trg_cci_rotina_sync_abertas` AFTER U; `trg_cci_rotina_cancelar_abertas` BEFORE D | gera tarefa de hoje / sincroniza abertas / cancela abertas |
| cci_usuarios_sistema | `trg_cci_expediente_reagendar` AFTER U OF expediente | reagenda avisos do usuário |
| agendamentos_nf | `trg_agendamento_nf_proxima` BEFORE I/U → `trg_agendamento_nf_calcular_proxima` | mantém `proxima_emissao` |
| cliente_conferencia_recebimentos | `trg_conf_receb_limpa_rascunho` AFTER INSERT | apaga rascunho do dia |

### C.24 Notificação / push
| Tabela | Trigger | Ação |
|---|---|---|
| bpo_contas_pagar_status | `trg_bpo_cp_notificar_inclusao` AFTER INSERT **FOR EACH STATEMENT** (transition table) | 1 notificação por lote ao cliente |
| bpo_contas_pagar_status | `trg_bpo_cp_notificar_autorizacao` AFTER UPDATE statement-level | cliente autorizou → CCI |
| nf_manifestacao | `trg_nf_notificar_status` AFTER UPDATE OF status_portal | |
| outra_conta_pagar | `trg_oc_notificar` AFTER I/U OF status (221) | |
| cci_pendencias | `trg_pendencias_notificar` AFTER INSERT OR UPDATE OF destinatarios, mostrar_apos, mostrar_ate, status (247) | pendência visível e ainda não avisada → cliente (`cci_pendencia_usuarios`); novo destinatário → só ele |
| cci_pendencia_resposta | `trg_pendencia_resposta_apos` AFTER INSERT (246) | cliente respondeu → admin que criou (ou quem tem `pendencias`); CCI respondeu → cliente. Também grava `ultima_resposta_*` |
| cci_usuarios_sistema | `trg_usuario_notificar_acessos` AFTER U OF permissoes, empresas_permitidas, nivel_admin (224) | avisa o usuário das mudanças de acesso |
| notificacoes | `trg_notificacoes_push` AFTER INSERT → `cci_push_disparar` | `net.http_post` → Edge `push-enviar` com Bearer `service_role_key` do Vault (só se houver inscrição) |

Triggers em tabelas dropadas (não contam): `trg_suporte_mensagem_inserida`, `trg_melhorias_updated`, `trg_msg_inic_updated`, `trg_reunioes_updated`, `trg_as_cr_cat_updated`.

---

## C.3 Infra: extensões, pg_cron, pg_net, Vault, Storage, Realtime

### C.31 Extensões
`pgcrypto` (030/031; 108 garante `with schema extensions`), `supabase_vault` (031/186), `pg_cron` + `pg_net` (069/089).

### C.32 Jobs pg_cron (6) — horários em UTC
| Job | Agenda | Comando | Mig. |
|---|---|---|---|
| `webposto_sync_diario` | `0 4 * * *` (01:00 BRT) | `net.http_post` → `/functions/v1/webposto-sync-vendas-batch`, Bearer `vault['service_role_key']` | 069 |
| `agendamentos_nf_emitir_diario` | `0 7 * * *` (04:00 BRT) | `net.http_post` → `/functions/v1/agendamentos-nf-emitir`, idem | 089 |
| `cci-tarefas-gerar-diario` | `5 3 * * *` (00:05 BRT) | `select public.cci_tarefas_gerar()` | 192 |
| `cci-purgar-redes-excluidas` | `* * * * *` (a cada minuto) | `select public.cci_purgar_redes_excluidas()` | 200 |
| `cci-tarefas-avisos` | `*/5 * * * *` | `select public.cci_tarefas_avisos_enviar()` | 230 |
| `cci-pendencias-agendadas` | `*/5 * * * *` | `select public.cci_pendencias_notificar_agendadas()` | 247 |
| `nf_manifestacao_sync` | `17 0,1,9-23 * * *` | `select public.cci_nf_sync_disparar()` (pg_net → `/functions/v1/nf-manifestacao-sync` por rede, Bearer `vault['service_role_key']`) | 261 |

URL do projeto está **hardcoded** nos jobs 069/089 e em `cci_push_disparar` (219) — staging/outro projeto exige editar.

### C.33 pg_net
1. cron `webposto_sync_diario`; 2. cron `agendamentos_nf_emitir_diario`; 3. `cci_webposto_dispara_worker` (URL + bearer **do chamador**); 4. `cci_push_disparar` (trigger de `notificacoes`).

### C.34 Vault
| Segredo | Criado por | Usado por |
|---|---|---|
| `as_rede_encryption_key` | 031 (gerado aleatório) | `as_rede_crypto_key()` |
| `service_role_key` | **manual** (não há migration que crie) | crons 069/089, `cci_push_disparar`, checado por `verificar_status_cron_nf` |
| `inter_client_secret`, `inter_cert`, `inter_key` | `cci_inter_set_segredos` (186) | `cci_inter_get_segredos` → `inter-api` |

### C.35 Storage (buckets vivos, todos `public=false`)
| Bucket | Mig. | Policies em `storage.objects` (vivas) | Situação |
|---|---|---|---|
| `extratos-bancarios` | 021 | `extratos_bancarios_all` FOR ALL `bucket_id = …` (sem role, sem tenant) | **allow-all** (inclui anon) |
| `nfs-manifestacao` | 061 | `nfs_manif_sel/ins/upd/del`: `bucket_id` + `cci_storage_empresa_visivel(name, 1)` (249) | tenant ✅ (pasta = `cliente_id`) |
| `outras-contas` | 065 | read/insert/update/delete só por `bucket_id` | **allow-all** |
| `tarefas-evidencias` (15 MB, MIME restrito) | 192 | sel/ins/del: `bucket_id` + `cci_tarefa_visivel_path(name)` | tenant ✅ (sem UPDATE) |
| `sangrias-retiradas` (15 MB) | 198 | sel/ins `to authenticated`: `bucket_id` + `cci_sangria_path_visivel(name)` | tenant ✅ (sem update/delete) |
Removidos (229): `melhorias`, `suporte-anexos` — o `delete from storage.buckets` está num `exception when others` que só emite notice; ⚠️ *verificar* se sumiram de fato.

### C.36 Publicação `supabase_realtime` (18 tabelas vivas)
cci_webposto_sync_job, cci_webposto_sync_config (068), cci_webposto_sync_config_rede (070), cci_tarefa, cci_tarefa_checklist, cci_tarefa_evidencia, cci_tarefa_pedido, outra_conta_pagar (211), bpo_contas_pagar_status (214), nf_manifestacao, nf_manifestacao_produto, nf_manifestacao_arquivo (218), outra_conta_arquivo (220), notificacoes (224), cci_rotina (228), bpo_contas_pagar_avulsos (244), cci_pendencias, cci_pendencia_resposta (246). (cci_suporte_conversa/mensagem saíram com o drop da 229.) Realtime `postgres_changes` respeita a RLS do token.

---

## C.4 RLS — padrões por tabela (estado final)

Abrev.: **A** = `cci_is_admin()`; **RB** = `cci_rede_bate(chave_api_id, as_rede_id)`; **CH** = `chave_api_id = cci_jwt_chave_api_id()`; **AS** = `as_rede_id = cci_jwt_as_rede_id()`; **PVC** = `cci_pode_ver_cliente(cliente_id)`; **TP(x)** = `cci_tem_permissao('x')`; **U** = `usuario_id = cci_jwt_usuario_id()`.

| Padrão | Tabelas |
|---|---|
| **Admin-only** (`A` all) | agendamentos_nf, asaas_customers, bpo_cartao_catalogo, bpo_layout_arquivo_cartao, cci_clausulas, cci_config_empresa, cci_contas_pagar, cci_contratos, cci_fornecedores, cci_lancamentos_contabeis, cci_motivos_movimentacao, cci_proposta_itens, cci_propostas, cci_rotina, cci_servicos_oferecidos, configuracoes_asaas, configuracoes_ia, de_para_conta_passagem, de_para_exclusao, de_para_mapa, de_para_regra, historico_regra, nfse_agendamentos, notas_fiscais_asaas, ofx_correlacao_item, plano_contabil(_conta,_rede), rede_contas_intercompany; cci_custo_funcionario_param (sel/upd A, sem insert/delete) |
| **Leitura pública (`true`), escrita A** | cci_plano_contas, grupos_dre, grupos_fluxo_caixa, mapeamento_contas, mapeamento_contas_fluxo, mapeamento_vendas_dre, mascaras_dre, mascaras_fluxo_caixa, cci_contato. (`using(true)` sem `to authenticated` ⇒ **anon também lê**) |
| **Insert público** | cci_orcamento_solicitacoes (insert `true`; resto A) |
| **Tenant Webposto** (sel `A or CH`, mod A) | cci_webposto_venda, cci_webposto_venda_item, cci_webposto_sync_config(_rede), cci_webposto_sync_job, cliente_contas_bancarias, extratos_bancarios, mapeamento_empresa_contas(_fluxo), chave_api_produto_mix, ofx_correlacao; cliente_administradoras (all `A or CH`) |
| **Tenant Autosystem** (sel `A or AS`, mod A) | as_rede_categoria_prefixo, as_rede_conta_aplicacao, as_rede_conta_caixa_banco, as_rede_conta_categoria, mapeamento_vendas_autosystem, as_rede_produto_mix (`rede_id`); as_rede_grupo_produto e as_rede_conta_cartao (all `A or AS/RB`, **cliente escreve**) |
| **Tenant ambos** | analise_ia_relatorios (sel `A or RB`, mod A); cci_uso_portal (ins/sel `A or RB`) |
| **Por empresa** (`PVC`) | nf_manifestacao (all), outra_conta_pagar (all), cci_pendencia_visualizacao (all); bpo_contas_pagar_status/config/avulsos (sel PVC; ins/del A; status upd `A or PVC and TP(bpo_contas_pagar_autorizar)`); lmc_real (sel PVC; I/U/D `PVC and TP(lmc_editar)`); lmc_real_dia, lmc_real_historico (sel PVC; escrita só via RPC); cliente_sangrias_fechamento (`PVC and TP(sangrias[_consultar])`); cliente_sangrias_reabertura (sel); cliente_conferencia_recebimentos(+_rascunho) (PVC + TP); mapeamento_manual_contas(_fluxo) (sel `A or AS or PVC`, mod A); cci_pendencias (sel `A or (RB or PVC) and cci_pendencia_para_mim(destinatarios)`, mod A); cci_pedidos_compra (all `A or CH or PVC`) |
| **Filhas via helper DEFINER** | nf_manifestacao_produto/_arquivo (`cci_pode_ver_manifestacao`), outra_conta_arquivo (`cci_pode_ver_outra_conta`), cci_pendencia_resposta (`cci_pode_ver_pendencia` em sel/ins; upd/del só A), cci_pedidos_compra_item (`cci_pode_ver_pedido_compra`) |
| **Por usuário** | notificacoes (`A or U`), push_inscricoes (`U` — nem admin), cliente_relatorios_bi_usuario (sel `A or U`), cliente_relatorios_bi (sel `A or RB and cci_pode_ver_relatorio_bi(id)`), cci_tarefa (sel/upd `A or responsavel=jwt`; ins A), cci_tarefa_checklist/_evento/_evidencia/_pedido (`cci_tarefa_visivel`), cci_tarefa_setor (sel `cci_jwt_tipo() is not null`) |
| **Escopo de admin N1 (238)** | clientes (sel `A and cci_acesso_ve_empresa(cci_admin_acesso(),…) or RB`; ins A), chaves_api / as_rede / empresas_api (sel `A and cci_admin_ve_rede(...) or id/chave = jwt`) |
| **Usuários** | cci_usuarios_sistema: sel `A or id=jwt or mesma rede`; **sem policy de escrita + `revoke insert,update,delete from authenticated` (149)** ⇒ escrita só por RPC DEFINER |
| **Acessos** | cci_acesso (sel/ins/upd `cci_acesso_visivel`; del A) |
| **Perfis** | cci_perfis_permissao (`to authenticated`; sel `A or (tipo='cliente' and ativo)`; escrita A com N≥2) |
| **Banco Inter** | cci_inter_conta (sel `pode_banco_inter or pode_receber_inter`), cci_inter_extrato (sel `pode_banco_inter`), cci_inter_cobranca (sel `pode_receber_inter`); escrita só service_role |
| **RLS sem policy (deny-all p/ anon/auth)** | password_reset_tokens, cci_refresh_tokens (+revoke all), cci_tarefa_aviso (+revoke), cci_proposta_aceites (só `aceites_admin_read` via DO-block 183; revoke anon) |

### C.41 Ainda permissivo / exceções
- ~~`mascara_dre_rede` e `mascara_fluxo_rede`~~ — **corrigidas na 249** (sel `cci_jwt_tipo() is not null`; escrita `cci_is_admin()`; anon revogado).
- ~~View `v_cci_webposto_vendas_validas`~~ — **corrigida na 248** (filtro por rede no `WHERE`, anon revogado).
- Leitura `using(true)` em config DRE/fluxo, `cci_contato` (provável intenção; atinge anon).
- ~~Storage: 3 buckets allow-all~~ — **corrigido na 249** (§C.35).
- Tabelas com `using(true)` em tabelas já dropadas não contam (cci_reunioes*, cliente_mascara_*, as_rede_conta_receber_categoria).

### C.42 Grants a anon em dados (estado final)
Revogados: cliente_administradoras (113), cci_contratos/propostas/proposta_itens/agendamentos_nf/servicos (115), cci_pendencias (117), cci_pendencia_visualizacao (119), cci_pendencia_resposta (121), configuracoes_ia/asaas, chaves_api, as_rede, cci_usuarios_sistema (124–129), plano_contabil* (154), de_para_mapa (156), cci_proposta_aceites (183), v_cci_webposto_vendas_validas (248). **Restam**: os grants default do Supabase em todas as demais tabelas (protegidas só pela RLS — ok desde que as policies não sejam `true`).

---
