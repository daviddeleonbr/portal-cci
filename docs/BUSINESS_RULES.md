# Regras de negócio — Portal CCI

> Estado analisado: commit `598f41c` (versão **1.32.0**), 02/12/2026. Levantamento feito lendo o código (services, utils, páginas, RPCs e Edge Functions); **não** foi testado contra dados reais.
>
> **Convenções**
> - Cada regra cita **arquivo + função/objeto/migration** (caminhos relativos à raiz do repositório).
> - **[impl]** / "implementado" = há código executando a regra. **[planejado]** / **[inativo]** só quando há evidência (TODO, UI desabilitada, página "em construção", comentário de migration, doc).
> - **(inferência)** = conclusão tirada da leitura do código, não declarada em comentário/doc.
> - **Permissões:** chaves de `PERMISSOES_ADMIN` / `PERMISSOES_CLIENTE` em `src/services/usuariosSistemaService.js`; guardas de rota em `src/App.jsx` / `src/components/auth/RequireAuth.jsx` são **só UI**. A barreira real é a RLS (`cci_is_admin()`, `cci_rede_bate()`, `cci_pode_ver_cliente()`, `cci_tem_permissao()` — esta devolve `true` para qualquer admin). Ver [DATABASE.md](DATABASE.md#a4-padrões-de-rls).
>
> **Domínio em uma frase:** a CCI presta BPO contábil/financeiro e consultoria para **redes de postos de combustível**. Cada rede usa um ERP — **Webposto** (API Quality) ou **Autosystem** (Postgres próprio) — e o portal lê esses dados para montar DRE, Fluxo de Caixa, conferências de caixa, contas a pagar/receber, LMC etc., além das ferramentas internas da CCI (propostas, contratos, tarefas, financeiro).
>
> **Índice:** 1. DRE · 2. Fluxo de Caixa · 3. Vendas/Dashboards · 4. BPO · 5. Notas Fiscais · 6. LMC e Estoque · 7. Contratos e Propostas · 8. Boletos/Asaas e Financeiro Admin · 9. Tarefas, Pendências, Orçamento, Acessos, Exportação, Push, IA, Novidades · 10. Usuários e Permissões · 11. Regras não verificadas / contraditórias (consolidado)

---

## 1. DRE

### 1.1 Objetivo

Montar o Demonstrativo de Resultado gerencial de um posto (empresa) ou de uma rede inteira, a partir de uma **máscara** configurável (árvore de linhas em `grupos_dre`). Os valores vêm de duas origens de ERP:
- **Webposto (Quality API)**: a apuração oficial `/INTEGRACAO/DRE`, que já vem classificada na conta gerencial, mais as vendas (`VENDA_ITEM`/`VENDA`), mapeadas por tipo.
- **Autosystem (Postgres remoto)**: os lançamentos do `movto` nas contas mapeadas, mais as vendas agregadas por categoria de grupo de produto.

A mesma tela (`src/pages/RelatorioDRE.jsx`, componente `RelatorioDRE`) atende o admin (por empresa e por rede) e o cliente (`modoCliente`).

### 1.2 Modelo de dados

| Tabela | Papel | Origem |
|---|---|---|
| `mascaras_dre` | Cabeçalho da máscara (`nome`, `descricao`, `ativo`, `padrao`) | `001_mascaras_dre.sql`, `100_mascaras_padrao.sql` |
| `grupos_dre` | Linhas da máscara: `parent_id`, `nome`, `tipo`, `sinal` (1/-1), `ordem`, `formula` | `001`, `002`, `007` |
| `mapeamento_contas` | Mapeamento genérico conta → grupo, chave única `(grupo_dre_id, conta_codigo)` | `001` |
| `mapeamento_empresa_contas` | Webposto: `(chave_api_id, grupo_dre_id, plano_conta_codigo)` único; `plano_conta_codigo` é **integer** | `003` |
| `mapeamento_manual_contas` | Autosystem (por `as_rede_id`) e legado manual (por `cliente_id`); `conta_natureza` C/D | `006`, `048` |
| `mapeamento_vendas_dre` | Webposto: tipo de venda → grupo, chave única `(mascara_id, tipo)` | `008`, `009` |
| `mapeamento_vendas_autosystem` | Autosystem: `(as_rede_id, mascara_id, categoria, tipo venda/custo)` → `grupo_dre_id` **ou** `grupo_fluxo_id` (check XOR) | `049`, `175` |
| `mascara_dre_rede` | Lista de redes permitidas por máscara (Webposto `chave_api_id` ou Autosystem `as_rede_id`, exatamente uma) | `151` → removida em `152` → recriada em `153` |
| `clientes.exibir_dre` / `as_rede.exibir_dre` | Liberação da DRE para o portal do cliente (padrão `false`) | `025`, `052` |

**Tipos de linha (`grupos_dre.tipo`)**: o CHECK aceita `grupo, receita, deducao, custo, despesa, subtotal, resultado` (`007_remove_conta_tipo.sql`; o tipo `conta` foi convertido para `grupo` e removido). **A UI só cria `grupo`, `subtotal` e `resultado`** (`Parametrizacoes.jsx`, `TIPO_LINHA` e `AddLineDropdown`). Filhos só podem ser do tipo `grupo` (`AddChildDropdown` oferece apenas `onAdd('grupo')`). Os tipos `receita/deducao/custo/despesa` continuam válidos no banco por compatibilidade, mas não são criados pela tela.

### 1.3 Máscaras DRE: fluxo operacional (admin)

Tela: `/admin/parametros/mascaras` → `src/pages/Parametrizacoes.jsx` (componentes `Parametrizacoes` e `DreTreeBuilder`). Serviço: `src/services/mascaraDreService.js`.

1. **Criar/editar máscara** (`salvarMascara` → `criarMascara` / `atualizarMascara`): só `nome` (obrigatório: botão desabilitado com `!form.nome.trim()`, input `required`) e `descricao`.
2. **Excluir máscara** (`excluirMascara`), com modal de confirmação. O `on delete cascade` apaga grupos e mapeamentos (`mapeamento_contas`, `mapeamento_empresa_contas`, `mapeamento_manual_contas`, `mapeamento_vendas_dre`).
3. **Definir padrão** (`definirMascaraPadrao`): primeiro desmarca a padrão atual e depois marca a nova. Existe no máximo uma padrão por tabela, garantido pelo índice único parcial `uq_mascaras_dre_padrao` (`100_mascaras_padrao.sql`). A padrão vem pré-selecionada nos relatórios (`RelatorioDRE`: `masks.find(m => m.padrao) || masks[0]`).
4. **Duplicar** (`duplicarMascara`): cria "`<nome> (cópia)`", copia todos os grupos remapeando `parent_id` (insere o pai antes do filho, com proteção contra ciclo de até 100.000 iterações). **Os mapeamentos não são copiados.**
5. **Linhas** (`adicionarLinha`): nova linha com `nome` vazio, `sinal = 1` e `ordem = afterOrdem + 1` (ou `grupos.length + 1`). Uma linha que fica sem nome ao confirmar a edição é **excluída** (`confirmEdit`).
6. **Reordenar** (`handleDragEnd` → `reordenarGrupos`): só entre irmãos (mesmo `parent_id`), renumerando `ordem` = 1..n.
7. **Sinal (+/−)**: há um botão que alterna `sinal`, mas ele **só aparece para linhas que não são grupo nem subtotal/resultado**. Como a UI só cria esses três tipos, na prática o botão não aparece (inferência). Mais importante: **`grupos_dre.sinal` não é lido em nenhum cálculo do relatório** (nenhum uso de `grupo.sinal`/`node.sinal` em `RelatorioDRE.jsx` ou em `dreWebpostoService.js`). O sinal efetivo vem do lançamento (ver 1.6).
8. **`formula`**: a coluna existe e é copiada na duplicação, mas **não é avaliada** em lugar nenhum (só aparece em `src/data/mockData.js`). Subtotais e resultados são calculados por posição (ver 1.7). → **Não implementado** (há evidência: coluna sem uso).
9. **`ativo`**: aparece como etiqueta "Ativa/Inativa" no card, mas não há controle para alterar o valor e `listarMascaras` não filtra por ele. → Sem efeito funcional (inferência).
10. **Restrição por rede**: `listarMascaras({ asRedeId, chaveApiId })` aplica uma allowlist de redes. Máscara **sem** linhas em `mascara_dre_rede` fica disponível para todas as redes; com linhas, só para as redes listadas. O admin configura isso por rede em `src/components/clientes/SeletorMascarasRede.jsx`, usando `clientesService.definirMascarasRedeDre` (substitui a lista inteira). O histórico (151 → 152 por empresa → 153 de volta por rede) mostra que a regra **atual é por rede**.
11. `CategoriasTab` em `Parametrizacoes.jsx` é **código morto**: lê `categoriasFinanceiras` mockado e não é renderizado.

### 1.4 Mapeamento: fluxo operacional (admin)

Tela: `/admin/parametros/mapeamento` → `src/pages/Mapeamento.jsx`. Um seletor DRE/Fluxo (`tipoMapeamento`) escolhe os serviços via `makeAdapter`, e há abas **Webposto** e **Autosystem**.

#### 1.4.1 Webposto (`MapeamentoWorkspace`)
1. O admin escolhe a rede (`chaves_api`). Ao abrir, o sistema busca no Quality `buscarEmpresas` + `buscarPlanoContasGerencial` e grava as empresas em cache (`mapeamentoService.salvarEmpresasApi` → upsert em `empresas_api`).
2. Escolhe a máscara e depois um **grupo ativo** (destino). Clicar numa conta do plano gerencial vincula a conta (`vincularConta` → `criarMapeamentosBatch`, upsert em `(chave_api_id, grupo_dre_id, plano_conta_codigo)`).
3. **Validações (UI)**:
   - sem grupo ativo → aviso "Selecione um grupo na máscara primeiro";
   - **só contas folha podem ser marcadas** (`somenteFolhas` + `contasComFilhos` calculado sobre o plano **completo**, mesmo com o filtro "Não mapeadas"). Um pai já vinculado (legado) ainda pode ser desvinculado (`PlanoContaTreeNode.bloqueadoParaMarcar`);
   - clicar numa conta já vinculada **desvincula** (`excluirMapeamento`). O mapa de vínculos (`contasVinculadasMap`) vale para a máscara inteira, então pela UI uma conta fica em **um** grupo por máscara (inferência). O banco permitiria a mesma conta em vários grupos, e o cálculo soma nos dois (comentário em `montarDrePeriodoWebposto`).
4. A tabela guarda os mapeamentos de **todas** as máscaras da chave. A tela filtra pelos grupos da máscara atual (`mapsDaMascara`).
5. **Mapeamento de vendas** (só DRE, `MapeamentoVendasSection` → `mapeamentoVendasService.salvarMapeamentoVenda`): para cada um dos 10 `TIPOS_VENDA`, escolhe um grupo de destino (só linhas `tipo='grupo'`). **Atenção: `mapeamento_vendas_dre` é por máscara, não por rede** (chave `(mascara_id, tipo)`). Todas as redes Webposto que usam a mesma máscara compartilham o destino das vendas (inferência a partir do schema e de `listarMapeamentoVendas(mascaraId)`).

#### 1.4.2 Autosystem (`MapeamentoManualWorkspace`)
1. O admin escolhe a rede (`as_rede`). O plano vem do ERP via `autosystemService.buscarContasAutosystem(rede.id)`.
2. Vincular (`vincularConta` → `mapeamentoManualService.criarContaPorRede`) grava em `mapeamento_manual_contas` com `as_rede_id`, `mascara_id`, `grupo_dre_id`, `conta_codigo` e `conta_descricao`, sem `conta_natureza`. Aqui **não há** a restrição "só folhas" (o prop `somenteFolhas` não é passado). Também existe cadastro manual por modal (`ModalContaManual`).
3. Na DRE, "já vinculada" vale para a máscara inteira (`contasVinculadasMapNode = contasVinculadasMap` quando não é Fluxo).
4. **Vendas/Custo por categoria** (`MapeamentoVendasAutosystemSection` → `mapeamentoVendasAutosystemService.salvarMapeamento`): para cada categoria (`combustivel`, `automotivos`, `conveniencia`, `servicos`) × tipo (`venda`, `custo`), escolhe um grupo (`grupo`/`entrada`/`saida`). Destino vazio **apaga** a linha. O upsert é por `(as_rede_id, mascara_id, categoria, tipo)`. A categoria de cada grupo de produto vem de `as_rede_grupo_produto` (configurada em `/cliente/autosystem/configuracoes`).
5. Legado: empresas sem `as_rede_id` usam `mapeamento_manual_contas.cliente_id` (`listarContas`). A migração `048` fez o backfill de `as_rede_id`.

### 1.5 Montagem do relatório: passo a passo

`RelatorioDRE` (`src/pages/RelatorioDRE.jsx`):
1. **Contexto**: empresa (`clienteId`) ou rede (`redeContexto` com `chaveApiId` **ou** `asRedeId`, `empresaCodigos` e `empresas`). Em modo rede cria um "cliente virtual" (`id = __rede__<id>`).
2. **Máscaras**: `listarMascaras` filtrada pela rede. Seleção: máscara vinda da URL (tela cheia), depois a padrão, depois a primeira.
3. **Período** (`meses`): atalhos de 1/3/6 meses terminando em `mesFinal` **ou** intervalo de meses. O intervalo é invertido automaticamente se vier ao contrário e fica limitado aos **12 meses mais recentes**. Para cada mês também busca o **mesmo mês do ano anterior** (para a AH).
4. Trocar período ou máscara **invalida** o relatório (é preciso clicar "Montar DRE" de novo). O filtro de **categoria de empresa** não invalida: é aplicado em cache (`empresaFiltroSet`).
5. **Carga Webposto** (`carregarLancamentos`, ramo Quality): carrega os catálogos `PRODUTO`, `GRUPO` e `PLANO_CONTA_GERENCIAL` e, por mês e empresa, `buscarApuracaoWebposto` (`dreWebpostoService`) + `buscarVendaItens` + `buscarVendas`. Falha na apuração → mês vazio (com `console.error`, sem aviso na tela).
6. **Carga Autosystem** (ramo `!usa_webposto && as_rede_id`): até 4 períodos ao mesmo tempo (`executarComLimite`), cada um com até 3 tentativas (`comRetentativa`, espera progressiva). Por período chama:
   - `buscarVendasAutosystem(..., {agregado:true})`;
   - `buscarLancamentosAutosystem` só para as **contas mapeadas** (Edge `autosystem-lancamentos`: `movto` com `conta_debitar` **ou** `conta_creditar` na lista);
   - `buscarContasComMovimentoAutosystem` (modo `resumo`, só no período atual) para listar as "não mapeadas".

   Um período que falha depois das tentativas vira **aviso** (`mesesComFalha`), não zero silencioso. Empresa Autosystem sem `empresa_codigo` → erro "Cliente Autosystem sem empresa_codigo definido."
7. **Tela cheia** (`abrirTelaCheia`): grava um snapshot dos dados já gerados em IndexedDB (`dreSnapshotStore.salvarSnapshotDRE`, base `cci_dre_snapshots`, **TTL 2h** com poda a cada gravação) e abre uma nova aba com `?snap=<token>`. A nova aba lê o snapshot (`lerSnapshotDRE`). Se o snapshot expirou ou sumiu, a aba regenera automaticamente.

### 1.6 Convenções de sinal e regras de classificação

#### Webposto (`dreWebpostoService.js`)
- **Fonte única** para a tela e para a IA (comentário do arquivo): `buscarApuracaoWebposto` faz **duas** apurações do Quality, por competência (`apuracaoCaixa=false`) e por caixa (`apuracaoCaixa=true`).
- **Regra das taxas de cartão** (`mesclarTaxasCartao`): das despesas por **competência** saem as linhas que casam com `/TAXA COMISS[ÃA]O CART[ÃA]O/i` (estimativa por venda) e entram as linhas da apuração por **caixa** que casam com `/TAXA ADMINISTRADORA REMESSA/i` (taxa real da remessa, na data do pagamento). Se a apuração por caixa falhar, mantém a estimativa.
- **Ponte hierarquia → GRID** (`montarMapasPlanoGerencial`, `lancamentosApuracaoWebposto`): a apuração traz a hierarquia ("2.03.18.002") e o mapeamento usa o GRID. A tradução tenta a hierarquia exata e depois a versão sem zeros à esquerda; sem correspondência, mantém a hierarquia (e a conta cai em "não mapeadas").
- **Sinal**:
  ```
  receita (apuracaoReceita):    valor = |valor| × (+1)
  despesa (apuracaoPagamentos): valor = |valor| × (−1)
  ```
- **Vendas** (`mapeamentoVendasService.agregarVendasItens` + `classificarItem`):
  - venda `cancelada = 'S'` → soma `totalVenda` em `vendas_canceladas`;
  - item cuja venda não tem `cancelada = 'N'` (inclui item sem venda correspondente) → **descartado**;
  - categoria do item: `produto.combustivel` verdadeiro **ou** `tipoProduto='C'` → combustível; `grupo.tipoGrupo='Conveniência'` → conveniência; `'Pista'` → automotivos; **"outros" cai em automotivos**;
  - `impostos = icmsValor + valorPis + valorCofins + valorCbs + valorIbs`; `descontos = Σ totalDesconto`; `acrescimos = Σ totalAcrescimo`;
  - receita = `Σ totalVenda`; CMV = `Σ totalCusto` por categoria;
  - valor no grupo = `total_tipo × TIPOS_VENDA[tipo].sinal`, com sinal **+1** para `receita_*` e `acrescimos` e **−1** para `cmv_*`, `impostos`, `descontos` e `vendas_canceladas`.
- O ramo "legado" de `montarLancamentosDoMes` (títulos receber +1 / pagar −1, `MOVIMENTO_CONTA` com Crédito + / Débito −, ignorando `tipoDocumentoOrigem` que começa com `TITULO_`, e taxas de `CARTAO_REMESSA` no GRID cuja descrição contém "taxa" + "cart/card", preferindo a mais curta via `gridTaxaCartao`) **não é mais usado pelo Webposto**: para `usa_webposto` a função retorna direto `lancamentosApuracaoWebposto`. Hoje esse ramo só recebe os títulos já convertidos do Autosystem (inferência).

#### Autosystem (`src/utils/dre/motorDre.js`, compartilhado com a IA)
- Partida dobrada: para cada lançamento do `movto` (`distribuirLancamentosAutosystemDre`), considerando só as contas mapeadas (comparadas após `trim`):
  ```
  se conta_creditar ∈ mapeadas:
      se é passagem (2.1.1*)          → titulosPagar (−)   [provisão]
      senão, se débito não é passagem mapeada → titulosReceber (+)
  se conta_debitar ∈ mapeadas:
      se é passagem (2.1.1*)          → IGNORADO           [baixa/pagamento]
      senão, se crédito não é passagem mapeada → titulosPagar (−)
  ```
  Ou seja: conta **creditada = +** (receita), conta **debitada = −** (despesa). Na conta de passagem `2.1.1.x` vale a **provisão** (regime de competência) e a baixa é ignorada, senão a baixa anularia a provisão. Quando uma das pernas é passagem mapeada, ela prevalece sobre a outra (evita contar duas vezes).
- Vendas (`somarVendasAutosystemPorCategoria`): agrupa por `grupo_produto_codigo` → categoria (Map indexado prioritariamente por `grid` e, como alternativa, por `codigo`). **Item sem categoria é ignorado** (só contado em `ignorados`, com aviso no console). Para cada categoria e empresa soma `venda += valor` e `custo += valor_custo`.
- No grupo (`indexarVendasAutosystemPorGrupoDRE`): `valor = Σ venda × (+1)` para tipo `venda` e `Σ valor_custo × (−1)` para tipo `custo`.
- "Contas não mapeadas" Autosystem: `net = total_credito − total_debito` por conta (Edge `autosystem-lancamentos`, modo `resumo`).

### 1.7 Cálculo: árvore, subtotais, resultado, AV e AH

Fórmulas (iguais em `RelatorioDRE.dreTree` / `dreComCalculos` / `baseAVPorMes` / `totalGeral` e em `dreWebpostoService.montarDrePeriodoWebposto`):

```
valor(conta, mês)  = Σ (valor_lançamento × sinal_lançamento)   // por código, já com trim
valorPróprio(g)    = Σ contas mapeadas em g + Σ contas virtuais de vendas em g
valor(g, mês)      = valorPróprio(g) + Σ valor(filho, mês)      // filhos por parent_id, em ordem

// Só nas RAÍZES (parent_id nulo), na ordem:
acum = 0
para cada raiz r:
    se r.tipo ∈ {subtotal, resultado}: valor(r) = acum           // acumulado das raízes anteriores
    senão:                              acum += valor(r)

Base AV (mês)  = |valor(primeira raiz que não é subtotal/resultado, mês)|  // "Receita Bruta"
AV%            = valor / BaseAV × 100      (0 se BaseAV ≤ 0)
AV% do total   = totalPeriodo / BaseAV.total × 100
Resultado final (totalGeral) = valor do ÚLTIMO nó tipo 'resultado';
                               sem nenhum resultado → Σ das raízes
AH%            = (atual − anterior) / |anterior| × 100              // mesmo mês do ANO ANTERIOR
                 "—" se anterior = 0; nós calculados têm valoresAnt = 0 por mês
```

Observações:
- **Subtotal ou resultado em nível não-raiz não é calculado** (vale só a soma das contas/filhos, normalmente 0). Pela UI isso não acontece, porque filhos só podem ser `grupo` (inferência).
- Contas **não mapeadas** ficam **fora** da DRE e aparecem numa seção separada (`SecaoContasNaoMapeadas`) **só para o admin** (`!modoCliente`).
- `ocultarZeradas` (padrão ligado) esconde contas com |total| ≤ 0,01 e grupos zerados sem filhos com valor. Subtotais/resultados sempre aparecem.
- **Por Empresa** (só modo rede): mesma árvore com empresas nas colunas (`construirTreeEmpresa` + `acumularTreeEmpresa`), somando os meses escolhidos em `mesesEmpresaKeys`. Lançamento **sem `empresaCodigo`** vai para a coluna virtual "**Rede**" (`_rede`) para o total bater com a DRE sintética. Com filtro de categoria, essa coluna não aparece. A ordem das colunas segue `ordem_exibicao` (crescente, decrescente ou natural).
- Filtro por **categoria de empresa** (`categoria_empresa`, catálogo `clientesService.CATEGORIAS_EMPRESA_AUTOSYSTEM`): filtra lançamentos e vendas em cache.

**Detalhar até e impressão (1.41.0, `utils/niveisMascara.js` + `components/relatorios/SeletorNivelMascara.jsx`, compartilhados com o Fluxo de Caixa §2.7a).** No cabeçalho da DRE (e da aba Por Empresa) o seletor **Detalhar até: 1 · 2 · … · Contas** abre a máscara até o nível escolhido: nível *k* mostra as linhas até a profundidade *k−1* (abre os grupos com profundidade < *k−1*); "Contas" abre todos os grupos, com as contas mapeadas embaixo. Subtotal/resultado não abrem. Abrir/fechar à mão vira "personalizado" (nenhum botão marcado). Ao carregar a máscara continua o padrão de antes (grupos de topo abertos = nível 2). **A impressão sai como está na tela** (antes as contas e lançamentos eram sempre escondidos no papel); o cabeçalho impresso diz o detalhe ("até o nível N", "até as contas" ou "personalizado"). Visual impresso: faixa e títulos na cor da CCI (#2f877f), mais respiro entre linhas, grupo de topo em negrito com filete, subgrupo em peso médio, contas menores em cinza, subtotais/resultados em faixa verde-água, a última linha de resultado em destaque (fundo #2f877f, texto branco), negativos em vermelho; a linha selecionada (amarela) não sai no papel.

### 1.8 DRE por rede e no portal do cliente

| Rota | Componente | Regra de empresas |
|---|---|---|
| `/admin/consultoria/dre/empresa/:clienteId` | `RelatorioDRE` | uma empresa |
| `/admin/consultoria/dre/rede/:chaveApiId` | `RelatorioDRERede` | empresas com `chave_api_id` igual, `status='ativo'`, `usa_webposto` e `empresa_codigo` não nulo; `?empresas=` restringe. Nenhuma → erro "Nenhuma empresa Webposto ativa encontrada nesta rede" |
| `/admin/consultoria/dre/rede-as/:asRedeId` | `RelatorioDREAsRede` | empresas com `as_rede_id` igual, `status='ativo'` e `empresa_codigo` não nulo; também abre em tela cheia (`/tela-cheia/dre/rede-as/:asRedeId`) |
| `/cliente/webposto/dre` | `cliente/webposto/ClienteDRE` | exige `cliente.exibir_dre`; com 1 empresa usa `clienteIdOverride`; com mais, multi-seleção sobre `session.clientesRede` (todas marcadas por padrão) |
| `/cliente/autosystem/dre` (+ `/tela-cheia/cliente/dre`) | `cliente/autosystem/ClienteDRE` | exige `asRede.exibir_dre` (liberação **por rede**); empresas de `useEmpresaAtiva().empresasDisponiveis` (filtradas por `empresas_permitidas`, conforme comentário); multi-seleção |

`exibir_dre` falso → mensagem "O DRE ainda não foi liberado pelo administrador da consultoria." O admin liga o interruptor em `src/pages/Clientes.jsx`.

### 1.9 Permissões

- **Admin**:
  - parametrização (máscaras, mapeamento, análise de lançamentos): `RequirePermissaoAdmin permissao="parametros"` (`src/App.jsx`, rotas `/admin/parametros/*`; os links antigos `/admin/parametrizacoes*` redirecionam);
  - relatórios: `/admin/consultoria/:tipo` → `RequirePermissaoAdmin permissao="relatorios_cliente"`, inclusive `/tela-cheia/dre/rede-as/:asRedeId`;
  - chaves no catálogo `PERMISSOES_ADMIN` (`usuariosSistemaService.js`): `parametros` ("Parâmetros") e `relatorios_cliente` ("Relatórios por Cliente").
- **Cliente**: `RequirePermissaoCliente permissao="dre"` (chave `dre` em `PERMISSOES_CLIENTE`), mais o interruptor `exibir_dre` (empresa no Webposto, rede no Autosystem).
- **RLS (banco)**:
  - `mascaras_dre`, `grupos_dre`, `mapeamento_contas`, `mapeamento_vendas_dre`: SELECT livre (`using (true)`), escrita só `cci_is_admin()` (`116_rls_b2_config_leitura.sql`);
  - `mapeamento_empresa_contas`: SELECT para admin ou `chave_api_id = cci_jwt_chave_api_id()`; escrita só admin (`117`);
  - `mapeamento_manual_contas`: SELECT para admin, `as_rede_id = cci_jwt_as_rede_id()` ou `cci_pode_ver_cliente(cliente_id)`; escrita só admin (`119`);
  - `mapeamento_vendas_autosystem`: SELECT para admin ou rede do JWT; escrita só admin (`120`);
  - **`mascara_dre_rede` e `mascara_fluxo_rede` foram recriadas em `153` com `"Allow all ... using (true) with check (true)"`, e nenhuma migração posterior aperta essas políticas** → contradiz a regra 2 do CLAUDE.md (ver pendências).
- Elementos só do admin dentro da DRE: seção "Contas não mapeadas" e chat de IA (`ChatDreIa`, `disponivel={!modoCliente && …}`; `contextoChatIa` retorna `null` em `modoCliente`).

### 1.10 Análise de Lançamentos

**Objetivo**: apontar duplicatas, picos, quedas e ausências mensais nas contas que o admin marca.

1. **Marcação de contas** (`/admin/parametros/analise-lancamentos` → `src/pages/ContasAnalise.jsx`, `src/services/contasAnaliseService.js`): o admin escolhe uma rede **Webposto** (`listarChavesApi`), o plano gerencial vem do Quality e ele marca as contas (`toggleFlag`) e, opcionalmente, "recorrência mensal obrigatória" (`toggleRecorrencia`).
   - **Restrição importante**: as marcações ficam em **`localStorage`** (`contas_analise_flags:<scopeId>`), e não no banco. Valem só no navegador de quem marcou e não são compartilhadas entre admins ou máquinas. Escopo: `chave_api_id` (Webposto) ou `cliente.id` (manual) (`scopeDoCliente`).
2. **Relatório** (`/admin/consultoria/analise-lancamentos/...`):
   - `RelatorioAnaliseLancamentos` (empresa): só Webposto. Caso contrário, erro "Análise disponível apenas para clientes Webposto (que integram com a API Quality)." Períodos de 1 ou 3 meses.
   - `RelatorioAnaliseLancamentosRede` (rede Webposto): empresas `usa_webposto`, com `empresa_codigo` e `status !== 'inativo'`. Busca por empresa × mês.
   - **Autosystem não tem essa análise**: `RELATORIOS_CONSULTORIA['analise-lancamentos']` não tem a chave `autosystem` (`RelatoriosConsultoria.jsx`).
   - **Fonte**: títulos a pagar (−) e a receber (+) do Quality (`buscarTitulosPagar`/`buscarTitulosReceber`), **não** a apuração DRE. Data de referência = `dataMovimento || dataPagamento || vencimento`; valor = `|valorPago || valor|`. A deduplicação é por `codigo|id` (`indexarLancs`).
3. **Regras** (`analiseLancamentosService.analisarLancamentos`), só nas contas marcadas:
   - **Ausência**: conta `recorrente` sem lançamento num mês do período.
   - **Duplicata**: 2 ou mais lançamentos com a mesma `data` + `valor.toFixed(2)` + descrição normalizada. **Parcelas são excluídas**: `quantidadeParcelas > 1`, ou 2 ou mais lançamentos com o mesmo `numeroTitulo|fornecedorCodigo`.
   - **Pico/queda** (exige 2 ou mais meses):
     ```
     atual = Σ|valor| do mês
     média = média dos OUTROS meses com valor > 1,00
     aumento    se atual > média × 2,0   e atual > 1,00
     diminuição se atual < média × 0,5   e média > 1,00
     variação%  = (atual − média) / média × 100
     ```
   - Ordenação: duplicatas por quantidade e depois |valor|; aumentos em ordem decrescente de %; quedas em ordem crescente.

### 1.11 IA na DRE (resumo)

- Aba "Insights" (`src/components/dre/InsightsView.jsx`) e chat (`ChatDreIa`, só admin). A configuração da IA fica no admin (`configuracoes_ia`) e as chamadas passam pelo `ia-proxy` (comentário em `InsightsView`).
- `dreInsightsService` (Webposto) reaproveita `dreWebpostoService` (mesma DRE da tela). `dreInsightsAutosystemService` reaproveita `motorDre`. Ambos acrescentam análise anual (YoY), trimestral e tendência de 6 meses.
- O botão "Insights" do `TabsBar` aparece sem condição de `modoCliente` nem de permissão `analise_ia` (inferência pela leitura de `TabsBar`).

### 1.12 Dependências

- `qualityApiService` (apuração DRE, vendas, catálogos), `autosystemService` + Edges `autosystem-vendas`, `autosystem-lancamentos` e `autosystem-contas`, `as_rede_grupo_produto` (categorias), `clientesService` (empresas, categorias e apelidos), `anonimizarService`/`apelidoPref` (rótulos).
- `deParaService` e `planoContabilService` **não** entram no cálculo da DRE. Pertencem à ferramenta **Exportação Contábil** (de/para gerencial → contábil, plano contábil importado; migrações `154`–`159`, admin-only).
- Testes de unidade existem para o motor (`src/utils/dre/motorDre.test.js`), apesar de o CLAUDE.md dizer que "não há testes".

---

## 2. Fluxo de Caixa

### 2.1 Objetivo

Mostrar entradas e saídas **de caixa** (regime de caixa), classificadas numa máscara de fluxo (operacional, investimento, financiamento etc.), com saldos inicial e final, conciliação com os saldos das contas, visão por empresa, evolução diária, semanal ou mensal, projeção e, na rede, eliminação de transferências entre empresas do grupo.

### 2.2 Modelo de dados

| Tabela | Papel | Migração |
|---|---|---|
| `mascaras_fluxo_caixa` (`padrao`, índice único parcial) | Cabeçalho | `010`, `100` |
| `grupos_fluxo_caixa` | Linhas; `tipo ∈ {grupo, entrada, saida, subtotal, resultado}`, `sinal`, `ordem`, `formula`, `parent_id` | `010` |
| `mapeamento_contas_fluxo` | Mapeamento genérico (sem uso nos relatórios analisados, inferência) | `010` |
| `mapeamento_empresa_contas_fluxo` | Webposto: `(chave_api_id, grupo_fluxo_id, plano_conta_codigo)` único; código **text** | `011` |
| `mapeamento_manual_contas_fluxo` | Autosystem (`as_rede_id`) / legado (`cliente_id`); coluna **`lado`** D/C/NULL; **sem chave única** | `011`, `048`, `170` |
| `as_rede_conta_caixa_banco` | Contas caixa/banco da rede Autosystem (base do fluxo) | `050` (+ `aplicacao_financeira` criada em `172` e **removida** em `173`) |
| `as_rede_conta_aplicacao` | Contrapartidas marcadas como "aplicação financeira" | `173` |
| `as_rede_conta_cartao` | Contas de cartão (adquirente, bandeira, modalidade) para o **diagnóstico de cartões**, não para o fluxo | `177` |
| `cliente_contas_bancarias` | Webposto: classificação das contas Quality por rede (`bancaria`, `aplicacao`, `caixa`, `outras`) | (serviço `clienteContasBancariasService`) |
| `rede_contas_intercompany` | Contas de transferência entre filiais por rede | `231` |
| `mascara_fluxo_rede` | Allowlist de máscaras por rede | `153` |
| `clientes.exibir_fluxo_caixa` / `as_rede.exibir_fluxo_caixa` | Liberação para o portal do cliente | `025`, `052` |

### 2.3 Máscara de Fluxo de Caixa (admin)

Tela: `/admin/parametros/fluxo-caixa` → `src/pages/ParametrizacoesFluxo.jsx`. Serviço: `src/services/mascaraFluxoCaixaService.js`.

- CRUD, padrão (`definirMascaraPadrao`, mesma lógica da DRE), duplicação sem mapeamentos (`duplicarMascara`) e allowlist por rede (`listarMascaras({asRedeId, chaveApiId})`): tudo igual à DRE.
- **Modelos prontos** (`criarMascaraDoModeloPadrao(metodo)`, com `MODELOS_PADRAO`):
  - `indireto` (CPC-03): Lucro líquido, ajustes que não mexem no caixa, capital de giro → subtotal "Caixa gerado pelas operações"; investimento → subtotal; financiamento → subtotal; resultado "VARIAÇÃO DE CAIXA NO PERÍODO".
  - `direto`: Recebimentos e Pagamentos operacionais, investimento (incluindo "Rendimentos de aplicações financeiras") e financiamento, com a mesma estrutura de subtotais e resultado.
  - Método desconhecido → erro "Modelo padrão desconhecido".
- **Linhas**: tipos `grupo, entrada, saida, subtotal, resultado`. Linha nova recebe `sinal = -1` se for `saida` e `+1` nos demais casos (`adicionarLinha`). Podem ter filhos as linhas `grupo`, `entrada` e `saida` (`podeTerFilhos`). Os filhos podem ser `grupo`, `entrada`, `saida` **ou `subtotal`**.
- **`sinal` e `formula` não entram no cálculo** (ver 2.6): o sinal efetivo vem do débito/crédito do movimento (inferência confirmada por ausência de leitura de `grupo.sinal` em `motor.js` e `RelatorioFluxoCaixa.jsx`).

### 2.4 Mapeamento do Fluxo (admin)

Mesma tela `/admin/parametros/mapeamento` com o seletor em "Fluxo" (`makeAdapter('fluxo')`).

**Webposto**: igual à DRE (só folhas), mas grava em `mapeamento_empresa_contas_fluxo` (`criarMapeamentosEmpresaBatch`). **Não há** mapeamento de vendas no fluxo (`!isFluxo`).

**Autosystem** (`MapeamentoManualWorkspace` com `isFluxo`):
1. **Contas Caixa/Banco** (`ContasCaixaBancoSection` → `autosystemService.salvarContasCaixaBanco`): substitui a lista inteira (apaga as contas da rede e insere a nova). São a **base** do fluxo: só entram lançamentos em que uma delas aparece (`050`).
2. **Contas de Aplicação** (`ContasAplicacaoSection` → `salvarContasAplicacao`): também substitui a lista inteira. São as **contrapartidas** que podem ser excluídas na aba Evolução. A `173` corrigiu o conceito: aplicação **não** é conta caixa/banco.
3. **Direção D/C por vínculo** (`170_mapeamento_fluxo_lado_dc.sql`, `ladoPorGrupo` em `Mapeamento.jsx`, `criarContaManualPorRede({lado})`):
   - `lado='D'`: vale quando a conta é **debitada** (saída no fluxo);
   - `lado='C'`: vale quando a conta é **creditada** (entrada no fluxo);
   - `lado=NULL`: as duas direções (valor líquido). É o **padrão** (direção opcional, "opt-in").

   A mesma `conta_codigo` pode ter duas linhas (uma por direção, em grupos diferentes). Na árvore do plano, "já vinculada" passa a valer **por grupo ativo** (`contasVinculadasMapNode`), então clicar numa conta já mapeada em outro grupo cria um **novo** vínculo. Valores de `lado` fora de D/C são gravados como `null` (`criarContaManualPorRede`).
4. **Limpar tudo** (`limparMapeamentoPorRede`): com `window.confirm`, apaga todos os vínculos da rede naquela máscara.
5. **Webposto: classificação das contas** (`clienteContasBancariasService`): `TIPOS_PARA_FLUXO_CAIXA = ['bancaria','caixa']`; `aplicacao` e `outras` ficam fora. `sincronizarComQuality` cria as contas novas como `bancaria` e nunca apaga as existentes.

### 2.5 Montagem do relatório: passo a passo

`RelatorioFluxoCaixa` (`src/pages/RelatorioFluxoCaixa.jsx`):
1. **Período** (`meses`): atalhos de 1/3/6 meses **ou** período por data (precisão de dia, recortando o 1º e o último mês). **Máximo de 6 meses** (`if (aFim - aIni > 5) aIni = aFim - 5`). Início depois do fim → início = fim.
2. **Máscara**: allowlist por rede, depois a padrão, depois a primeira. Os mapeamentos são filtrados pelos grupos **desta** máscara (`grupoIds`), porque a tabela Webposto traz todas as máscaras. Os campos são normalizados para `{plano_conta_codigo (trim), lado, isManual}`.
3. Mudar período ou máscara **invalida** o relatório e limpa os dados.
4. **Cache** (`fluxoCaixaCacheService`): IndexedDB `cci-fluxo-caixa-cache`, **TTL 24h**, no máximo **12 entradas** (poda das mais antigas). Chave = `v1|tipo|id|empresas ordenadas|períodos|contas` (contas selecionadas **só no Autosystem**). Guarda só os dados **brutos**: máscara, filtros e agregação continuam ao vivo. "Atualizar" (`handleRecarregarApi`, `forcar=true`) ignora o cache e grava de novo. **Não grava** se algum mês falhou (Autosystem) ou se partes auxiliares falharam (Webposto). É limpo no logout (comentário do serviço).
5. **Carga Autosystem**:
   - lê `as_rede_conta_caixa_banco`; vazio → erro "Nenhuma conta caixa/banco marcada. Configure em /admin/parametros/mapeamento → Autosystem → Fluxo → 'Contas Caixa / Banco'";
   - por mês chama a Edge `autosystem-fluxo-caixa` (`buscarFluxoCaixaAutosystem`), passando `contas_caixa_banco` e `contas_selecionadas` (filtro de contas);
   - mudar o filtro de contas **busca de novo** no Autosystem, porque muda o cálculo no servidor;
   - saldo inicial do período = o do 1º mês; saldo final = o do último; movimentação = soma dos meses;
   - os lançamentos viram movimentos via `lancamentosAutosystemParaMovimentos`.
6. **Carga Webposto**:
   - `MOVIMENTO_CONTA` por empresa e mês;
   - **cartão pelo líquido** (`buscarLiquidoCartaoPorRemessa` numa janela de −3/+4 meses, `ajustarMovimentoCartao`): movimento `CARTAO_REMESSA` passa a valer o líquido da remessa e guarda o bruto em `valorBrutoCartao`;
   - **saldo de abertura** (`aberturaPorConta`): nos 3 meses anteriores ao início, por conta, pega o `saldo` do **último movimento pela data na ordem da API** (sem desempate por código; comentário cita um caso real de abertura inflada);
   - títulos a pagar de 12 meses antes do início até o fim do período, para resolver `TITULO_PAGAR_PAGAMENTO` (`indexarTitulosPorPagamento`);
   - catálogo do plano gerencial, para mostrar nomes.
   - Cliente que não é nem Webposto nem Autosystem → "Fluxo de Caixa disponível apenas para clientes Webposto ou Autosystem."

### 2.6 Regras de cálculo

#### 2.6.1 Edge `autosystem-fluxo-caixa` (SQL no Postgres do cliente)
- **Autorização**: `obterRede(supabase, redeId, req)` (centralizada em `_shared/autosystem-query.ts`). Exige `rede_id`, `empresa_codigos` não vazio, `data_de` e `data_ate`. Sem contas caixa → `{lancamentos: []}`.
- `refSet` = `contas_selecionadas` se não vazio; senão, todas as `contas_caixa_banco`.
- **Filtro (XOR)**: entra o lançamento com conta do `refSet` em **exatamente um** dos lados. Contrapartida NULL ou vazia conta como "fora do caixa" (`coalesce(..., false)`), para não sumir da conciliação.
- **Sinal**:
  ```
  caixa em conta_debitar  → lado_caixa='debito',  sinal = +1 (entrada), contraparte = conta_creditar
  caixa em conta_creditar → lado_caixa='credito', sinal = −1 (saída),   contraparte = conta_debitar
  ```
- **Transferência**: `contraparte_eh_caixa` = a contraparte está em **todas** as contas caixa (`$4`). Só "sobrevive" quando o usuário filtrou um subconjunto e a outra ponta está fora dele.
- **Resolução de provisão (contraparte `2.1.1*`)**: busca a provisão (`conta_creditar like '2.1.1%'` e `conta_debitar not like '2.1.1%'`):
  1. mesma empresa + documento + pessoa (`prov_doc`); senão
  2. mesma empresa + pessoa + **valor** (`prov_val`).

  Entre várias candidatas, fica a de data mais recente. A despesa real vira `contraparte_resolvida_codigo`. Se a despesa resolvida for conta caixa → `contraparte_resolvida_eh_caixa` (transferência roteada pela ponte).
- **Rateio de baixa em lote** (`rateio_provisao`): resolução **primária** por `movto.child = grid da baixa` (1:N) e, como alternativa, `parent` (1:1, só quando não há `child`). Soma `p.valor` por conta de despesa. Se a query falhar, retorna rateio vazio e o front usa doc/valor.
- **Saldos** (`saldoAte`), por empresa e conta:
  ```
  saldo = Σ valor (conta caixa debitada) − Σ valor (conta caixa creditada)
  saldo inicial: data <  data_de
  saldo final:   data <= data_ate
  + conta.saldo_inicial (se a coluna existir) somado ao inicial E ao final
  ```
  Quando `conta` não tem coluna `empresa`, a abertura vai para a empresa **dona única** (a que tem movimento na conta). Com 0 ou mais de 1 dona, não é atribuída.
- **Movimentação** (`sqlMov`): débito (entrou) e crédito (saiu) reais por empresa e conta no período, **incluindo** transferências internas (para conciliar com o extrato).
- Falha em saldos ou movimentação → devolve só os lançamentos.

#### 2.6.2 Conversão e índice (`src/utils/fluxoCaixa/motor.js`, compartilhado com a IA e os testes)
- `lancamentosAutosystemParaMovimentos`:
  ```
  tipo = sinal > 0 ? 'Crédito' : 'Débito'    // Crédito = entrou no caixa
  ehTransferencia = contraparte_eh_caixa OR contraparte_resolvida_eh_caixa
  planoEfetivo = ehTransferencia ? null : (contraparte_resolvida OR contraparte_bruta)
  naoClassificada211 = contraparte 2.1.1 sem resolução E sem rateio
  ```
- `indexarMovimentos`:
  - entra só movimento de conta com tipo `bancaria` ou `caixa` ativo, presente em `tiposContaAtivos`, no filtro de contas (vazio = todas) e no filtro de categoria de empresa. No Autosystem **todas** as contas caixa/banco são tratadas como tipo `caixa`.
  - **Prioridade**: se a contrapartida **bruta** estiver mapeada direto na máscara, ela vence a resolução por provisão (ex.: empréstimos `2.1.1.7.x`).
  - **Rateio de lote** (se a ponte não estiver mapeada):
    ```
    parcela_i = round(|valor| × v_i / Σv, 2)   (resíduo na última parte)
    ```
  - **`TITULO_PAGAR_PAGAMENTO`** (Webposto, `distribuirPagamentoTitulos`): divide o movimento entre os títulos do lote pelo valor pago de cada título, no plano de cada um. Se a soma ≠ |movimento| (tolerância 0,005), usa o valor de face quando ele fecha; senão reparte proporcionalmente (resíduo na última parte).
  - **Sem plano** → código sintético `__sem_plano__<tipoDocumentoOrigem>`.
  - Totais por código e mês (`valor = |v| × (+1 Crédito / −1 Débito)`), mais totais separados por direção (`C` > 0, `D` < 0).

#### 2.6.3 Árvore, subtotais e resultado
```
valor(conta mapeada) = lado 'C' → Σ só das entradas
                       lado 'D' → Σ só das saídas
                       NULL     → Σ líquido (entradas − saídas)
valor(grupo)         = Σ contas + Σ filhos   (montarArvoreFluxo)

Transferências entre contas (TRANSFER_CODE) → grupo sintético inserido logo ANTES do último
'resultado' (ou no fim) e SOMADO na variação.

Para as RAÍZES (aplicarCalculosFluxo):
  subtotal  = acumulado de todas as raízes anteriores (inclusive transferências)
  resultado = Σ de TODAS as raízes não calculadas, independente da posição
              (= "Variação de Caixa")
totalGeral = valor do 1º 'resultado'; sem resultado → Σ raízes + transferências
```
- **Diferença em relação à DRE**: no Fluxo, o `resultado` é o total geral, independente da posição. Na DRE é o acumulado até a posição dele.
- Subtotal **filho** (permitido pela UI do Fluxo) não é calculado; vale 0 ou a soma das próprias contas (inferência).
- **"Sem classificação"** (`montarSemClassificacao`): códigos sem vínculo ou com só uma direção mapeada (só a direção que falta). Fica **fora** da Variação de Caixa, com o motivo indicado: "É conta caixa/banco — deveria ser transferência", "Mapeada só no lado …" ou "Sem vínculo nesta máscara". Exportável para XLSX (`exportarNaoMapeadosXlsx`). **Só admin** (`!modoCliente && !clienteIdOverride`).
- **AH no Fluxo** (`variacaoAH`): **mês sobre o mês anterior** (não ano anterior), exige 2 ou mais meses:
  ```
  AH = atual / anterior − 1
  nulo se |anterior| < 0,005, |atual| < 0,005 ou sinais diferentes
  ```
  Verde se `atual − anterior > 0`. Preferência guardada em `localStorage['fluxo:ah']`.

#### 2.6.4 Saldo inicial e final (Composição do saldo, `composicaoSaldo`)
- **Autosystem** (saldos da Edge): por conta, soma das empresas permitidas:
  ```
  saldoInicial = Σ saldos_iniciais_conta
  saldoAtual   = Σ saldos_finais_conta
  entradas     = Σ débito
  saídas       = Σ crédito
  ```
  Só aparecem contas **com movimento** no período.
- **Webposto** (movimentos ordenados por data):
  ```
  saldoAtual   = saldo pós-movimento do último movimento do período
  saldoInicial = saldoAtual − (entradas − saídas)      // derivado do fechamento
  ```
  Quando não há saldo do extrato:
  ```
  saldoInicial = aberturaPorConta[conta] (ou derivado do 1º movimento)
  saldoAtual   = saldoInicial + entradas − saídas
  ```
- **Conciliação** (`conciliarFluxoComSaldos`, tolerância 0,05):
  ```
  variacaoSaldos = Σ (saldoAtual − saldoInicial)
  diferenca      = variacaoSaldos − totalGeral
  explicada      = total "Sem classificação"
  naoExplicada   = diferenca − explicada
  bate           = |naoExplicada| ≤ 0,05
  saldosFecham   = ∀ conta: |saldoInicial + entradas − saídas − saldoAtual| ≤ 0,05
  ```
- **Por Empresa (rede)** (`resultadoPorEmpresa`):
  - `variação = entradas − saídas` por conta e por empresa;
  - `participação% = |variação_empresa| / Σ|variação| × 100`;
  - Autosystem: saldo final ausente → usa o inicial. Webposto: saldo final = último saldo pela data, senão `inicial + entradas − saídas`.

#### 2.6.5 Evolução, aplicações e projeção
- **Evolução** (`evolucaoCaixa`): granularidade dia, semana ou mês (padrão **dia**), modo `variacao` (padrão) ou `saldo`.
  - saldo inicial = Σ saldo inicial da composição (ou da rede);
  - com "Aplicações excluídas" (`incluirAplicacoes=false`), tira os movimentos cuja contrapartida (`planoContaGerencialCodigo` ou `_contraparteBruta`) está em `as_rede_conta_aplicacao`;
  - usa `dadosPorMes` **sem** a eliminação de intercompany (inferência pela dependência do memo).
- Abas:
  - **Projetado** (`FluxoProjetado`): só Webposto (`cliente.usa_webposto`);
  - **Compras** (`ComprasFornecedorView`): Webposto ou Autosystem;
  - **Por Empresa**: só no modo rede.

### 2.7a Detalhar até e impressão (1.42.0)

Mesma regra da DRE (§1.7, "Detalhar até"): seletor **Detalhar até: 1 · 2 · … · Contas** no cabeçalho do fluxo e da aba Por Empresa (`utils/niveisMascara`; nível *k* abre os grupos com profundidade < *k−1*; "Contas" abre todos; escolher um nível também fecha contas e lançamentos abertos). O padrão ao carregar continua o de antes (grupos de profundidade 0 e 1 abertos = nível 3). A impressão já saía como estava na tela; o cabeçalho impresso agora informa o detalhe. Visual impresso das linhas (`.fluxo-tabela tr[data-fluxo]`): mais respiro, grupo de topo em negrito com filete teal (#0f766e), subgrupo médio, contas/lançamentos menores em cinza, subtotal/resultado em faixa teal clara, o último resultado em destaque (fundo #0f766e, texto branco), negativos em vermelho. O header/rodapé da marca (logo, régua âmbar) não mudou. Linha de total cujo nome na máscara já começa com "=" não ganha outro marcador (ficava "= =").

### 2.7 Intercompany (transferências entre empresas da rede)

- **Cadastro** (`contasIntercompanyService`, tabela `rede_contas_intercompany`, migração `231`): lista de códigos por rede (plano gerencial no Webposto, contrapartida contábil no Autosystem). `salvar` substitui a lista inteira, sem códigos vazios ou duplicados. RLS **só admin** (`cci_is_admin()`), `revoke all from anon`. A UI só carrega o cadastro fora do `modoCliente`. Configura-se pelo modal `ModalContasIntercompany`, a partir das candidatas (`candidatasIC` = planos e contrapartidas com movimento no período).
- **Detecção** (`src/utils/fluxoCaixa/intercompany.js`, `analisarIntercompany`). Só roda no modo rede com 2 ou mais empresas. Considera movimentos de contas `bancaria`/`caixa` com valor > 0. **Indício** (`indicioIntercompany`), em ordem de prioridade:
  1. plano/contrapartida cadastrado (evidência "forte");
  2. pessoa que é empresa do grupo;
  3. histórico que cita empresa do grupo (vale o nome mais específico; palavras genéricas como LTDA, POSTO etc. são ignoradas);
  4. regex de transferência, mútuo ou conta corrente entre empresas.
- **Casamento**: ponta com indício × movimento de **outra** empresa, com **mesmo valor** (2 casas), **sentido oposto** e **até 3 dias** de diferença. Se a ponta cita empresas, a outra ponta tem que ser de uma delas. A melhor candidata é escolhida por nota: indício +4, mesma data +2, mesmo documento +3.
  - **comprovado**: (ambas com indício e mesma data) ou mesmo documento ou (ambas por conta cadastrada e ≤ 1 dia), **e sem empate**;
  - caso contrário: **provável**.
  - Ponta sem par: `sem_contrapartida` (visão de rede) ou `contrapartida_nao_verificada`.
- **Eliminação**: com `eliminarIntercompany` (padrão **ligado**), as duas pontas dos pares saem de `dadosDoFluxo` (`removerMovimentos`) **antes** da indexação. Ponta solta nunca é eliminada.
- **Pontos de atenção** (`detectarAnomalias`, `anomalias.js`, por regra e sem IA): duplicidades de **saída** (mesma conta, data, valor, plano e histórico; ignora partes de rateio), picos, contas zeradas, classificação suspeita, sem classificação, conciliação, intercompany sem par. Painel **só admin**.
- **Atenção**: no `modoCliente` com várias empresas, `intercompany` também é calculado (sem o cadastro, que não é carregado) e `eliminarIntercompany` começa ligado. O consolidado do cliente elimina os pares detectados por heurística, sem o painel que mostra isso (inferência pela leitura do código; ver pendências).

### 2.8 Permissões

- **Admin**:
  - máscara e mapeamento: `parametros`;
  - relatórios `/admin/consultoria/fluxo-caixa/{empresa|rede|rede-as}/...`: `relatorios_cliente` (`RelatorioFluxoCaixa`, `RelatorioFluxoCaixaRede` com empresas `ativo` + `usa_webposto`, `RelatorioFluxoCaixaAsRede` com empresas `ativo`).
- **Cliente**: `RequirePermissaoCliente permissao="fluxo_caixa"` (chave `fluxo_caixa` em `PERMISSOES_CLIENTE`) em `/cliente/webposto/fluxo-caixa` e `/cliente/autosystem/fluxo-caixa`, mais `exibir_fluxo_caixa` (empresa no Webposto, rede no Autosystem). No `modoCliente` ficam ocultos: filtros de conta (`FiltrosFluxo comFiltrosConta={!modoCliente}`), "Sem classificação", painel intercompany e pontos de atenção, chat de IA.
- **RLS**:
  - `mascaras_fluxo_caixa`, `grupos_fluxo_caixa`, `mapeamento_contas_fluxo`: leitura livre, escrita admin (`116`);
  - `mapeamento_empresa_contas_fluxo`: tenant Webposto (`117`);
  - `mapeamento_manual_contas_fluxo`: tenant (`119`);
  - `as_rede_conta_caixa_banco` (`120`) e `as_rede_conta_aplicacao` (`173`): SELECT para admin ou rede do JWT, escrita admin;
  - `as_rede_conta_cartao`: tenant **com escrita do cliente** (`cci_rede_bate` no `with check`, `177`);
  - `rede_contas_intercompany`: só admin;
  - `mascara_fluxo_rede`: **allow-all** (`153`).
- **Edge**: `autosystem-fluxo-caixa` autoriza a rede via `obterRede(..., req)`.

### 2.9 Observação: `autosystem-movto-flow`

Apesar do nome, a Edge `autosystem-movto-flow` **não** faz parte do Fluxo de Caixa. Ela lê a tabela de **auditoria** `movto_flow` (eventos I/Un/Uo/D por usuário) e é usada por `BpoAlteracoesCaixas.jsx` e `relatorioGeralCaixasService.js` (`buscarMovtoFlowAutosystem` e afins em `autosystemService.js`).

### 2.10 Dependências

`qualityApiService` (`MOVIMENTO_CONTA`, `CARTAO_REMESSA`, títulos a pagar, `CONTA`, plano gerencial), `clienteContasBancariasService`, `autosystemService` + Edge `autosystem-fluxo-caixa`, `contasIntercompanyService`, `fluxoInsightsService`/`fluxoInsightsAutosystemService` (IA, reaproveitando `montarFluxo`), `ChatFluxoIa` (só admin), `FluxoProjetado`, `autosystem-compras-fornecedor` (aba Compras, inferência pelo nome). Há testes de unidade em `src/utils/fluxoCaixa/motor.test.js` e `intercompany.test.js`.

---


## 3. Vendas / Dashboards do cliente

> Escopo: Webposto (cache Supabase + Quality API ao vivo) e Autosystem (SQL ao vivo no Postgres do cliente via Edge Functions). Todas as regras abaixo foram lidas no código; inferências estão marcadas "(inferência)".

### 3.1 Permissões e rotas

| Página | Rota (webposto / autosystem) | Guard (`src/App.jsx`) | Chave |
|---|---|---|---|
| Visão Geral (Dashboard) | `/cliente/{webposto,autosystem}/dashboard` (l. 237 / 269) | `RequireDashboardCliente` → `temAcessoDashboard` (`src/utils/clientePrimeiraPagina.js`): exige `dashboard`; sem ela redireciona para `primeiraPaginaPermitida` | `PERMISSOES_CLIENTE.dashboard` |
| Comercial · Vendas | `/cliente/*/comercial/vendas` (l. 261 / 290) | `RequirePermissaoCliente permissao="comercial_vendas"` | `comercial_vendas` |
| Comercial · Operação | `/cliente/*/comercial/operacao` (l. 262 / 291) | `RequirePermissaoCliente permissao="comercial_operacao"` | `comercial_operacao` |
| Comercial · Produtividade | `/cliente/*/comercial/produtividade` (l. 263 / 292) | `RequirePermissaoCliente permissao="comercial_produtividade"` | `comercial_produtividade` + abas |
| Admin · Sincronia Webposto | `/admin/webposto-sync` (l. 181) | `RequirePermissaoAdmin permissao="webposto_sync"` | `PERMISSOES_ADMIN.webposto_sync` |

- **Abas da Produtividade.** São controladas por permissão própria (`usuariosSistemaService.js`, `PERMISSOES_CLIENTE.comercial_produtividade.abas`). A regra é *default-deny*: sem a chave da aba, a aba não aparece (`abasPermitidas`, via `permissoesEfetivas`, em `ClienteComercialProdutividade.jsx` dos dois tipos; master tem todas).
  - Autosystem: `produtividade_rank` e `produtividade_conveniencia`.
  - Webposto: `produtividade_pista` e `produtividade_conveniencia`.
- **Redirects legados.** `/cliente/comercial/*` e `/cliente/dashboard` redirecionam para `/cliente/webposto/...` (`App.jsx` l. 299–310).
- **Autorização no banco (Webposto).** Os RPCs de vendas são `SECURITY DEFINER` e checam o acesso por conta própria (migração `147_seguranca_vendas_webposto_rpcs.sql`). A checagem exige:
  - `cci_is_admin()`, **ou**
  - rede do JWT **e** permissão **e** empresas liberadas (`cci_webposto_empresas_liberadas`: `empresas_permitidas` vazio = acesso irrestrito).
  - Detalhe da permissão: `cci_webposto_vendas_comercial` aceita `comercial_vendas` **ou** `dashboard`, porque o Dashboard usa o mesmo RPC. Os RPCs diário e de 12 meses exigem `comercial_vendas`.
  - Sem autorização, o RPC devolve `resumo: []` em vez de erro.
- **Tabelas de cache Webposto** (`117_rls_c_tenant_webposto.sql`):
  - `cci_webposto_venda`, `_venda_item`, `_sync_config` e `_sync_job`: SELECT para `cci_is_admin() or chave_api_id = cci_jwt_chave_api_id()`; escrita só para admin.
  - O worker grava com service_role.
- **Autorização no Autosystem.**
  - `autosystem-vendas` chama `autorizarAcesso(supabase, req, redeId, {permissoes, empresasCodigos})`:
    - `por_mes` exige `comercial_vendas` **ou** `dashboard`;
    - os demais modos exigem `comercial_vendas` **ou** `fechamento_caixa`.
  - `autosystem-produtividade`, `-produtividade-detalhe` e `-bombas` só chamam `obterRede(supabase, redeId, req)`. Isso autoriza a rede, mas **não** checa permissão por feature nem empresas liberadas (inferência a partir da ausência de `autorizarAcesso` nesses arquivos).

### 3.2 Webposto — sincronização de vendas (cache Supabase)

**Objetivo.** Copiar `VENDA` e `VENDA_ITEM` da Quality API para `cci_webposto_venda` e `cci_webposto_venda_item` (migração `068`), para que os relatórios agreguem no Postgres em vez de baixar dezenas de milhares de linhas.

**Worker `webposto-sync-vendas`** (`supabase/functions/webposto-sync-vendas/index.ts`, função `serve`)
1. **Entrada**: `chave_api_id`, `empresa_codigo`, `data_de`, `data_ate` são obrigatórios (400 se faltar). `tipo` aceita `backfill_mensal | cron_diario | manual | ad_hoc`, padrão `ad_hoc`.
2. **Credenciais**: lê `chaves_api.chave` e `url_base` com service_role.
3. **Job e config**:
   - cria um job `rodando` (ou atualiza o `job_id` recebido para `rodando`);
   - faz upsert de `cci_webposto_sync_config.status = 'em_progresso'`.
4. **Busca na Quality**:
   - `VENDA` e `VENDA_ITEM` são buscados em paralelo;
   - o período é dividido em blocos de **5 dias** (`DIAS_POR_CHUNK`);
   - paginação por cursor `ultimoCodigo` com `limite = 1500`;
   - no máximo **12** chamadas simultâneas (`MAX_CONCURRENT_QUALITY`).
5. **Data da venda**: `dataHora`, com fallback para `dataVenda`, `dataEmissao`, `dataMovimento` e `data` (função `extrairData`). Os 10 primeiros caracteres viram a data.
6. **Venda cancelada**: `cancelada` é gravado como `'S'` se o valor começa com "S"; senão `'N'`.
7. **Upsert idempotente**:
   - blocos de 200 linhas (`CHUNK`);
   - PK `(chave_api_id, empresa_codigo, venda_codigo)` para a venda;
   - PK `(… , item_sequencia)` para o item.
8. **Varredura de cancelamentos**: toda venda que está no banco local no período, **não** veio da Quality e ainda não está cancelada é marcada `cancelada='S'`. Vendas sumidas são tratadas como canceladas.
9. **Itens órfãos**: itens cuja venda não veio no endpoint `VENDA` são descartados para não violar a FK (contados em `itens_orfaos_descartados`).
   - `item_sequencia` usa `itemSequencia`, depois `sequencia`, depois a ordem do item.
   - Campos gravados: `quantidade`, `total_venda`, `total_custo`, `total_desconto`, `total_acrescimo`, `icms_valor`, `valor_pis/cofins/cbs/ibs`, `raw`.
10. **Fim**:
    - sucesso: job `ok` (com contadores) e config `ok`, `ultima_data_sync = data_ate`;
    - erro: job e config `erro` com a mensagem (até 1000 e 500 caracteres) e HTTP 502.

**Orquestrador `webposto-sync-vendas-batch`** (cron)
- **Agendamento**: `cron.schedule('webposto_sync_diario', '0 4 * * *')`, ou seja, 04:00 UTC = 01:00 BRT (`069_webposto_sync_cron.sql`). Usa `net.http_post` com a service key lida do Vault.
- **Escopo**: redes com `cci_webposto_sync_config_rede.ativo = true` (o liga/desliga é **por rede**: `alternarAtivoRede`). Todas as empresas da rede em `empresas_api` entram.
- **Janela fixa**: de `hojeBR(-7)` até `hojeBR(0)` (`OVERLAP_DIAS = 7`).
  - **Contradição interna**: o cabeçalho do arquivo diz que "ESTENDE a janela pra cobrir o gap", mas o código e o comentário junto da constante dizem que a janela **não** é estendida e que lacunas ficam com o backfill manual. Vale o código: janela fixa de 7 dias.
- **Disparo**: cria um job `aguardando` por empresa, marca a rede `rodando` e enfileira os workers via RPC `cci_webposto_dispara_worker` (pg_net, migração `080`). Não espera o resultado (*fire-and-forget*).

**Admin (`src/pages/AdminWebpostoSync.jsx` + `src/services/webpostoSyncService.js`)**
- **Status do job** (`STATUS_JOB`): `aguardando → rodando → ok | erro`. Não existe status "cancelado": cancelar grava `erro` com motivo (`cancelarJob`, que só afeta jobs `rodando` ou `aguardando`).
- **Backfill mensal** (`dispararBackfillMes`): divide o mês em **duas quinzenas** (dias 1–15 e 16–fim) por causa do timeout de cerca de 150 s da Edge Function. Em rede, cria um job por (empresa × mês × quinzena) (`dispararBackfillRede`, com filtro opcional de empresas).
- **Execução no navegador**: no máximo **4** workers simultâneos (`MAX_INVOKES_PARALELOS`, `processarFilaAguardando` com `paralelismo=4`, até 500 jobs).
- **Jobs travados** (`cancelarJobsTravados(30)`): jobs `rodando` há mais de N minutos (padrão 30) viram `erro`. `listarJobsTravados(5)` só lista.
- **Excluir erros**: `excluirJobsErro` apaga definitivamente os jobs em `erro`, com `confirm`.
- **"Rodar agora"**: `dispararSincroniaAutomaticaAgora` chama o batch.
- **Cobertura mensal** (`coberturaPorMesRede`): `ok` se todas as empresas têm venda no mês, `parcial` se só algumas, `null` se nenhuma. `rodando` ou `erro` prevalecem quando há job nesse estado.
- **Atualização da tela**: a página recarrega a cada 5 s (`setInterval(recarregarLeve, 5000)`) e escuta realtime (`escutarJobs`).
- **Observação de segurança (inferência)**:
  - `webposto-sync-vendas` e `-batch` não decodificam o JWT nem checam `cci_tipo`/rede; dependem só de `verify_jwt`.
  - O worker aceita qualquer `chave_api_id` do corpo da requisição.
  - Isso diverge da regra 4 do CLAUDE.md ("Edge Functions must authorize the caller").

### 3.3 Webposto — fontes de dados no front

**`src/services/qualityApiService.js` (Quality ao vivo)**
- **Concorrência**: semáforo com `MAX_CONCURRENT = 48`.
- **Divisão do período**: blocos de 5 dias (`dividirIntervalo`), cada um paginado por cursor com `limite 1500` (`fetchPagSequencial`).
- **Cache em memória por bloco** (`fetchPagParalelo`):
  - chave = endpoint + parâmetros + hash FNV-1a da chave de API inteira (`hashApiKey`, criado para corrigir colisão entre redes);
  - promessas em andamento são reaproveitadas (deduplicação).
- **Validade do cache**: 5 min para dados transacionais e 1 h para catálogos. Catálogos também vão para o localStorage com prefixo `q3_` (`fetchCatalogo`).
- **Retry** (`fetchJson`): 3 tentativas para erro de rede ou HTTP 500–504, com espera de 600 ms e depois 1200 ms. Depois disso, mostra mensagem amigável.
- **Limpar cache**: `limparCacheTransacional()` apaga só os dados transacionais (botões "Recarregar").

**`src/services/webpostoCacheV3.js` (cache de página)**
- Dois níveis: RAM (`Map`) e IndexedDB `webposto-cache-v3`, com validade de **24 h** (`TTL_MS`).
- Chave `pagina:chaveApiId` (`montarChave`).
- `hidratarRAM()` roda uma vez no `main.jsx` e limpa as chaves antigas da v1/v2 no localStorage.
- `salvarCache` grava na RAM na hora e no IndexedDB sem esperar.
- `limparTodos()` limpa tudo (usado no logout, conforme o CLAUDE.md).
- As páginas usam chaves compostas: a Produtividade usa `produtividade:${dataDe}:${dataAte}:${empresas}` (`keyProdutividade`), a Vendas usa `'vendas'`.

**Recarga.** Nas páginas de Vendas e Produtividade:
- `useAutoRefresh` recarrega em silêncio, ignorando o cache (comentário: "a cada 10 min");
- `useAtualizarDados` recarrega quando o aviso global pede.
- Em Vendas, mudar filtro recarrega com espera de 500 ms; o botão "Atualizar" ignora o cache (`dispararCarregamento`).

### 3.4 Classificação de categoria

**Webposto** (`src/services/mapeamentoVendasService.js` → `classificarItem`)
- `combustivel`: `produto.combustivel ∈ {true,'S',1}` ou `tipoProduto === 'C'`.
- Senão, olha o `tipoGrupo` do grupo: `'Conveniência'` → `conveniencia`; `'Pista'` → `automotivos`; qualquer outro → `outros`.
- Produto fora do catálogo → `outros`.
- **O destino de `outros` muda conforme a tela**:
  - Vendas e Dashboard: `outros` vira **automotivos** (`classificarCategoria` e `construirArvoreWebpostoAgregado` em `src/utils/vendasArvoreWebposto.js`; `classificar` em `webposto/ClienteDashboard.jsx`);
  - Produtividade: **descarta** os itens `outros` (`if (cat === 'outros') return;`);
  - Operação: mantém um balde `outros` separado.

**Autosystem**
- A categoria vem da classificação de grupos que a rede faz e grava em `as_rede_grupo_produto` (`autosystem-grupos-produto` lista os grupos; `autosystemService.listarGruposProdutoRede` / `salvarGruposProdutoCategoria`).
- Grupo não classificado → `sem_categoria`, e a tela de Vendas mostra um aviso com o total (`calcularTotais` e o banner "itens sem categoria" em `autosystem/ClienteComercialVendas.jsx`).
- Mix aditivada/comum: classificação por produto (`listarMixProdutos` / `salvarMixProdutos`).

### 3.5 Fórmulas de métricas

Definições comuns aos dois tipos (salvo nota):

| Métrica | Fórmula | Onde |
|---|---|---|
| Faturamento | Σ `total_venda` do item (Webposto) / Σ `valor` do `lancto` (Autosystem) | RPC `cci_webposto_vendas_comercial` (`fat_atual`); `autosystem-vendas` (`valor`) |
| Custo (CMV) | Webposto: Σ `total_custo`. Autosystem: Σ `avg(estoque_lancto.custo_medio) × quantidade`. Se não houver, usa o custo de produto composto (SRs ligadas por `mlid + seq_cupom` × `preco_custo_empresa_f`). Se não houver, 0. | RPC 147; `autosystem-vendas` (`cteCustoComposto`) |
| Lucro bruto | faturamento − custo | `acumStats` (`vendasArvoreWebposto.js`); `calcularTotais` (autosystem) |
| Margem | lucro ÷ faturamento (0 se faturamento ≤ 0). Dashboard e Produtividade em %; cards de Vendas em fração e exibidos em % | `webposto/ClienteDashboard.jsx` (`margem`); `autosystem/ClienteDashboard.jsx` (`totais`) |
| Litros (litragem) | Σ quantidade dos itens de categoria combustível | `totaisMes.litros` (dashboard webposto); `qtd_combustivel` (autosystem-produtividade) |
| Lucro bruto por litro | lucro combustível ÷ litros combustível | `webposto/ClienteDashboard.jsx` l. ~617; `AbaCombustivel` (`luPorL`) |
| Mix aditivada | litros aditivada ÷ (aditivada + comum) × 100. Fica nulo se nada classificado | `autosystem/ClienteDashboard.jsx`; `vendedoresEnriquecidos` (ambos) |
| Projeção do mês | **Webposto**: valor × (dias do mês de `dataDe` ÷ dias do período). **Autosystem Vendas**: valor × (`diasNoMes(dataAteEfetivo)` ÷ `diasDecorridos`). **Autosystem Produtividade**: só projeta se `periodoDias < diasMes`. | `projParams` (webposto Vendas l. 390); `projParams` (autosystem Vendas l. 656); `projetar` (autosystem Produtividade l. 91) |
| Ticket médio (Produtividade, pista) | (fat comb + fat auto) ÷ (vendas comb + vendas auto) | `vendedoresEnriquecidos` |
| Ticket méd. combustível | fat combustível ÷ abastecimentos | `pegarValor('ticketComb')` |
| Ticket méd. automotivos | fat automotivos ÷ vendas de automotivos | `pegarValor('ticketAuto')` |
| Ticket (Dashboard Autosystem) | fat combustível ÷ abastecimentos (`count distinct mlid` de combustível) | `autosystem/ClienteDashboard.jsx` → `ticketMedio` |
| Ticket (Operação Webposto, por turno) | Σ `VENDA.totalVenda` não canceladas do caixa ÷ nº dessas vendas | `webposto/ClienteComercialOperacao.jsx` → `turnos` |
| Ticket (Vendas Autosystem, abas Automotivos/Conveniência) | valor ÷ `itens` (contagem de linhas `V` do `lancto`) | `autosystem/ClienteComercialVendas.jsx` l. ~2040 |
| "Ticket" no modal do posto (Vendas Autosystem) | faturamento ÷ **quantidade**. Para combustível é na prática o **preço médio por litro** | l. ~3160 (comentário "Ticket médio = faturamento / quantidade") |
| Acréscimo / desconto (Autosystem) | `valor_desconto > 0` = acréscimo; `< 0` = desconto (valor absoluto) | `autosystem-produtividade`; `autosystem-vendas` (modo `por_dia`) |

**Comparativos**
- **Vendas Webposto**: um RPC calcula três períodos. MA = `p_data_de − 1 mês … p_data_ate − 1 mês`; AA = `− 1 ano` (`cci_webposto_vendas_comercial`, migração 147). Para MA e AA, acréscimo e desconto vêm zerados.
- **Dashboard Webposto**:
  - período atual fixo: dia 1º do mês até **hoje** (`dataDe` / `dataAte`, sem seletor);
  - MA = dia 1º do mês anterior até o mesmo dia (limitado ao último dia do mês);
  - AA = mesmo esquema no ano anterior (`dataDeMA`…`dataAteAA`);
  - os totais de MA/AA vêm do RPC `cci_webposto_kpis_periodo` (migração 078): `valor_total`, `custo_total`, `quantidade_combustivel` (filtrado por `p_produtos_combustivel`) e `qtd_vendas = count distinct venda`, lidos da view `v_cci_webposto_vendas_validas`.
- **Vendas Autosystem**: três chamadas a `autosystem-vendas` com `agregado: true`. MA e AA usam `subtrairUmMes` / `subtrairUmAno`, limitando ao último dia do mês. Falha em MA/AA vira `[]` (`carregar`).

**Período e filtros**
- **Vendas e Produtividade** (os dois tipos): seletor mês/ano (`SeletorMesAno`) e opção **"apenas dias fechados"** (padrão `true`), que limita a data final a **ontem** (`dataAteEfetivo = min(dataAte, ontem)`).
- **Webposto Vendas**: os filtros (datas e empresas) só valem depois de aplicados, e a tela mostra quando há filtro pendente (`filtrosAplicados`, `filtrosPendentes`).
- **Operação Webposto**: intervalo livre, padrão dos últimos 7 dias até hoje (`useState(seteDiasAtrasIso)` / `hojeIso`).
- **Operação Autosystem**: janela de 30, 60, 90 ou 180 dias (padrão 90) terminando **ontem** (`PERIODO_OPTS`, `dataDeUso` / `dataAteUso`).
- **Dashboard Autosystem**: dia 1º do mês até hoje, e evolução de 12 meses (do dia 1º, 11 meses atrás, até o fim do mês corrente).

**Dashboard Webposto híbrido** (`buscarVendasComercialHibridoWebposto` em `vendasArvoreWebposto.js`)
- Dias anteriores a `hoje − 2` (`DIAS_FRESCOS_DASHBOARD = 2`) vêm do cache Supabase (RPC).
- Os dias a partir do corte vêm ao vivo da Quality: `VENDA` + `VENDA_ITEM`, descartando canceladas.
- O resultado é somado por (empresa, produto), com o campo `_fonte` = `hibrido | quality-only | cache-only`.
- `buscarKpisPeriodoHibridoWebposto`: se o RPC de MA/AA vier zerado e houver chave de API, recalcula pela Quality.

**Dashboard Autosystem (`autosystem/ClienteDashboard.jsx`)**
- Os KPIs (Lucro bruto, Margem, Litros, Mix) são **somas da Produtividade por vendedor** (`buscarProdutividadeAutosystem`, `totais`).
- A query de produtividade filtra `l.vendedor is not null`. Logo, **vendas sem vendedor ficam fora dos KPIs do Dashboard** (inferência a partir do SQL).
- O gráfico de 12 meses ("Litros" e "Lucro/litro") usa `autosystem-vendas` com `por_mes: true`, **sem filtro de grupo**. "Litros" soma a quantidade de **todos os produtos**, não só combustível (inferência a partir do SQL; `buscarVendasMensalAutosystem` não envia `grupos_filtro`).

### 3.6 Vendas canceladas e devoluções

- **Webposto, cache**:
  - todos os RPCs de resumo excluem itens cuja venda tem `cancelada='S'` (`NOT EXISTS … v.cancelada='S'`, migração 147); o KPI usa a view `v_cci_webposto_vendas_validas` (078);
  - a venda vira cancelada pelo flag da Quality **ou** pela varredura do worker (§3.2, passo 8).
- **Webposto, ao vivo**:
  - a árvore e o fallback de KPI só contam itens de venda com `cancelada === 'N'` (`indexarItens`, `buscarKpisPeriodoHibridoWebposto`);
  - Produtividade e Operação descartam vendas canceladas;
  - `agregarVendasItens` (DRE) põe só o `totalVenda` das canceladas num balde separado, `vendas_canceladas`.
- **Autosystem — a regra de devolução (`operacao='DC'`) difere entre as funções**:
  - `autosystem-vendas` (Vendas e Dashboard 12m): a DC entra com **sinal −1 no dia da devolução**, abatendo só o item devolvido ("igual ao Visor360", constante `SINAL`).
  - `autosystem-vendas` modo `pares_carrinho`: ainda **exclui** a venda quando há DC no mesmo `mlid + produto`.
  - `autosystem-produtividade` e `-produtividade-detalhe`: **excluem** a linha `V` se existe DC com o mesmo `mlid` e `produto`. A primeira consulta do detalhe só casa por `mlid` (l. 125); as demais casam `mlid + produto`.
  - `autosystem-estoque-analise` (seção 6): exclui por `d.mlid = l.grid`.
  - Consequência (inferência): Vendas e Produtividade/Dashboard do Autosystem podem dar totais diferentes para o mesmo período quando há devoluções.

### 3.7 Produtividade de frentistas — como o funcionário é atribuído

**Webposto** (`webposto/ClienteComercialProdutividade.jsx` → `carregar`)
- **Fonte**: Quality ao vivo (`VENDA`, `VENDA_ITEM`, `ABASTECIMENTO`, `FUNCIONARIO`, por empresa). Não usa o cache Supabase.
- **Vendedor = `VENDA_ITEM.funcionarioCodigo`**. O comentário explícito diz "não venda.funcionarioCodigo… o VENDA_ITEM traz quem efetivamente vendeu cada item". Item sem `funcionarioCodigo` é ignorado.
- **Contagem de vendas**: vendas distintas por (venda × vendedor × categoria) (`tagsPorVenda`).
- **Abastecimentos**: contados por `codigoFrentista ?? funcionarioCodigo`, **sem aferição**. Só somam para quem já tem algum item vendido; quem só abasteceu não aparece.
- **Aba Pista**: combustível + automotivos. **Aba Conveniência**: tem heatmap global por dia da semana × hora e vendas acumuladas por dia por vendedor.

**Autosystem** (`autosystem-produtividade`)
- **Vendedor = `lancto.vendedor` → `pessoa.grid`** (cabeçalho da função).
- **Contagens**:
  - `vendas_count = count(*)` (linhas);
  - `transacoes_count` e `abastecimentos = count(distinct mlid)` (este só com grupos de combustível);
  - `atendimentos_conveniencia = count(distinct mlid)`.
- **Ticket de conveniência** = `fat_conveniencia ÷ vendas_conveniencia`, e `vendas_conveniencia` conta **linhas** (`count(*)`), não notas. No Webposto o mesmo ticket divide por vendas distintas (`conv.ticket` nos dois arquivos). Ver divergência no fim.
- **Aba Rank** (só Autosystem):
  - score de 0 a 100 = média de 6 métricas normalizadas por min–max: Automotivos, Mix aditivada, Abastecimentos, Lucro bruto, Ticket comb. e Ticket auto. Valor ≤ 0 conta como 0 (`escalas`, `scoresPorVendedor`, `COLS_ANALISE`);
  - o ranking ordena pelo score e só inclui quem tem score > 0 (`rankingScore`);
  - a tabela de pista e automotivos só mostra quem tem `fatAutomotivos > 0` e (abastecimentos > 0 ou litros > 0) (`funcsPistaAuto`).

### 3.8 Operação (turnos, bombas, aferições)

- **Webposto** (`webposto/ClienteComercialOperacao.jsx`):
  - **Um turno = um `CAIXA`.** O "responsável" do turno é `CAIXA.funcionarioCodigo` (`funcResp`).
  - Vendas, itens e formas de pagamento são ligados ao turno por `VENDA.caixaCodigo` (`vendaToCaixa`), sem as canceladas.
  - Aferições = `ABASTECIMENTO.afericao === true`, ligadas ao caixa por `caixaCodigo` ou, na falta, pela janela abertura–fechamento do caixa (com fallback para "mesma data de abertura") (`acharCaixaPorData`).
  - "Fechado": aceita flag `S`, `true`, `1` ou data de fechamento preenchida. `fechouSemDiferenca = fechado && |diferenca| < 0,005`.
- **Autosystem** (`autosystem-bombas` + `autosystem/ClienteComercialOperacao.jsx`):
  - bombas (`bomba.fabricante → pessoa`) e bicos (`bico.bomba`);
  - uso por bico: `lancto` com `operacao='V'` (vendas, litros, valor) e `operacao='A'` (aferições), ligado por `lancto.bico = bico.nome` (texto);
  - litros por dia da semana e lista de aferições (`operacao='A'`).

### 3.9 Verificação das regras estabelecidas

**(a) "Webposto: CAIXA é o turno (vários frentistas); o funcionário real da venda = `VENDA.funcionarioCodigo`."**
- **CONFIRMADA no fechamento e na auditoria de caixa.**
  - `src/services/alteracoesCaixasWebpostoService.js`: `i.donoQuality = nomeFunc.get(venda.funcionarioCodigo) || nomeFunc.get(cx.funcionarioCodigo)`. O comentário diz que "o do CAIXA é só quem abriu o turno".
  - `src/utils/relatorioGeralCaixas.js` → `modeloWebposto`: atribui vendas, acréscimos e descontos via `func(venda.funcionarioCodigo)`.
  - `src/pages/BpoAnaliseCartoes.jsx`: usa `v.funcionarioCodigo` da VENDA.
  - Operação usa `CAIXA` como turno e `CAIXA.funcionarioCodigo` só como "responsável" (`turnos`).
- **DIVERGE na Produtividade**: `webposto/ClienteComercialProdutividade.jsx` atribui por **`VENDA_ITEM.funcionarioCodigo`**, dizendo explicitamente "não venda.funcionarioCodigo".
  - Não chega a ser uma contradição sobre o CAIXA, porque nenhuma das duas telas usa o caixa como vendedor.
  - Mas é uma fonte diferente da regra: venda vs. item. Se os dois campos forem diferentes na Quality, os totais por funcionário da Produtividade e do Fechamento não batem (inferência).

**(b) "Autosystem: tabela `caixa` = responsável do PDV/turno, vinculado ao `movto` por (empresa, data, turno, conta_creditar)."**
- **CONFIRMADA com uma ressalva.** O join é `cx.empresa = m.empresa and cx.data = m.data and cx.turno = m.turno and cx.conta = <conta do PDV>`, e `caixa.pessoa → pessoa.nome` vira `responsavel_nome`.
- **Ressalva**: a "conta do PDV" é o **lado `1.1.2%` do lançamento**, não sempre `conta_creditar`. O comentário em `autosystem-recebimentos` diz: "na sobra o PDV é debitado, na falta e nos recebimentos é creditado".
  - `supabase/functions/autosystem-recebimentos/index.ts` (l. ~118–123): `case when conta_creditar like '1.1.2%' then conta_creditar else conta_debitar`.
  - `autosystem-movto-flow/index.ts` (`responsavelJoin` e modo `usuarios_originais`): mesma lógica do lado 1.1.2.
  - `autosystem-lancamentos/index.ts`:
    - consulta de caixas (l. ~163): usa `conta_debitar` quando ela é `1.1.2%`, senão `conta_creditar`;
    - consulta de cartões (l. ~223): usa estritamente `cx.conta = m.conta_creditar` (comentário: "contrapartida do cartão em conta_creditar").
  - `movto.usuario → usuario → pessoa` é "quem lançou", distinto do responsável.
- Nas telas de **Vendas e Produtividade** do Autosystem a tabela `caixa` **não é usada**: o vendedor vem de `lancto.vendedor`.

### 3.10 Implementado vs. planejado (com evidência)
- **Sparklines** de margem e 12 meses na Vendas Webposto foram **removidas**: `seriesMargem = null` e o comentário cita o "retry storm / ERR_CONNECTION_CLOSED" (`webposto/ClienteComercialVendas.jsx`).
- **Extensão automática de lacuna no cron**: o cabeçalho a descreve, mas ela **não está implementada**; o comentário junto de `OVERLAP_DIAS` diz o contrário.
- As demais telas da seção (Dashboard, Vendas, Operação e Produtividade nos dois tipos) estão implementadas. Não há `_PaginaEmConstrucao` nelas (o placeholder é do Estoque Webposto, seção 6).

---


## 4. BPO

### 4.0 Visão geral das telas BPO e permissões

| Tela | Rota | Guarda (App.jsx) | Observação |
|---|---|---|---|
| Conciliação de Caixas (abas: Relatório geral, Alterações em caixas, Análise de cartões, Diagnosticar, Sangrias, Resumo de caixa) | `/admin/bpo/conciliacao-caixas` | admin `conciliacao_caixas` | `src/pages/BpoConciliacaoCaixas.jsx` (const `ABAS`) |
| Alterações em caixas (página própria) | `/admin/bpo/alteracoes-caixas` | admin `conciliacao_caixas` | `BpoAlteracoesCaixas.jsx` |
| Caixa Administrativo | `/admin/bpo/caixa-administrativo` | admin `caixa_administrativo` (grupo "BPO" no catálogo e no menu, desde 03/12/2026; antes ficava em Consultoria) | `BpoCaixaAdministrativo.jsx` |
| Contas a pagar BPO (admin) | `/admin/bpo/contas-pagar` | admin `bpo_contas_pagar` | `BpoContasPagar.jsx` → `PainelContasPagarBpo` com `ehAdmin`. Escolhe a **rede e depois a empresa** (ou "Todas as empresas da rede"); só busca no ERP depois da empresa. Rede com uma empresa já vem escolhida; o link do lembrete de Recorrentes abre em "Todas" |
| Contas a receber BPO (admin) | `/admin/bpo/contas-receber` | admin `bpo_contas_receber` | `BpoContasReceber.jsx` → `PainelContasReceberBpo` |
| Outras contas (admin) | `/admin/bpo/outras-contas` | admin `outras_contas` | `AdminOutrasContas.jsx` |
| Contas a pagar BPO (cliente) | `/cliente/{webposto,autosystem}/bpo/contas-pagar` | cliente `bpo_contas_pagar` (autorizar exige também `bpo_contas_pagar_autorizar`) | `ClienteBpoContasPagar.jsx` |
| Contas a receber BPO (cliente) | `/cliente/{webposto,autosystem}/bpo/contas-receber` | cliente `bpo_contas_receber` | `ClienteBpoContasReceber.jsx` |
| Outras contas (cliente) | `/cliente/webposto/bpo/outras-contas` | cliente `outras_contas` | **Só Webposto**: não existe rota `/cliente/autosystem/bpo/outras-contas` em `App.jsx` |
| Fechamento de caixa (cliente) | `/cliente/{webposto,autosystem}/fechamento-caixa` | cliente `fechamento_caixa` | `ClienteFechamentoCaixa.jsx`; `/conferencia-recebimentos` redireciona para cá |
| Sangrias (cliente) | `/cliente/{webposto,autosystem}/sangrias` | cliente `sangrias` **ou** `sangrias_consultar` | `cliente/*/ClienteSangrias.jsx` |
| Serviços BPO (cliente) | `/cliente/*/bpo` | — | **Descontinuado (1.27.0)**: `<Navigate>` para o dashboard (comentário em `App.jsx`) |

---

### 4.1 Conciliação bancária (OFX / extratos) — **removida da UI**

**Status: não disponível na interface (removida).** O commit `f4d4c23` ("refactor(bpo): remove a Conciliação Bancária do BPO") apagou `BpoConciliacaoBancaria.jsx` e `BpoValidacaoOfx.jsx`, as rotas `/admin/bpo/conciliacao-bancaria` e `/admin/bpo/validacao-ofx` e a permissão `conciliacao_bancaria`; "mantém ... os serviços de dados bancários/OFX intactos". Hoje **nenhum** `.jsx` importa `extratosBancariosService` nem `ofxCorrelacaoService` (grep sem resultados) — são serviços órfãos.

O que os serviços ainda definem (regras latentes, sem tela):

- **Extratos (`src/services/extratosBancariosService.js`)**
  - `listarPorPeriodo`: extrato aparece se o período dele **intersecta** o filtro (`data_inicial <= dataFinal` e `data_final >= dataInicial`).
  - `upload`: obrigatórios `file`, `cliente_id`, `chave_api_id` (logo, só Webposto), `data_inicial`, `data_final`. Arquivo vai ao bucket `extratos-bancarios` em `{chave_api_id}/{cliente_id}/{timestamp}-{nome_sanitizado}`; se o insert falhar, remove o arquivo (rollback).
  - `extrairSaldoFinal` / `varrerLinhasSaldo` / `parseValorSicoob`: lê `.xlsx/.xls/.csv/.txt`; prioridade 1 = **última** linha com "SALDO DO DIA" (padrão Sicoob); prioridade 2 = "SALDO FINAL / DO PERIODO / DO EXTRATO" (de baixo para cima). Valor lido da direita para a esquerda; sufixo `D` → negativo, `C` → positivo, parênteses → negativo.
- **Correlação OFX × sistema (`src/services/ofxCorrelacaoService.js` + migração `046_ofx_correlacao.sql`)**
  - **Não há critério automático de matching nem tolerância** no código atual: a correlação é **manual** (comentário da migração 046: "Correlações manuais entre transações de extrato OFX e lançamentos do sistema"). Cardinalidade N×M (ex.: 10 PIX do OFX ↔ 1 lançamento).
  - `criarCorrelacao` valida: `chaveApiId`, `clienteId`, `contaCodigo` obrigatórios; `tipo ∈ {credito, debito}`; itens em arrays; **ao menos um item** no total (a mensagem diz "ao menos um item em cada lado", mas o teste é `itensOfx.length === 0 && itensSistema.length === 0` — basta um lado ter item). Não valida que Σ OFX = Σ sistema.
  - Cada item guarda **snapshot** (valor, data, descrição, documento) para "detectar alterações posteriores" (comentário da 046). Identificadores: `fitid` (OFX) e `movimento_codigo` (Quality).
  - RPCs `ofx_correlacoes_listar`, `ofx_correlacao_criar`, `ofx_correlacao_excluir` (SECURITY DEFINER na 046).
- **Banco Inter (`bancoInterService.js` + Edge `supabase/functions/inter-api`)** — **não é BPO de cliente**: comentário do serviço "conta da PRÓPRIA CCI (Financeiro interno). Não é usado por clientes". Usado por `components/financeiro/BancoInterPainel.jsx` e `pages/Boletos.jsx`.
  - Autorização (Edge `inter-api`, handler `Deno.serve`): só `cci_tipo === 'admin'`; admin N3 tem tudo; ações bancárias (`testar`, `saldo`, `sincronizar_extrato`, `salvar_config`) exigem permissão `banco_inter`; ações de cobrança (`status`, `sincronizar_cobrancas`, `emitir_cobranca`, `pdf_cobranca`, `cancelar_cobranca` — `ACOES_COBRANCA`) aceitam `contas_receber` **ou** `banco_inter`.
  - Pré-condições: conta configurada (`cci_inter_conta`) e `tem_segredos` (client secret + certificado + chave) — senão erro 400.
  - Extrato é copiado para `cci_inter_extrato` (`sincronizarExtrato`) e lido via RLS (`listarExtrato`, limite 10.000). Boletos em `cci_inter_cobranca` (`listarBoletos`, limite 5.000).
  - Observação: as rotas `/admin/financeiro/banco-inter` e `/admin/boletos` são guardadas por `contas_pagar` no `App.jsx`, enquanto a Edge exige `banco_inter`/`contas_receber` → um admin com só `contas_pagar` abre a tela mas recebe 403 nas ações (inferência a partir das duas regras).

---

### 4.2 Conciliação de caixas (página `BpoConciliacaoCaixas`)

**Objetivo:** dar à CCI, por empresa e período, o relatório geral dos caixas (vendas × recebimentos × sobras/faltas × alterações × sangrias), além de abas de apoio.

**Histórico / descontinuação:** a antiga aba "Conciliação de caixas" com "Marcar como concluído" (que liberava o dia no "Serviços BPO" do cliente) foi **descontinuada na 1.27.0**; "o Relatório geral substitui" (cabeçalho de `BpoConciliacaoCaixas.jsx` e de `utils/relatorioGeralCaixas.js`). A tabela que guardava essa marcação foi apagada: `240_drop_bpo_conciliacoes_caixas.sql` (`drop table if exists public.bpo_conciliacoes_caixas`). **Não existe mais status "concluído" de conciliação de caixa.**

**Empresas elegíveis** (`BpoConciliacaoCaixas`, `useEffect` inicial): Webposto com `usa_webposto && chave_api_id && empresa_codigo`, ou Autosystem com `as_rede_id && empresa_codigo != null`; chaves inativas (`ativo === false`) ficam fora.

#### 4.2.1 Relatório geral (`relatorioGeralCaixasService.carregarRelatorio` → `utils/relatorioGeralCaixas.modeloWebposto` / `modeloAutosystem`)

Fluxo: escolhe rede/empresa + período → busca dados do ERP → monta o modelo puro; alterações e sangrias carregam à parte (`carregarAlteracoes`, `carregarSangrias`), "porque a auditoria demora mais".

**Webposto (`modeloWebposto`)**
- Vendas: por `VENDA_ITEM` das vendas não canceladas (`cancelada !== 'S'`); valor do item = `totalVenda + totalAcrescimo`; categoria por `classificarItem` (combustível / automotivos / conveniência / outros). Acréscimo e desconto atribuídos a **quem vendeu** (`venda.funcionarioCodigo`).
- Recebimentos: caixa **fechado** com `CAIXA_APRESENTADO` → usa apurado × apresentado por forma (15 formas em `FORMAS_APRESENTADO`); caixa **aberto** → forma original da venda (`VENDA_FORMA_PAGAMENTO`, só apurado). `CAIXA_APRESENTADO` é refiltrado por empresa porque "A API ignora empresaCodigo".
- Avisos: falha nos caixas individuais / vales gera aviso explícito (o relatório não "parece completo" quando não está).

**Fórmula de sobra/falta — Webposto (por caixa fechado com apresentado):**
```
dif_caixa = Σ_formas (forma.Apresentado − forma.Apurado)        // 15 formas de FORMAS_APRESENTADO
lancar(func, v):  se v >  0,005 → func.sobra += v
                  se v < −0,005 → func.falta += −v                // CENTAVO = 0.005

1) Caixa com vales de sobra/falta (VALE_FUNCIONARIO) — caixa CONSOLIDADO:
     para cada vale do caixa:
        sinal = +1 se origem ~ /sobra de caixa/i ; −1 se ~ /falta de caixa/i ; senão ignora (vale comum)
        dif   = sinal × |valor|
        lancar(vale.funcionarioCodigo, dif)
     (não distribui dif_caixa — "sem contar duas vezes")
2) Senão (não consolidado):
     para cada linha de V1/CAIXAS?individual=true do caixa: lancar(funcionarioCodigo, diferenca)
     resto = dif_caixa − Σ diferenca_individuais
     se |resto| > 0,02 (MEIO_TOLERANCIA) → lancar(caixa.funcionarioCodigo /*responsável*/, resto) e caixasSemDetalhe += 1
Totais: sobras = Σ func.sobra ; faltas = Σ func.falta     (sobra de um NÃO compensa falta de outro)
```
(Fonte: `difPorVale`, `difPorFuncionario`, bloco `apresentados.forEach` em `modeloWebposto`.)

**Autosystem (`modeloAutosystem` + `carregarRelatorio`)**
- Contas de sobra/falta = contas da rede categorizadas `sobra_caixa` ou `falta_caixa`; entram como `contas_creditar_extras` nos recebimentos e são **excluídas** de "Outras entradas" (`carregarRelatorio`).
- Fórmula de sobra/falta — Autosystem:
  - `contasSeparadas` = a rede tem as duas categorias (`sobra_caixa` e `falta_caixa`).
  - Lançamento é de sobra/falta se a conta creditada **ou** debitada é `sobra_caixa`/`falta_caixa`.
  - Quem recebe: contas separadas e `pessoa_id` presente → a pessoa do lançamento; senão o **responsável** do PDV/turno (`responsavel_pessoa_id`/`responsavel_nome`); sem responsável → quem lançou (`usuario_*`).
  - É sobra? contas separadas → pela **categoria da conta** (creditada se for S/F, senão a debitada) `=== 'sobra_caixa'`; conta única → pelo **lado**: creditada na conta S/F = sobra, debitada = falta.
  - `sobra += |valor|` ou `falta += |valor|`.
- Acréscimo/desconto: `valor_desconto > 0` = acréscimo, `< 0` = desconto; devolução inverte o sinal (`orig = devolucao ? −vd : vd`).

#### 4.2.2 VERIFICAÇÃO — "Webposto: caixa consolidado zera a diferença e lança a sobra/falta em VALE_FUNCIONARIO"

**Veredito: CONFIRMADA pelo código (como comportamento do Webposto que o app consome), com uma ressalva de cobertura.**

- `src/services/qualityApiService.js`, função `buscarValesFuncionario`: comentário "Ao CONSOLIDAR o caixa, o Webposto zera a diferença do fechamento e lança a sobra/falta de cada funcionário aqui: origem 'Falta de Caixa' | 'Sobra de Caixa', valor sempre positivo, com caixaCodigo e funcionarioCodigo. Outras origens são vales comuns". Busca o endpoint `VALE_FUNCIONARIO` e refiltra por empresa.
- `src/services/relatorioGeralCaixasService.js`, `carregarRelatorio`: "Caixa consolidado: a sobra/falta de cada funcionário vira vale (o fechamento fica zerado)".
- `src/utils/relatorioGeralCaixas.js`, `difPorVale` + `modeloWebposto`: quando o caixa tem vales de sobra/falta, **os vales mandam** e a diferença do fechamento não é distribuída. Aviso quando a busca de vales falha e existe caixa com `consolidado`.
- Teste: `src/utils/relatorioGeralCaixas.test.js` ("caixa consolidado: sobra e falta saem dos vales de funcionário" — fechamento com apurado = apresentado e vales 338,42 / 5,13 de falta e 0,51 de sobra; vale "Adiantamento" ignorado).
- Importante: o app **não zera nada** — o "zerar" é feito pelo Webposto; o app apenas lê o resultado.

**Ressalva (cobertura parcial):** só o **Relatório geral** (admin) usa `VALE_FUNCIONARIO`. Estas outras telas leem a diferença direto do fechamento e **não** consultam os vales:
- `fechamentoCaixaService.montarWebposto` (cliente, Fechamento de caixa): `diferencaCaixa = Σ CAIXA.diferenca` dos caixas do escopo.
- `conferenciaRecebimentosService` (Resumo de caixa): usa `CAIXA_APRESENTADO`.
→ Para um caixa consolidado, o Fechamento de caixa do cliente tende a mostrar diferença ≈ 0 ("Caixa batido") mesmo havendo sobra/falta lançada em vale (inferência a partir da regra acima; não testei com dados reais).

#### 4.2.3 Alterações em caixas (`alteracoesCaixasWebpostoService` / `utils/alteracoesCaixasAutosystem.js`; telas `BpoAlteracoesCaixas`, `AlteracoesCaixasWebposto`)

**Objetivo:** listar o que foi incluído/alterado/excluído nos caixas depois do movimento (auditoria).

**Webposto — `buscarAlteracoesCaixasWebposto`:**
1. Busca `V1/AUDITORIA` de `de` até `min(hoje, ate + 30 dias)` (`MAX_DIAS = 31`), filial = empresa, origem `RETAGUARDA`.
2. Achata eventos em itens; deduplica item idêntico no mesmo evento (`tabela|operacao|textoAuditado`).
3. `parsearTextoAuditado`: "Campo: valor" por linha; blocos `Antes:`/`Depois:`.
4. Remove o que é só "remessa de cartão" (`semRemessa`: etapa posterior ao fechamento; alteração que só mexeu na remessa some).
5. Cartão alterado sem caixa → `resolverCaixaCartoes`: autorização → `CARTAO` → `VENDA` → `CAIXA`; funcionário = o da **venda** (não o dono do caixa).
6. Funcionário: o do registro → o da venda (cartão) → o dono do caixa (visto em "Caixa Apresentado") → "Sem funcionário".
7. Remove tabelas `Caixa Apresentado` e `Caixa` (`TABELAS_OCULTAS`) e mantém só itens cujo **dia do turno** ∈ [de, ate].
- Filtro padrão de "tabela de caixa": `ehTabelaCaixa` = `/^caixa|^cart[ãa]o$|^cheque|^venda prazo$|^venda forma/i`.
- Operações: `INCLUIR` → Inclusão, `ALTERAR` → Alteração, `EXCLUIR` → Exclusão (`OPERACAO_WP` em `relatorioGeralCaixas.js`).

**Autosystem — `classificarBucket` (log `movto_flow`), linhas com o mesmo `pgd_when`:**
- D + I → **ALTERAÇÃO** manual; Uo + Un → **AJUSTE** automático; D só → **EXCLUSÃO**; I só → **INCLUSÃO**; caso degenerado → **INDETERMINADO**.
- Só contam mudanças nos 8 `CAMPOS_RELEVANTES` (data, vencto, motivo, forma de pagamento, pessoa, documento, observação, valor); metadados (`CAMPOS_META`) são ignorados.
- Relatório geral (`carregarAlteracoes`): exclui lançamentos em contas de sobra/falta; teto de 10.000 linhas (`LIMITE_LOG_AS`) → marca `incompleta`.
- No relatório, "só a mudança principal entra": campos secundários (`Bom Para`, `Valor Original do Cartão`, `Percentual de Comissão`, `Cartão Remessa`) ficam fora se houver outra mudança (`mudancasPrincipais`).

#### 4.2.4 Resumo de caixa / conferência de recebimentos (`components/conferencia/ResumoCaixa.jsx` + `conferenciaRecebimentosService.js`; migrações 206, 208, 209)

**Objetivo:** por empresa + dia, comparar o recebido no sistema por forma com o valor "Conferido" (portais/extratos) digitado.
- **Base do "Sistema"** (`webposto`): cartões/PIX por administradora (`CARTAO`); caixas fechados → `*Apurado` do `CAIXA_APRESENTADO` (dinheiro usa `dinheiroApresentado`); caixas abertos → `VENDA_FORMA_PAGAMENTO` sem administradora. (`autosystem`): soma por conta de recebimento; sobra/falta **não** é forma de recebimento; contas `cartao_pix` somam **tudo** que entrou no dia (`contas_debitar_todas`).
- **Cálculo** (`salvarConferencia`): `diferenca = conferido − sistema` por linha (arred. 2 casas); `total_diferenca = total_conferido − total_sistema`.
- **Status / transições:**
  - *Rascunho* (`cliente_conferencia_recebimentos_rascunho`, `salvarRascunho`, upsert por `cliente_id,data`).
  - *Confirmado* (`salvarConferencia` → insert em `cliente_conferencia_recebimentos`, `unique(cliente_id, data)`; duplicado → "Este dia já foi conferido por outro usuário"). Trigger `cci_conf_receb_autor` carimba `confirmado_por_id/em`. "Ao confirmar, fica travada e o rascunho some" (cabeçalho do `ResumoCaixa`).
  - *Reabrir* (`reabrirConferencia`): copia os valores conferidos de volta para rascunho e **apaga** a confirmação; só admin (RLS `conf_receb_del = cci_is_admin()`).
- Formas sem lançamento podem ser **adicionadas** (Sistema = 0); se depois o sistema tiver lançamento, casa pela chave (`listarFormasRecebimento`).
- **RLS (206/208):** leitura exige `conferencia_recebimentos` ou `conferencia_recebimentos_consultar`; gravação `conferencia_recebimentos`. Essas chaves **não estão** em `PERMISSOES_CLIENTE` hoje → na prática só admin (via `cci_tem_permissao`) usa (inferência). A tela hoje só existe como aba admin.
- Divergência de documentação: a migração 209 descreve `ocorrencias` como `[{chave, rotulo, descricao}]` ("o que houve"), mas `salvarRascunho` grava em `ocorrencias` as **formas adicionadas** `[{chave, rotulo, tipo}]`, e `salvarConferencia` não grava a coluna `ocorrencias` (marca `adicionada: true` dentro de `itens`).

#### 4.2.5 Fechamento de caixa do cliente (`ClienteFechamentoCaixa.jsx` + `fechamentoCaixaService.js`)

**Objetivo:** fechamento geral de um dia (ou turno) para o cliente: vendas × formas de recebimento, acréscimos/descontos, canceladas (Webposto) / devoluções (Autosystem), aferições. Só consulta; nada é gravado.
- Fluxo: `carregar(cliente, data, tipo)` busca o bruto do dia; `montar(bruto, turno)` recalcula ao trocar de turno sem nova busca.
- **Webposto (`montarWebposto`):**
  - Turnos = caixas ordenados por abertura. Por turno: venda pertence ao caixa da venda; cartão lançado à mão (sem venda) só aparece no dia todo (aviso).
  - Recebimentos: cartões por administradora; caixas fechados pelo `*Apurado` (dinheiro = `dinheiroApresentado`); caixas abertos pelas formas da venda.
  - `diferencaCaixa = Σ CAIXA.diferenca` (comentário: "apresentado − apurado de cada caixa = sobra (+) / falta (−)").
  - `apuradoCaixa = Σ CAIXA.apurado` dos fechados; `fundoCaixa = Σ fundoCxDebApurado`; `ajuste_dinheiro = apuradoCaixa − vendas − fundoCaixa`; `totalEntradas = totalVendas + fundo + ajuste`.
  - Aferições: `ABASTECIMENTO.afericao === true`; por turno pela janela abertura–fechamento.
  - Aviso se há caixa aberto ("valores podem mudar").
- **Autosystem (`montarAutosystem`):** vendas sempre do dia todo (aviso quando filtra turno); recebimentos por conta e por turno; `diferencaCaixa = sobra − falta` (contas `sobra_caixa` creditadas/debitadas e `falta_caixa`); devoluções pelos itens `devolucao`; aferições só em litros (`valor: 0`).
- **Formas de recebimento por categoria** (`agruparFormas`, `CATEGORIAS_FORMA`): Dinheiro · Cartões e PIX · A prazo · Cheques · Outras formas, pelo `tipo` de cada forma (tipo desconhecido → Outras). Tocar na categoria abre um modal com as formas dela e o % de cada uma dentro da categoria.
- **A prazo por cliente** (`prazoPorCliente`; aparece no modal da categoria "A prazo"). Webposto: `TITULO_RECEBER` com `dataMovimento` = dia (`convertido: null`, inclui os já faturados), agrupado por `clienteCodigo`/`nomeCliente`; por turno usa `caixaCodigo` do título ou o caixa da venda (`vendaCodigo`) — título sem nenhum dos dois só entra no dia todo (com aviso). **Não verificado com dados reais** se o TITULO_RECEBER traz `caixaCodigo`/`vendaCodigo`. Autosystem: recebimentos de conta `a_prazo`, agrupados por `movto.pessoa` (`pessoa_id`/`pessoa_nome`). O que faltar para o total da categoria aparece como "Sem cliente identificado".
- **Sobras e faltas por funcionário** (`sobrasFaltas` do `montar`; seção própria na tela). Uma sobra não compensa a falta de outro funcionário; saldo = Σ sobras − Σ faltas.
  - Webposto: só caixas **fechados** do escopo (dia/turno). Caixa com vales `Sobra/Falta de Caixa` (consolidado) → os vales (`difPorVale`); senão caixas individuais (`difPorFuncionario`); o resto de `CAIXA.diferenca` que não fechar (> R$ 0,02) fica com quem abriu o caixa. Avisa se os caixas individuais ou os vales falharem. Mesma regra do Relatório geral (`utils/relatorioGeralCaixas.js`), mas a base do resto é `CAIXA.diferenca` (no Relatório é apresentado − apurado das formas).
  - Autosystem: os mesmos lançamentos que já formavam `sobra`/`falta` da tela; a pessoa é, como no Relatório geral, a do lançamento quando a rede tem contas **separadas** de sobra e falta, senão o **responsável** do PDV/turno, senão quem lançou.
- Inconsistência de rótulo: a UI mostra a legenda "recebido − (vendas + outras entradas)" para Webposto (`ClienteFechamentoCaixa.jsx`), mas o valor exibido é `Σ CAIXA.diferenca` (o comentário da mesma linha diz "apresentado − apurado").

#### 4.2.6 Análise de cartões (aba BPO — `BpoAnaliseCartoes.jsx`)

- **Só Webposto** (comentário "Análise de cartões — Webposto").
- **Contradição código × comentário:** o comentário diz "Mostra apenas vendas cujo total de formas de pagamento NÃO bate com o valor da venda, e ao menos uma forma é cartão/PIX", mas o filtro efetivo é `if (combustiveisDistintos.size <= 1) return;` — lista vendas não canceladas com **mais de um combustível distinto**, com as formas e itens (hora real do abastecimento via `ABASTECIMENTO.vendaItemCodigo`). O resumo grava `comMultiCombustivel`. Não há cálculo de divergência de valor no trecho analisado.

#### 4.2.7 Diagnosticar cartões (`BpoDiagnosticarCartoes.jsx` + `utils/conciliacaoCartoes.js` + `utils/layoutsCartoes.js`)

**Objetivo:** conciliar arquivos de vendas de cartão (Equals ou relatório da adquirente) com as transações de cartão do sistema.
- **Layouts:** embutidos (`LAYOUTS`) ou modelos salvos (`bpo_layout_arquivo_cartao`, migração 204; `layoutsArquivoCartaoService`). Modelo guarda o mapeamento **pelo nome da coluna**; é reconhecido automaticamente pelo cabeçalho (`pontuarModelo`: todas as colunas mapeadas precisam existir; desempate por semelhança). Nome do modelo único, 2–80 caracteres. Adquirente fixa ou vinda de coluna (Equals).
- **Matching (`conciliarCartoes`) — ordem e critérios (sem tolerância de valor: compara `valor.toFixed(2)`):**
  1. **Conciliadas**: mesma adquirente + mesma autorização + mesmo valor (2 casas); bandeira e modalidade **compatíveis** (vazio de um lado = compatível).
  2. **Provável "Adquirente diferente"**: autorização + valor iguais, bandeira/modalidade compatíveis, adquirente diferente (inclui adquirentes sem arquivo).
  3. **Prováveis na mesma adquirente** (`PADROES_PROVAVEL`, nesta ordem): valor diferente (autorização igual); autorização diferente (valor igual); bandeira diferente; tipo (modalidade) diferente; bandeira e tipo diferentes.
  4. Sobras: `soEquals` (só no arquivo), `soSistema` (só no sistema, adquirente coberta por arquivo), `naoConferidas` (adquirente sem arquivo e sem par).
- **Parametrização das administradoras:** Webposto → `cliente_administradoras` ganha `adquirente`, `bandeira`, `modalidade` (migração 203) a partir do catálogo `bpo_cartao_catalogo` (178/179: tipos `adquirente`, `bandeira`, `modalidade`; `unique(tipo, nome)`; RLS admin-only). `clienteAdministradorasService.sincronizarComQuality`: cria novas (frota=false), atualiza descrição, **nunca apaga** (preserva marcação). Flag `frota` marca cartão frota.
- Catálogo (`bpoCartaoCatalogoService.adicionarCatalogoCartao`): nome obrigatório, tipo restrito, nome duplicado → "Esse nome já existe".

#### 4.2.8 Análise de cartões da Consultoria (`analiseCartoesService.js` + `utils/analiseCartoes.js`, página `ConsultoriaAnaliseCartoes.jsx`)

(Listado aqui porque o escopo pediu `analiseCartoesService`; a página é da Consultoria, não da aba BPO.)
- Fórmulas (`utils/analiseCartoes.js`):
  - `taxaEfetiva = 100 × taxa ÷ (taxa + líquido)` (o que a adquirente realmente descontou).
  - `taxaCadastrada = 100 × Σ(valor × taxaPercentual/100) ÷ Σ valor`.
  - `acimaCadastrada` se `taxaEfetiva − taxaCadastrada > 0,1 p.p.` (`TOLERANCIA_TAXA_PP = 0.1`).
  - `margemBruta = vendido − custo`; `margemLiquida = margemBruta − taxaVendas`; `consumo (combustível) = 100 × taxa ÷ margem`.
  - Webposto: baixas = `CARTAO_REMESSA` (valorRemessa, taxasDespesas, valorLiquido); taxa das vendas = efetiva da administradora no período, ou a cadastrada se não houve baixa (aviso).
  - Autosystem: exige contas `cartao_pix` na rede (senão erro "Classifique as contas em Parâmetros"); taxa já rateada pela Edge `autosystem-cartoes-baixas`; "ajuste" (conta que não é banco nem taxa) mostrado à parte.

#### 4.2.8a Painel de cartões da Consultoria (aba "Painel" de `ConsultoriaAnaliseCartoes.jsx`; `components/cartoes/PainelCartoes.jsx`, `cartoesPainelService.js`, `utils/cartoesPainel.js`; migration 259)

- **Acesso:** mesma página (`/admin/consultoria/analise-cartoes`, nível 3). A análise antiga virou a aba "Margem por cartão" (sem mudança de regra).
- **Taxa efetiva do painel = taxa ÷ bruto** (decisão de 09/12/2026). Difere da aba Margem (`taxa ÷ (taxa + líquido)`) quando há ajuste/acréscimo na baixa.
- **Em atraso / Recebíveis hoje / Em aberto** (ao vivo): títulos de cartão **não baixados**, pelo vencimento — atraso = vencidos nos últimos **90 dias** (`DIAS_VENCIDOS`; há empresa que nunca baixou cartão), hoje = vencem hoje, em aberto = vencem depois de hoje (até 400 dias).
  - Webposto: `CARTAO` com `apenasPendente` e `dataFiltro=VENCIMENTO`, por empresa; autorização/NSU no detalhe.
  - Autosystem: Edge `autosystem-cartoes-abertos` — movto que **debita** conta `cartao_pix` com `child = 0` (mesmo critério de Contas a receber), já somado no servidor; autorização = `movto.documento`; detalhe só dos vencidos (até 3.000).
  - ⚠️ Não verificado: se baixa **parcial** no Autosystem mantém `child = 0` (o título apareceria com o valor cheio).
- **Taxa média** (topo) = taxa ÷ bruto dos **liquidados do mês selecionado** (Ano/Mês das abas Liquidados/Gráfica).
- **Liquidados** vêm do banco (`cci_cartao_liquidado_dia`): Webposto = `CARTAO_REMESSA` pela **data de pagamento** (bruto = valorRemessa, taxa = taxasDespesas, líquido = valorLiquido, ajuste = acréscimos); Autosystem = baixas das contas `cartao_pix` (débito em banco = líquido, em conta "taxa" = taxa, outra = ajuste; bruto = líquido + taxa). Importação: meses que faltam dos 12 na 1ª abertura (blocos de até 3 meses, com progresso); mês corrente sempre reimporta os últimos 3 dias ao abrir; pg_cron 01:30 reimporta 45 dias das redes já importadas; botão "Reimportar mês".
- **Tipo** (Crédito, Débito, Carteira digital, PIX, Benefícios, Frota, Não classificado): modalidade cadastrada (`cliente_administradoras.modalidade`/`frota` no Webposto; `as_rede_conta_cartao.modalidade` no Autosystem); sem modalidade, deduzido do nome ("DEBITO", "CREDITO", "PIX"…). O painel lista os cartões sem modalidade. Não é gravado: reclassificar não exige reimportar.

#### 4.2.9 Sangrias (cliente + aba admin; `clienteSangriasService.js`; migrações 198, 205, 233; Edge `autosystem-sangrias-dia`)

**Objetivo:** o cliente conta o dinheiro das sangrias por funcionário/turno, confirma, registra retiradas antes do depósito e (opcional) cria tarefa de depósito.

**Fluxo (Webposto — `cliente/webposto/ClienteSangrias.jsx`):**
1. Data padrão = ontem; **não permite salvar hoje nem datas futuras** ("Não e permitido salvar sangrias do dia de hoje ou futuros").
2. Se já existe fechamento do dia → tela travada (`travado = !!fechamento`).
3. Exige integração Webposto e **ao menos uma conta habilitada para Sangrias** (`clienteContasBancariasService.listarParaSangria`); senão erro orientando o admin.
4. Apurado por funcionário + caixa (turno) = soma de todos os meios do `SANGRIA_CAIXA` (`dinheiro, cheque, cartao, nota, cartaFrete, emprestimo, despesa, chequePre, vale, transferencia`), considerando só sangrias em contas habilitadas **ou sem conta** (sem conta = lançada depois na retaguarda; entra).
5. Usuário digita o apresentado de cada linha; pode adicionar linha manual.
6. Validações antes de confirmar: nome do responsável pela contagem; ciência marcada; retiradas (`utils/sangriasDeposito.erroRetiradas`): cada retirada com descrição, valor > 0, funcionário (se houver mais de um) e **arquivo/foto obrigatório**; Σ retiradas ≤ total apresentado. Sem dinheiro contado → retiradas ignoradas.
- **Autosystem:** Edge `autosystem-sangrias-dia` lista `movto` com `motivo_config.chave = 'SANGRIA'` do dia/empresa; o front agrega por pessoa. Autoriza a rede via `obterRede(supabase, redeId, req)`.

**Fórmulas (`salvarFechamento`):**
```
total_apurado     = Σ dinheiroApurado
total_apresentado = Σ dinheiroApresentado
total_diferenca   = total_apresentado − total_apurado          (por linha: apresentado − apurado)
total_retiradas   = Σ retiradas.valor
valor_deposito    = round(total_apresentado − total_retiradas, 2)
```
No relatório geral (`modeloSangrias`): por funcionário `aDepositar = apresentado − retiradas dele`; retiradas antigas sem funcionário viram linha "Retiradas sem funcionário informado" com `aDepositar = −retiradas`; dias sem confirmação mostram só o apurado atual do sistema.

**Tarefa de depósito (`cci_sangria_criar_tarefa_deposito`, migração 198):** exige `sangrias_tarefa_deposito`; fechamento visível; uma tarefa por fechamento; `valor_deposito > 0`; responsável precisa ser usuário cliente ativo da rede, com `tarefas` e acesso à empresa (`cci_sangria_responsaveis`). Tarefa: prioridade alta, **vence no próximo dia útil seg–sex às 12:00 (Brasília)**, `exige_evidencia = true`, documento "Comprovante de depósito". Observação: a regra de dia útil aqui **ignora feriados** (só fim de semana) — tanto no SQL quanto em `proximoDiaUtilTexto`.

**Status / transições:**
- *Aberto* (sem linha) → *Confirmado/travado* (insert em `cliente_sangrias_fechamento`).
- *Confirmado* → *Reaberto* (`cci_sangria_reabrir`, migração 233): **só admin**; motivo ≥ 5 caracteres (≤ 1000); grava snapshot completo em `cliente_sangrias_reabertura` e **apaga** o fechamento (cliente conta de novo). Tarefa de depósito: `a_fazer`/`em_andamento` → `cancelada` (com comentário no log); outro status → mantida (`tarefa_acao = 'mantida'`). Histórico visível ao admin e a quem tem `sangrias`/`sangrias_consultar`; só a RPC grava.
- **Permissões (migração 205):** ler = `sangrias` ou `sangrias_consultar`; inserir/alterar/excluir = `sangrias`. Comprovantes em bucket privado `sangrias-retiradas` (`{cliente_id}/{data}/{uuid}.ext`, 15 MB, imagens/PDF), visíveis a quem vê a empresa.

#### 4.2.10 Caixa Administrativo (`BpoCaixaAdministrativo.jsx`)

- **Objetivo:** extrato das contas "caixa" (administrativas) da rede. Desde 03/12/2026 (1.34.1): filtros **rede, empresa (opcional) e período**; um bloco por (empresa, conta caixa) com a tabela **Data · Histórico · Conta (plano gerencial) · Entrada · Saída · Saldo**, começando pela linha "Saldo anterior" e fechando com o total do período. Saíram os KPIs, o "Saldo por caixa", a busca/filtro de tipo e a árvore.
- **Implementado só para Webposto.** Autosystem: "Caixa Administrativo para redes Autosystem ainda não está disponível." (função `carregar`) → **não implementado**.
- Validações: rede com empresas; período informado; `dataInicial ≤ dataFinal`. Com empresa escolhida, só ela é consultada na API.
- Dados: `MOVIMENTO_CONTA` por empresa; só contas classificadas `tipo = 'caixa'` e ativas (`TIPOS_PARA_CAIXA_ADMIN = ['caixa']` em `clienteContasBancariasService`).
- **Filtro "Contas caixa" (04/12/2026):** multisseleção das contas caixa da rede, carregada ao escolher a rede (classificação de Cadastros > Clientes + catálogo `CONTA` da Quality, que dá a empresa e o nome da conta). Com empresa escolhida, só as contas dela. Nada marcado = todas; marcar todas volta a "todas". **Entra na busca:** o "Carregar" consulta `MOVIMENTO_CONTA` só das contas escolhidas (`contaCodigo`, uma chamada por conta e empresa — a API não aceita várias numa chamada; conta da empresa que a Quality informa no `CONTA`) e trocar as contas pede novo "Carregar". Empresa sem conta caixa escolhida nem é consultada. A barra de filtros fica fixa abaixo do header, com vidro líquido.
- **Sangria por sangria (04/12/2026, `utils/caixaAdministrativo.detalharSangrias`):** o movimento de transferência de sangria do turno (`tipoDocumentoOrigem = 'TRANSFERENCIA_SANGRIA'`, `documentoOrigemCodigo` = `caixaCodigo`) vira uma linha por sangria de `SANGRIA_CAIXA` do mesmo caixa, com o valor em `dinheiro`, em ordem de data/hora (hora, funcionário, COO e observação abaixo do histórico). No lado destino (crédito) usa só as sangrias com `contaCodigo` = conta do movimento; no lado origem (débito no caixa do PDV), todas as do caixa. Caixa com **várias transferências para a mesma conta** (ex.: sangria incluída depois) → as sangrias são repartidas pela combinação que bate centavo a centavo (busca exaustiva até 16 sangrias). Sem combinação exata → fica a linha do total, com aviso "Sangrias do caixa somam X". O saldo da API, quando vem, fica só na última sangria do grupo. Sangrias buscadas até `dataFinal + 1` (caixa que passa da meia-noite). Conferido na Dona Rosa II, de 23/11 a 03/12/2026: 41 de 41 transferências abertas, total do período igual.
- **Conciliação entradas × saídas (04/12/2026, migration 252, aplicada em 04/12/2026):** coluna **Conciliado** (entre Data e Histórico) com checkbox. O usuário marca entradas e saídas de **uma** conta caixa (marcar em outra conta recomeça a seleção); a barra flutuante mostra Entradas, Saídas e o **Saldo conciliado** = entradas marcadas − saídas marcadas, e o botão **Conciliar valores** (exige ≥1 entrada e ≥1 saída; diferença ≠ 0 é permitida e fica registrada, destacada em âmbar). Lançamento conciliado mostra ✓ verde no lugar do checkbox e não pode ser marcado de novo (único por rede). Clicar numa linha conciliada **destaca em amarelo** todas as linhas daquela conciliação (clicar de novo tira o destaque); o modal abre pelo **ícone de relatório** ao lado do valor de cada saída conciliada (ou pelo ✓ da coluna Conciliado) e mostra, numa **saída**, todas as entradas dela (e outras saídas da mesma conciliação); numa **entrada**, a(s) saída(s). Cada conta é um card com altura da janela: só as linhas rolam, cabeçalho das colunas e "Total do período" ficam fixos. Itens gravados com data/valor/descrição do momento (aparecem mesmo fora do período). **Desfazer conciliação** (com confirmação) apaga a conciliação inteira. Cabeçalho de cada conta: entradas conciliadas × a conciliar no período. Chave do lançamento: `m:<movimentoContaCodigo>` ou `m:<mov>:s:<sangriaCodigo>` (sangria aberta). Acesso: admin que vê a rede.
- **Filtro "Mostrar: Todos | Não conciliados" (14/12/2026, só no Extrato, `utils/caixaAdministrativo.filtrarNaoConciliados`):** esconde os lançamentos conciliados (e os dias que ficam vazios), sem recarregar; vale no admin e no portal do cliente. Os totais do dia e do período passam a somar só o que falta conciliar; a coluna Saldo continua sendo o saldo real da conta após cada lançamento, e "Saldo anterior"/saldos dos totais somem. Turno conciliado em parte continua na lista e soma só as sangrias que faltam. Conta sem pendência mostra "Tudo conciliado".
- **Relatório "Conciliações por depósito" (08/12/2026, 1.39.0, `utils/caixaAdministrativo.agruparConciliacoesPorDeposito`):** seletor **Extrato | Conciliações por depósito** acima dos quadros (depois do "Carregar"). Um quadro por (empresa, conta caixa), respeitando os filtros de empresa e de contas; cada conciliação entra no **dia do depósito** = data da sua saída (com várias saídas, a da **última**), e só as de depósito dentro do período. Linha do depósito em destaque âmbar (descrição, quem conciliou e quando, observação) e, logo abaixo, as **entradas** que serviram de base (data, descrição, valor — inclusive as de antes do período), com "Soma das entradas" e **diferença** em âmbar quando ≠ 0; "Total do dia" (entradas × depósitos) e "Total do período". Só leitura (desfazer continua no detalhe da aba Extrato). Usa só os itens gravados na conciliação — nenhuma chamada nova à API. Seletor **Sangrias: Por sangria | Agrupadas por turno** (ao lado de Extrato/Conciliações, vale para as duas visões). **Extrato** (`agruparLinhasPorTurno`): no modo turno, as sangrias abertas da mesma transferência viram uma linha (soma, saldo da última, "Turno · N sangrias · funcionários"); **conciliar nesse modo grava o turno como UM item** com `item_chave` = `m:<movimento>` (`chaveTurno`, `sangria_codigo` nulo, descrição "… · N sangrias"); no modo por sangria grava cada sangria (`m:<mov>:s:<sangria>`). As duas visões reconhecem as duas granularidades: sangria cujo turno foi conciliado aparece conciliada; turno com todas as sangrias conciliadas aparece conciliado; turno com só parte delas mostra "feitas/total" e não pode ser marcado (concilie o resto por sangria). Trocar o modo limpa a seleção. **Relatório** (`agruparEntradasPorTurno`): no modo turno, as sangrias da mesma transferência somam numa linha (descrição sem " · hora · funcionário"); turno conciliado inteiro já é uma linha nos dois modos. Entradas que não são sangria seguem uma por linha.
- **Cálculos (1.34.1):** crédito se `tipo ∈ {Crédito, Credito, C}`; valor = |valor|. Lançamentos **separados por dia** (datas em ordem; cada dia com cabeçalho e linha "Total do dia": entradas, saídas e saldo no fim do dia) e, dentro do dia, em **ordem de lançamento** (código `movimentoContaCodigo` crescente; sem código, ordem da API). Mesma regra da Composição do saldo do Fluxo de Caixa: **saldo final** = saldo da API (`mostraSaldo`) no último movimento do período que o traz (+ os lançamentos posteriores a ele); **saldo anterior** = saldo final − (entradas − saídas); **saldo composto** de cada linha = saldo anterior + Σ(entradas − saídas) até a linha. O saldo por movimento da API não é usado linha a linha (é retro-datado). Sem saldo da API na conta → saldo anterior 0, sinalizado na tela.
- Permissão: admin `caixa_administrativo`.
- **Portal do cliente (09/12/2026, migration 260):** a mesma tela em `/cliente/webposto/caixa-administrativo` (menu BPO › Caixa Administrativo, só Webposto) para o usuário cliente com a permissão **`caixa_administrativo`** (grupo Operacional). Rede fixa = a do login (sem seletor); empresas = as liberadas para o usuário (`empresas_permitidas`). O cliente vê as conciliações da CCI e as dele, **concilia** normalmente e **só desfaz as feitas por clientes** — nas da CCI aparece "Conciliada pela CCI — só a CCI pode desfazer". Garantido pela RLS (`criado_por_tipo`); o serviço avisa quando o desfazer é recusado. Lançamento já conciliado pela CCI não pode ser conciliado de novo pelo cliente (único por rede).

---

### 4.3 Contas a pagar BPO (`bpoContasPagarService.js`, `components/bpo/PainelContasPagarBpo.jsx`; migrações 214, 215, 216, 244, 245)

**Objetivo:** agenda de pagamentos do cliente com base nos títulos em aberto que a CCI lança no ERP, e acompanhamento da inclusão no banco e da autorização pelo cliente.

**Origem dos títulos (`buscarTitulosErp`):** Webposto = `TITULO_PAGAR` pendente (`apenasPendente: true`), com nome do fornecedor e plano de contas gerencial; Autosystem = Edge `autosystem-contas-pagar` (em aberto). Normalização comum (`normalizarWebposto`/`normalizarAutosystem`); `titulo_chave` = `tituloPagarCodigo` (Webposto) ou `movto.grid` (Autosystem). Erros por empresa não derrubam as outras (`Promise.allSettled`).

**Vencimento efetivo (`utils/diasUteis.vencimentoEfetivoIso`):** vencimento em sábado/domingo/feriado nacional rola para o próximo dia útil. Feriados: fixos (01/01, 21/04, 01/05, 07/09, 12/10, 02/11, 15/11, 20/11, 25/12) + móveis (Carnaval seg/ter, Sexta-feira Santa, Corpus Christi, pela Páscoa). Não há feriados estaduais/municipais.

**Status do título — estados e gatilhos:**

| Estado | Como se representa | Gatilho de entrada | Quem |
|---|---|---|---|
| `a_incluir` ("A incluir no banco") | **sem linha** em `bpo_contas_pagar_status` | estado inicial; ou `desfazerInclusao` (DELETE) | CCI (só admin pode excluir — RLS `bpo_cp_status_del`) |
| `incluida` ("Aguardando autorização") | linha com `status='incluida'` | `marcarIncluidas` (upsert por `cliente_id,titulo_chave`) — guarda **foto** (valor, vencimento, fornecedor, documento), `data_pagamento`, `conta_pagamento`, observação ≤ 500; ou `definirAutorizacao(false)` (volta de autorizada) | Inserir: só admin (RLS `bpo_cp_status_ins`) |
| `autorizada` | `status='autorizada'` | `definirAutorizacao(true)` | Admin, ou cliente com `bpo_contas_pagar_autorizar` (RLS `bpo_cp_status_upd`); no cliente, sempre com confirmação na tela (`executar`) |
| Pago | — | o título **some do ERP** como pendente (comentário da 214) | — |

- Trigger `bpo_contas_pagar_status_carimbo` (versão final na 245): carimbos sempre do JWT; **cliente não-admin só consegue mudar `status`** — vencimento, valor, fornecedor, documento, observação, `data_pagamento`, `conta_pagamento` e dados de inclusão são restaurados ao valor antigo. Ao virar `autorizada` grava `autorizada_em/por_id`; ao sair, limpa.
- Na UI, o cliente só seleciona títulos que não estão `a_incluir` (`selecionavel`).
- **"Mudou no sistema"** (`lista` em `PainelContasPagarBpo`): `mudou = |st.valor − valor_atual| > 0,009` **ou** vencimento diferente do da foto. A CCI vê "Atualizar inclusão".
- Tempo real: `bpo_contas_pagar_status` e `bpo_contas_pagar_avulsos` estão no `supabase_realtime`; o ERP só é rebuscado no "Atualizar".

**Data de pagamento programada (migração 215):** `dia = data_pagamento || vencimentoEfetivo`. `programacao`: `antecipada` se `data_pagamento < vencimentoEfetivo`; `postergada` se maior. `vencida` na agenda = `dia < hoje`. Relação com o dia de pagamento (`relacaoComDia`): `vencimentoEfetivo < dia` → "vencida (paga depois)"; `>` → "antecipada"; igual mas vencimento original ≠ efetivo → "não útil" (não é vencida). Só a CCI altera (`reprogramarPagamento`; `null` volta ao vencimento).

**Dias de pagamento por empresa (migração 216, `listarDiasPagamento`/`salvarDiasPagamento`):** array 0..6 (0 = domingo); vazio = qualquer dia útil; CHECK `dias_pagamento <@ {0..6}`; só admin altera. Regras na UI:
- `ehDiaPagamento(d)` = dia útil **e** (sem lista ou dia da semana na lista).
- "Do dia" = próximo dia de pagamento a partir de hoje (`diaPagamentoAPartirDe`).
- **Ciclo** de um dia de pagamento `D`: `cicloAte = (próximo dia de pagamento após D) − 1 dia`; contas do ciclo = `a_incluir` com `vencimentoEfetivo ≤ cicloAte` (inclui vencidas fora do banco). Aviso à CCI quando há pendentes do ciclo (`pendentesCiclo`).
- "Montar pagamento do dia" (`ModalMontarDia`): modo "Ciclo do dia" ou "Escolher período"; ação `pagarNoDia` inclui os novos com `data_pagamento = dia` e reprograma os já incluídos.
- Resumo: "Próximos" = `dia > diaDoDia` e `≤ hoje + 7`.

**Conta bancária do pagamento (migração 245):** texto ≤ 120 (`limparConta`), escolhido entre as contas do cadastro do cliente (`listarContasBancariasCadastro`: Webposto = `cliente_contas_bancarias` ativas de tipo `bancaria`/`aplicacao`; Autosystem = `as_rede_conta_caixa_banco`). Só a CCI altera (trigger). No relatório, agrupa por conta; sem conta vai por último (`agruparPorConta`).

**Saldo da conta e conta favorita (migração 265, `bpo_cp_conta_banco`, por rede):** no campo de conta (incluir no banco, montar pagamento do dia, pagamento do proprietário) a CCI **informa o saldo** da conta escolhida (à mão; grava quando e quem). O sistema **não compõe saldo**: mostra só o valor informado, sem descontar os pagamentos (o antigo "Depois deste pagamento" / "Depois dos pagamentos do dia" foi removido em 21/12/2026). O saldo vale **só no dia em que foi informado** (`saldo_em` no dia local de hoje); de outro dia aparece com o aviso "Não é o saldo de hoje". **Em "Montar pagamento do dia", "Incluir no banco" e "Reprogramar" (data e conta do pagamento) a conta e o saldo de hoje dela são obrigatórios**: sem conta ou sem saldo de hoje o botão de gravar fica bloqueado (o campo do saldo já abre em branco). No incluir/reprogramar com títulos já em contas diferentes (todos com conta) dá para escolher "Manter a conta de cada título" — aí é obrigatório o saldo de hoje de **cada** uma dessas contas. Ao clicar no botão abre a **janela de confirmação** (`ModalConfirmarPagamento`: quantidade, total, data, conta e saldo de hoje de cada conta usada; no montar, quantas entram no banco e quantas só mudam de dia) e só grava no "Confirmar". O pagamento do proprietário (conta fora do sistema) continua com conta opcional. A **favorita** (1 por rede, só entre as contas do cadastro) já vem escolhida ao incluir no banco títulos sem conta, ao montar o pagamento do dia e num pagamento novo do proprietário; marca/desmarca no próprio campo. Na aba **Pagamento do dia**, cada conta mostra o saldo informado (com data/autor); a CCI informa/atualiza ali mesmo. No **relatório do WhatsApp**, cada conta com saldo informado ganha a linha "Saldo: R$ X (em dd/mm)". Só a CCI grava; o cliente só lê (vê o saldo quando informado).

**Contas fora do sistema / avulsos (migração 244, `salvarAvulso`, `TIPOS_AVULSO`):**
- `incluida_proprietario` — pagamento que o próprio proprietário agendou no banco; pode ter conta bancária.
- `dda_nao_pagar` — boleto que apareceu no DDA e **não** será pago; **motivo obrigatório** (CHECK `bpo_cp_avulso_motivo_dda`); conta bancária sempre `null`.
- Validações: fornecedor 1–200 caracteres; motivo ≤ 500; `dia_pagamento` obrigatório; valor numérico (default 0). Só admin cria/altera/exclui; quem vê a empresa lê.

**Relatório do dia / WhatsApp (`textoRelatorioWhatsapp`, `ModalRelatorioDia`):**
- Seções: (1) "Contas incluídas pela CCI para autorização" = títulos com status cujo `dia` = dia escolhido (`marcadasDia`), agrupados por conta bancária, cada um marcado "autorizada" ou "aguardando autorização"; (2) "Incluídas no banco pelo proprietário" (avulsos); (3) **Total do pagamento = Σ CCI + Σ proprietário** (os DDA **não** somam); (4) "Boletos no DDA que NÃO serão pagos" com motivo. Nome da empresa entre colchetes quando há várias empresas.

**Contas recorrentes (migração 256; `bpoContasRecorrentesService`, `hooks/useContasRecorrentes`, `utils/contasRecorrentes`, `components/bpo/ContasRecorrentesBpo.jsx`) — só CCI:**
- Lembretes para **lançar no sistema** do cliente as contas que se repetem. Cadastro por empresa: descrição (1–200), fornecedor (≤ 200), valor previsto (opcional, ≥ 0), recorrência **dias do mês** (29–31 caem no último dia em mês curto) | **dias da semana** (isodow 1=seg…7=dom) | **datas no ano** (`MM-DD`), **antecedência** 0–31 dias (padrão 3), observação ≤ 500, ativa/pausada, início. Mesma regra de datas das rotinas das Tarefas (`recorrenciaNoDia`; no banco `bpo_cp_recorrente_no_dia`).
- Ocorrência = (conta, data). Situação: **pendente** (sem linha em `bpo_cp_recorrente_lancamentos`; "atrasada" se a data < hoje) → **Lançado no sistema** (valor lançado e observação opcionais) ou **Não haverá** (motivo opcional); "Desfazer" volta a pendente. Depois de lançada a conta vira título no ERP e segue o fluxo normal (incluir no banco, autorizar). Conta pausada não gera ocorrência nova, mas as marcadas continuam aparecendo.
- **Onde aparece (só admin) — fica até alguém marcar:** lembrete = ocorrência **pendente** com `data − antecedência ≤ hoje` (inclui atrasadas, por até 180 dias — `DIAS_ATRASO_LEMBRAR`). (1) **Cabeçalho do admin, em qualquer página** (`LembreteRecorrentes`, ao lado do sino; roxo, vermelho se houver atrasada; só com a permissão `bpo_contas_pagar`): contador + lista por empresa; "Abrir" leva a `/admin/bpo/contas-pagar?rede=<tipo>:<id>&aba=recorrentes` (a página escolhe a rede e abre a aba). (2) **Topo do painel do Contas a pagar, em todas as abas** (bloco "Contas recorrentes para lançar no sistema"). (3) Aba **Recorrentes** (ocorrências do mês com navegação, atrasadas de meses anteriores no topo, cadastro; badge com os lembretes de hoje). Cadastro com prévia dos 4 próximos vencimentos e de quando o aviso começa; atalhos de antecedência (no dia, 1, 3, 5, 7, 10). **Agenda**: marcador ↻ no dia de pagamento (`vencimentoEfetivo`: fim de semana/feriado → próximo dia útil; roxo = a lançar, vermelho = atrasada, verde = todas lançadas) e seção do dia selecionado.
- **Sino:** job `bpo-cp-recorrentes-avisos` (a cada 30 min, a partir das 07:00 de Brasília) avisa uma vez por ocorrência (`bpo_cp_recorrente_avisos`) quando ela entra na janela [hoje, hoje + antecedência] e não foi marcada; destinatários = admins com `bpo_contas_pagar` (N3 sempre) que enxergam a empresa (escopo de redes do N1). Link `/admin/bpo/contas-pagar`; tipo `aviso` se vence hoje, senão `info`.
- RLS: só admin, nas empresas que enxerga (EXISTS em `clientes` passa pelo `clientes_sel`). O cliente não vê.

**Aba "Serviços" — NFS-e tomadas (migração 266; `nfseService`, `components/bpo/AbaServicosBpo.jsx`, Edge `nfse-sync`):**
- Fonte: **Distribuição DF-e da NFS-e Nacional** (ADN, `GET /contribuintes/DFe/{NSU}?cnpjConsulta=<CNPJ da empresa>`), com o **certificado A1 da raiz do CNPJ** (o mesmo da Manifestação, `nf_certificado`/Vault). Pelo manual v1.1 (03/11/2026) um certificado da mesma raiz consulta as filiais sem procuração; outra raiz exigiria procuração na Receita (não suportado). Municípios que não compartilham com o ADN não aparecem.
- Sincronização por empresa a partir do **último NSU** (`nfse_sync_empresa`). Pelo Swagger do ADN o NSU é **exclusive** (começa em 0 e pede sempre o último recebido) e vem em **lote** (`lote=true`); `cnpjConsulta` vai **sempre**, mesmo quando é o CNPJ do próprio certificado — sem ele o ADN devolve 400 `REJEICAO` com `Erros` vazio. Para no E2220/E2230 (sem mais documentos). Pausa de 1 s entre chamadas e até 3 tentativas quando o ADN derruba a conexão (ECONNRESET). Até 60 chamadas por empresa e ~110 s por execução — o resto fica para a próxima. Primeira carga real (Posto Norte Sul, 21/12/2026): 902 notas desde 12/2022 e 16 eventos numa execução. Automática às 07h, 12h e 18h (cron `nfse_sync`, só redes com certificado válido) e pelo botão **"Sincronizar na Receita"** (CCI ou cliente da rede com `bpo_contas_pagar`).
- Guarda as notas em que a empresa é tomador, intermediário ou prestador (`papel`, com prioridade nessa ordem); a aba lista só **tomador**. Notas de outro CNPJ ignoradas. Reenviar a nota não desfaz o cancelamento.
- Eventos: **101101** e **305101** → `cancelada`; **105102** → `substituida` (ficam em `nfse_evento`, aplicados mesmo se chegarem antes da nota).
- Tela: mês de **emissão** (setas), busca do painel (prestador, CNPJ, número, chave, serviço, município), empresa do painel, prestador, chips Todas/Normais/Canceladas (canceladas e substituídas juntas). **Total = valor do serviço (ou líquido) só das normais.** Linha abre o detalhe (serviço, município, competência, tomador, valores, ISS retido, chave com copiar). **XML** vem do banco; **PDF** (DANFSe) é buscado na Receita na hora (`acao: 'pdf'`, `GET /danfse/{chave}` — a rota existe no ADN; em 21/12/2026 respondia 503 "fora do ar", tratado com mensagem para baixar o XML). `acao: 'diagnostico'` (só CCI): GET cru em caminhos do ADN com o A1 da empresa (status + começo da resposta) — usado para ler o Swagger (`/contribuintes/swagger/v1/swagger.json`).
- Avisos: empresa sem certificado ou com erro na Receita aparece em "Empresas sem busca na Receita" (mensagem de `nfse_sync_empresa`).
- **Etiquetas (migração 270; `components/bpo/EtiquetasNfse.jsx`, `utils/etiquetasNfse.js`):** marcadores por nota para acompanhar o tratamento ("Lançado no sistema", "Sem boleto", "Pago", "Conferir"…). Botão de etiqueta em cada linha (lista para marcar/desmarcar, gravação imediata e desfeita se o banco recusar); chips abaixo do prestador, com X para retirar. **CCI e cliente da rede marcam e retiram**; o **catálogo é global e só a CCI** cria, renomeia, troca a cor e exclui (excluir tira a etiqueta de todas as notas). Filtro "Etiqueta": todas, sem nenhuma etiqueta, com a etiqueta X ou **ainda sem a etiqueta X** (ex.: o que falta lançar); vale também para as contagens e o total.

---

### 4.4 Contas a receber BPO (`bpoContasReceberService.js`, `PainelContasReceberBpo.jsx`, `ClienteBpoContasReceber.jsx`; migrações 225, 227)

**Objetivo:** só **consulta** (não há tabela de status) das carteiras em aberto.
- **Cliente (`buscarEmAberto`)**: só **clientes a prazo** — notas a prazo e faturas. Cartões e cheques ficam no Financeiro do cliente.
- **Admin (`buscarTitulosAdmin` + `buscarCartoesWebposto`)**: quatro carteiras — notas a prazo, faturas, cheques e cartões.
- **Webposto:** `TITULO_RECEBER` (nota) + `DUPLICATA` (fatura). Título já agrupado em duplicata (`duplicataCodigo != null`) é **ignorado** ("vale a fatura"). Fatura em aberto = `(valorLiquido ?? valorDuplicata) − valorPago`; ignorada se ≤ 0,004. Janela: cliente 730 dias atrás até +1 ano; admin 1.095 dias atrás até +1 ano. Cheques pendentes (`bomPara` como vencimento; flag `devolvido`).
- **Cartões Webposto (admin):** filtro pelo **vencimento** do crédito: de hoje até +400 dias, mais os vencidos sem baixa dos últimos `diasVencidos` (padrão 90). `liquido = valor × (1 − taxaPercentual/100)`. Agrupados em **lotes** por empresa + administradora + vencimento efetivo (`agruparCartoes`).
- **Autosystem:** Edge `autosystem-contas-receber`; categoria pela conta debitada via prefixos da rede (`mapearPrefixosCategoria`) ou padrão `1.3.01 → cartões`, `1.3.02 → cheques`, `1.3.03.1 → notas a prazo`, `1.3.03.2 → faturas` (casa o prefixo mais longo). Contas fora das quatro carteiras vão para `outros` (aviso para revisar prefixos). Concorrência máx. 4 empresas por vez (`emFila`).
- **Faixas de prazo (admin, `FAIXAS`)**, `dias = vencimentoEfetivo − hoje`: vencido +90; 31–90; até 30; hoje; 1–7; 8–30; +30.
- **Regra de inadimplência:** cartão vencido e pendente = "Sem baixa há N dias" (falta dar baixa; em geral já caiu no banco) e **não** entra no "vencido" do total geral.
- **Permissões:** cliente `bpo_contas_receber` (225 concedeu automaticamente a quem já tinha `bpo_contas_pagar`); admin `bpo_contas_receber` (227 só adiciona o rótulo).

---

### 4.5 Outras contas a pagar (`outraContaService.js`, `AdminOutrasContas.jsx`, `cliente/webposto/ClienteOutrasContas.jsx`)

**Objetivo:** contas que o cliente envia para a CCI lançar (adiantamento a fornecedor, empréstimo, transferência entre empresas, taxa avulsa, reembolso, outros — `CATEGORIAS`). Nasceu para contas **sem NF**; desde a migration 255 (07/12/2026) o cliente indica **"Sem nota fiscal" / "Com nota fiscal"** (`tem_nota_fiscal`, padrão sem nota); "Com NF" aparece como selo nas listas do cliente e da CCI e como campo no detalhe do admin. É só a indicação — não há vínculo com a nota.
- **Criação (cliente, `criar`)**: descrição obrigatória; valor > 0; categoria default `outros`; **beneficiário (nome e CPF/CNPJ) opcional** (a tela mostra "(opcional)"); documento do beneficiário só dígitos; `beneficiario_tipo ∈ {pf, pj}`. Anexos no bucket `outras-contas` (`{cliente}/{conta}/{ts}-{nome}`), rollback do arquivo se o insert falhar.
- **Observação em várias linhas (16/12/2026):** texto puro, com as quebras de linha e a lista ("• ", botão **Lista** do `CampoTextoLista`; Enter começa o próximo item) gravadas como digitadas. Revisão do cliente, detalhe do admin e motivo da devolução mostram as linhas (`whitespace-pre-wrap`); nas tabelas continua resumida numa linha.
- **Status (CHECK da migração 065):**
  - `enviada` ("Aguardando lançamento") — ao criar; ou ao **corrigir e reenviar** uma devolvida (`ClienteOutrasContas`: `atualizar(..., { status: 'enviada', enviada_em })`).
  - `lancada` — admin `marcarLancada` (grava `lancada_em/por`, limpa motivo).
  - `devolvida` — admin `devolverParaCliente`, **motivo obrigatório**.
  - Cliente só exclui conta na aba `enviada` (UI).
- **Filtro admin (`listarParaAdmin`)**: pendências (`enviada`, `devolvida`) aparecem **sempre**; o período só filtra as `lancada` — pela `data_pagamento`, ou pela data do lançamento (fuso −03:00) quando não há data de pagamento.
- **Permissões:** admin `outras_contas`; cliente `outras_contas`, **só Webposto** (não há rota Autosystem).
- **RLS (119):** `outra_conta_tenant` = `cci_pode_ver_cliente(cliente_id)` para **todas** as operações → a transição de status (ex.: marcar `lancada`) é restrita só pela UI, não pela RLS (inferência: um usuário cliente com acesso à empresa poderia alterar o status via API).

---

## 5. Notas Fiscais

### 5.0 Permissões e rotas

| Tela | Rota | Guarda |
|---|---|---|
| NFS-e (Asaas) — abas "Notas" e "Agendamento" | `/admin/notas-fiscais`, `/admin/fiscal/notas-fiscais`, `/admin/fiscal/agendamento` | admin `fiscal` |
| Manifestação (fila admin) | `/admin/fiscal/manifestacao` e `/:id` | admin `notas_fiscais` |
| Manifestação (cliente) | `/cliente/webposto/financeiro/notas-fiscais[/:id]`, `/cliente/autosystem/financeiro/notas-fiscais[/:id]` | cliente `notas_fiscais` (o detalhe Autosystem reaproveita o componente Webposto, "tipo-aware") |

### 5.1 Manifestação de NF de entrada (`notaManifestacaoService.js`; migrações 061–064, 167, 168, 217, 218, 261–264; Edges `nf-manifestacao-sync`, `nf-xml`, `nf-sefaz`)

**Objetivo:** para cada NF-e recebida pelo posto, o cliente informa os produtos (com destinação), anexa NF e boleto; a CCI valida e lança no ERP, ou devolve para correção.

**Entrada das notas (sincronização no servidor — 261, DECISIONS D30):**
- **Quem dispara:** pg_cron `nf_manifestacao_sync` de hora em hora (06h–22h BRT) para as redes com **sincronização automática** ligada (`nf_manifestacao_sync_rede.automatico`; a 261 ligou as redes que já tinham nota; a CCI liga/desliga na fila), o botão **Sincronizar agora** da fila da CCI e o botão **Sincronizar** do cliente (usuário da rede com `notas_fiscais`). Sempre a **rede inteira**, numa chamada à Edge `nf-manifestacao-sync`. Uma sincronização por rede por vez (trava de 10 min).
- **Webposto:** Quality `NOTA_MANIFESTACAO` por empresa ativa com `empresa_codigo` (4 em paralelo), padrão últimos 90 dias (o cliente passa o período da tela).
- **Autosystem:** `nfe_manifestacao` com `nfe_evento = 0`, sem canceladas (`situacao_nfe = 3`) e sem não visualizadas; sem filtro de data. Atribuição à empresa: (1) CNPJ da empresa no ERP × `clientes.cnpj` (só dígitos); (2) `empresa_codigo`; (3) rede de empresa única. Sem correspondência numa rede com várias empresas → **não entra**, mas fica listada (até 200) em `nao_atribuidas` e aparece em amarelo na fila da CCI. `situacao_manifestacao = 0`.
- **Gravação (`nf_sync_upsert`):** nota nova entra `pendente` (evento `sincronizada`); a existente **é atualizada** só nos dados da origem (valor, códigos da Quality, protocolo, `dados_origem`), nunca no trabalho do cliente nem no status. A situação de manifestação não "volta" para 0.
- **"O ERP manda no lançada" (`nf_marcar_erp`):** depois de gravar, confere as notas ainda não vistas no ERP (as do período + as em aberto de até 1 ano). Webposto: `COMPRA` (por `chaveDocumento`) desde a nota mais antiga, ou `compra_codigo` já vindo da manifestação. Autosystem: `nfe.nota_fiscal` preenchida **ou** Confirmação da Operação (210200) — mesmo critério do NotaOK. Achou → `lancada_erp = true` e a nota é **lançada sozinha** (`lancada_origem='erp'`, `lancada_conferencia` = `conferida` se estava enviada, `sem` se pendente, `incompleta` se em preenchimento/devolvida; sem notificar o cliente). Não achou → `lancada_erp = false` ("ainda sem entrada no ERP"). Falha nessa conferência não derruba a sincronização (vai na mensagem).
- Unicidade: `unique (cliente_id, chave_documento)` (061).

**Estados (`status_portal`, CHECK da 061) e transições:**

| Estado | Gatilho | Quem / onde |
|---|---|---|
| `pendente` | criado na sincronização | serviço |
| `em_preenchimento` | cliente adiciona produto, anexa arquivo ou edita quando estava `pendente` (`ClienteNotaFiscalDetalhe`: `adicionarProduto`, `uploadArquivo`) — única mudança de status permitida por UPDATE direto | cliente |
| `enviada` ("Enviada à CCI") | RPC `nf_enviar` — valida e limpa motivos de devolução (itens, NF, boleto) | cliente; nota, produtos e anexos ficam **travados no banco** (trigger de guarda) enquanto `enviada`/`lancada` |
| `lancada` | RPC `nf_lancar` (grava `lancada_em/por`, referência opcional, limpa motivos) ou automático pela sincronização (`lancada_origem='erp'`) | admin com `notas_fiscais` / servidor |
| `em_preenchimento` (de volta) | RPC `nf_trazer_de_volta` — só de `enviada` | cliente ("Trazer de volta") |
| (desfazer lançamento) | RPC `nf_reabrir` — manual volta para `enviada`; automático volta para `status_antes_erp` e a sincronização não o relança (já consta `lancada_erp`) | admin com `notas_fiscais` |
| `devolvida` | RPC `nf_devolver` (grava `devolvida_em/por`) | admin; em correção o cliente vê **só** os itens/arquivos com motivo (`soCorrecao`) e reenvia → `enviada` |

**Validações para enviar à CCI (RPC `nf_enviar` no banco; a tela mostra as mesmas pendências):**
- ao menos 1 produto;
- todo produto com `tipo_destinacao` (`estoque` | `uso_consumo`);
- ao menos 1 arquivo `nota_fiscal`;
- ao menos 1 `boleto` **ou** `motivo_sem_boleto` preenchido.
- **Não implementado:** conferir soma dos produtos × valor da NF — o valor unitário deixou de ser pedido ao cliente (217, default 0); a conferência de valores fica para a fase do XML.

**Produtos:**
- `subtotal = round(quantidade × valor_unitario, 2)` (coluna gerada, 061).
- **Conversão de embalagem (217):** `quantidade = embalagem_qtd × unidades_por_embalagem` (sempre em UNIDADES — "é o que a CCI lança"); `embalagem_tipo ∈ {caixa, fardo, pacote, display, saco, outro}` (comentário); CHECK `nf_produto_embalagem_valida`: os dois campos nulos ou ambos > 0.
- **Produto novo (não cadastrado no ERP)** (`adicionarProdutoNovo`): descrição + **foto do produto** + **foto do código de barras** obrigatórias; se algum upload falhar, apaga o produto (rollback). `codigo_interno` fica nulo (a CCI define).
- `bonificacao` é só uma marca para a CCI lançar corretamente (comentário de `enviarParaCci`).
- **Arquivos:** tipos `nota_fiscal`, `boleto` (nível nota) e `foto_produto`, `foto_codigo_barras` (exigem `produtoId`); bucket privado `nfs-manifestacao`, caminho `{cliente}/{nf}/{tipo}[/{produto}]/{ts}-{nome_sanitizado}`; link assinado de 60 min.

**Devolução (RPC `nf_devolver`; migrações 167/168/261):** exige ao menos um motivo — por item (`nf_manifestacao_produto.motivo_devolucao`), na Nota Fiscal (`motivo_devol_nf`) ou nos Boletos (`motivo_devol_boleto`). Zera os motivos de todos os itens antes de gravar os novos. O campo geral `nf_manifestacao.motivo_devolucao` ficou legado (sempre `null` agora).

**Quem está lançando (262):** na nota enviada a CCI clica **Começar lançamento** (`nf_iniciar_lancamento`); se outra pessoa já começou, a tela pergunta e pode **Assumir** (evento `lancamento_assumido`). Some quando a nota sai de `enviada` sem ser lançada. O cliente **não** traz de volta uma nota que a CCI começou a lançar. Lançamento achado no ERP vai em nome de quem começou (`lancada_por`).

**Regras da rede (262, `nf_regras_rede`, começam desligadas; a CCI liga na fila com a rede escolhida; cada mudança vai para `nf_regras_auditoria`):**
- **Só enviar com todos os itens conferidos** (`travar_itens_incompletos`): o cliente informa quantos itens a nota tem (`itens_informados`, campo "de ? na nota" no detalhe) e `nf_enviar` só aceita se o número de produtos for igual. Mudar a quantidade com a regra ligada vai para o histórico.
- **Só produto do catálogo do ERP** (`exigir_produto_erp`): item de estoque que não é "Produto novo" precisa do código do ERP (`codigo_interno`); o banco recusa (trigger). Uso e consumo não precisa. A CCI pode corrigir itens.

**Observações da nota (1.79.0; janela na 1.79.2):** o recebedor toca em "Adicionar observação", abaixo dos produtos, e escreve numa janela (`observacao_cliente`, opcional, até 1.000 caracteres, texto corrido, sem quebra de linha); a CCI vê acima dos produtos no detalhe da nota.

**Itens (262; validade revista na 1.79.1):** validade **opcional** em todo item (combustível não tem), no padrão **DD/MM/AA** ao digitar e ao mostrar; digitada só com números, e pela metade não deixa salvar (só mês/ano não é aceito — `validadeParaData` em `utils/nfManifestacao.js`) e observação. **Embalagem lembrada:** ao adicionar item com código de barras em caixa/fardo (≥ 2 un), a rede guarda tipo + unidades (`nf_produto_embalagem`); na próxima leitura do mesmo código a busca já abre com "1 caixa × N" e avisa para conferir.

**Câmera (262):** leitor `components/nf/LeitorCamera.jsx` — nativo quando o navegador lê EAN, senão ZXing em WebAssembly (pacote `barcode-detector`): passa a funcionar no **iPhone**. Confirmação "segure firme" (mesmo código lido 3× em 0,7 s; EAN com dígito verificador). **Lente e foco (1.78.1, `cameraFoco.js`):** no Android, se a lente aberta não tem foco contínuo (ultra-angular de foco fixo), procura outra traseira que tenha e lembra dela no aparelho; tocar na imagem refoca; botões de 2x e de trocar câmera. **Ler nota** nas listas do cliente: lê o código de barras do DANFE (a chave), abre a nota; se ela ainda não está no portal, oferece **Buscar no ERP** (sincroniza a rede e procura de novo).

**XML da nota (263, DECISIONS D32):**
- **De onde vem:** Autosystem — tabela `nfe_xml` do ERP (só o XML completo, com `<det>`; o resumo chega antes da Ciência), pela Edge `nf-xml` (`xml_erp`); XML **anexado** pelo cliente como Nota Fiscal; ou **arquivo** enviado na hora (não é guardado). Webposto não guarda o XML (a SEFAZ entra na fase 4). Leitura no navegador por `utils/nfeXml.js` (`lerNfeXml`, sem DOMParser; UTF-8 ou Windows-1252). A chave do XML tem de ser a da nota.
- **Ligação item do XML ↔ item conferido** (automática ao importar e a cada produto adicionado/corrigido): 1º **vínculo da rede** (CNPJ + cProd → código do ERP, gravado quando a CCI liga à mão, com o fator); 2º **sugestão do Autosystem** (`produto_fornec`, vale primeiro o depósito da loja; se as lojas discordam, não sugere); 3º **código de barras** do XML (cEAN ou cEANTrib, sem zeros à esquerda) = código lido. Um item conferido liga a um só item do XML.
- **Fator:** quantas unidades vêm em 1 unidade do XML (1 CX = 12 un); esperado = qtd do XML × fator. Situação: confere / falta / sobra / sem ligação / não veio (`compararQuantidade`).
- **Tela da CCI (`PainelXmlNota`):** importa, religa, "Vínculos do ERP" (Autosystem), liga à mão escolhendo o item conferido (grava o vínculo da rede) e ajusta o fator; lista conferidos sem item no XML. **Comparar preços** (Webposto, só CCI): última compra do produto em `COMPRA_ITEM` (180 dias, sem a própria compra), ligada pela "Ref." via cadastro `PRODUTO`; por unidade quando a compra informa o agrupado, senão por embalagem com a mesma unidade; ±0,5% conta como igual (`compararPreco`).
- **Regra "Conferência pelo XML"** (`nf_regras_rede.conferencia_xml`, desligada): o cliente vê a lista de itens da nota **sem a quantidade** (conferência cega), toca em **Conferir** (a busca abre com o EAN do item e o produto adicionado é ligado a ele) ou marca **Não veio**; `nf_enviar` só aceita com todo item resolvido (quando há XML). Sem XML ainda, o cliente pode buscar no ERP (Autosystem), usar o XML anexado ou enviar o arquivo.

**Envio com certificado (277, DECISIONS D42):** se a empresa da nota tem certificado A1 **válido**, o detalhe da nota do cliente segue estes passos (`components/nf/EnvioComCertificado.jsx`, `utils/nfEnvioCertificado.js`):
1. **Ler nota** (código de barras do DANFE) abre a nota.
2. **Dar ciência e buscar os itens**: Ciência (210210) em nome do usuário e, em seguida, o XML (ERP no Autosystem, depois SEFAZ). Se o XML ainda não saiu, tenta de novo a cada 65 s, até 4 vezes. Passados 10 dias da emissão a Ciência não é aceita.
3. **Itens**, na ordem da nota (`n_item`). O recebedor **toca no item**: a busca abre com o código de barras da nota (ou ele escaneia/digita), acha o produto do ERP e ele **digita a quantidade** (começa em branco; a da nota aparece como referência, exceto com `conferencia_xml`). Dali também saem **Produto novo** (2 fotos) e **Uso e consumo**; a marca de **bonificação** continua. O produto fica ligado ao item, que ganha o selo **Conferido**.
   - **Valor unitário** = valor do item no total da nota (produtos − desconto + frete, seguro, outras, IPI e ST) ÷ unidades recebidas. Calculado pelo banco ao ligar e ao mudar a quantidade; a tela mostra enquanto digita.
   - **Editar** (quantidade, dados ou **Trocar o produto**) e **Remover** até o envio; depois o banco recusa. Item que não chegou: "Não veio".
   - Unidades por caixa/fardo já preenchidas: vínculo da rede → sugestão do Autosystem → quantidade tributável do XML → número na unidade (CX12) → embalagem lembrada.
4. **Foto da nota** e **foto do boleto** (ou motivo sem boleto) e **Enviar à CCI**. O banco exige todos os itens conferidos ou "Não veio".

**Combustível: litros por tanque (278, DECISIONS D43; `components/nf/CampoTanquesNf.jsx`, `utils/nfTanques.js`, `tanquesService.js`):** vale nos dois ERPs, com ou sem certificado.
- Item de combustível (NCM de gasolina, diesel, etanol ou biodiesel; sem NCM, pelo nome) abre com a lista **"Qual combustível chegou?"**: os produtos que têm tanque na unidade. No caminho manual a mesma lista aparece como "É combustível? Escolha aqui". A busca por nome ou código continua.
- Escolhido o produto, aparecem **os tanques dele naquela unidade** e o recebedor digita os litros de cada um (ponto é milhar, vírgula é decimal). Precisa de litros em pelo menos um.
- **Quantidade do item = soma dos tanques** (o banco recalcula). Total × nota: "Confere", "Faltam X L" ou "X L a mais" (escondido com `conferencia_xml`); acima da capacidade do tanque, aviso. Nenhum dos dois trava.
- Sem tanque cadastrado ou ERP fora do ar: aviso, "Tentar de novo" e, se preciso, só o total de litros.
- A CCI vê a divisão (nome e código do tanque) na coluna Quantidade do detalhe. GNV não entra.

O caminho manual (escanear produto) continua disponível. Nota devolvida segue mostrando só o que corrigir. Sem certificado válido nada muda.

**SEFAZ com certificado A1 (264, DECISIONS D33):**
- **Certificados:** um por raiz de CNPJ da empresa (o CNPJ do cadastro do cliente é o destinatário). **Admin N2 ou N3 envia** (novo ou renovação) e **só N3 remove** em **Cadastros › Clientes › Editar rede › aba "Certificados A1"** (D44; saiu da fila da Manifestação). A aba lista os CNPJs das empresas **da rede**, com a situação: válido, vencendo (≤ 30 dias), vencido ou sem certificado. A rede não é gravada no certificado: vem do CNPJ das empresas (`utils/nfCertificados.js`). O botão "Certificados A1" no topo de Clientes mostra o resumo de todas as redes e os certificados sem empresa no cadastro. O arquivo só é lido no servidor: se for de outro CNPJ, fica guardado para o CNPJ dele e a tela avisa. Para ver a tela é preciso a permissão `clientes`. A regra de quem envia e remove vale em três lugares: tela, Edge `nf-sefaz` (claim `cci_nivel_admin`) e **banco** (migration 271: `nf_certificado_salvar`/`nf_certificado_excluir` recebem o id do usuário e conferem o nível em `cci_usuarios_sistema` por `cci_nivel_admin_usuario`; admin inativo ou de outro nível é recusado); a Edge confere senha, chave RSA, CNPJ (CN ou subjectAltName) e validade; arquivo e senha vão para o Vault e não voltam ao navegador. Certificado vencido = erro claro.
- **Ciência da Operação (210210)**: a CCI (`notas_fiscais`), no quadro "SEFAZ" do detalhe, ou o cliente da empresa (`notas_fiscais`) enquanto a nota está com ele (D42). **Confirmação da Operação (210200)**: só a CCI. A Ciência só vale até 10 dias da emissão (cStat 596 → a tela oferece a Confirmação, que vai até 180 dias e pede confirmação porque declara o recebimento). 135/136 = registrado; 573 = já existia (conta como feito). Recusa fica em `nf_sefaz_nota.recusa`.
- **XML pela chave** (Distribuição DF-e): "Buscar XML" tenta o ERP (Autosystem) e depois a SEFAZ; no Webposto vai direto à SEFAZ. Só vem o XML completo depois da Ciência (antes, só o resumo). Máx. 1 consulta por minuto por nota. O cliente também pode buscar (mesma Edge).
- **Ciência automática** (regra `ciencia_automatica`, desligada): depois de cada sincronização da rede, dá a Ciência de até 20 notas emitidas há ≤ 10 dias (ainda não lançadas) cuja raiz tenha certificado válido, pulando as já feitas ou recusadas.
- **Bloqueio:** cStat 656 (consumo indevido) bloqueia o CNPJ por 1 h (`nf_sefaz_bloqueio`).
- **Registro de uso do certificado (267, DECISIONS D35):** toda vez que o servidor abre o certificado e fala com a SEFAZ ou com o ADN, grava uma linha em `nf_certificado_uso` (`registrarUsoCertificado` em `_shared/sefaz.ts`) — **depois** de passar pelas verificações (sem certificado, CNPJ bloqueado ou consulta há < 1 min não usam o certificado e não registram). Finalidades: Ciência e Confirmação (manual ou Ciência automática, `automatico = true`, usuário "Ciência automática"/sistema), consulta do XML (`baixarXml`, pela `nf-sefaz` ou pela `nf-xml`), NFS-e (`nfse-sync`: **uma linha por empresa sincronizada**, com o nº de consultas ao ADN e o resumo; PDF do DANFSe; diagnóstico) e cadastro/remoção do certificado (admin N3). Resultado: `ok` (SEFAZ processou; na consulta do XML, cStat 137/138), `recusado` (SEFAZ recusou, com cStat e motivo) ou `erro` (falha de comunicação). Usuário: o da sessão (admin ou cliente; `quemDaSessao`) ou "Sistema" quando é o cron. Falha ao gravar o registro **não** derruba a operação (só vai para o log da função). O banco recusa alterar/apagar o registro.
- **Alerta do prazo de manifestação (268, DECISIONS D36):** prazo legal = **90 dias da emissão** (Ajuste SINIEF 7/2005, cl. 15ª-C, redação do Ajuste SINIEF 14/2026, desde 01/06/2026; depois disso o silêncio vale como Confirmação). Todo dia às 08h10 (Brasília) o job `nf_alertar_prazo_manifestacao` avisa as notas cujo prazo termina em até **5 dias** e que não têm manifestação no ERP nem Confirmação pelo portal: (1) ao **cliente**, as que ainda estão com ele (pendente, em preenchimento, devolvida) — uma notificação por empresa (vira push); (2) à **CCI**, as já enviadas — uma notificação para os admins com `notas_fiscais`. Cada nota é avisada uma vez por público. Na lista do cliente, a nota nessa situação mostra o selo "Prazo de manifestação vence em N dias" (vermelho com 1 dia ou menos; também "venceu em dd/mm") — `alertaPrazoManifestacao` em `utils/nfManifestacao.js`, `components/nf/SeloPrazoManifestacao.jsx`. **Combustível (269, DECISIONS D37):** nota de fornecedor marcado pela CCI como distribuidora de combustível da rede (fila › Regras da rede › "Fornecedores de combustível", por raiz de CNPJ — o portal não recebe os itens/NCM da nota) usa o prazo do Anexo II: **20 dias** se a UF do emitente (2 primeiros dígitos da chave) é a da empresa (`clientes.estado`; sem UF, conta como interna) e **35 dias** se é de outro estado; o aviso é 5 dias antes desse prazo e o selo diz "(combustível)". A tela sugere ("parece distribuidora", `pareceDistribuidora`) pelos nomes, mas só a CCI marca. **Não tratado:** área incentivada (70 dias), o prazo de Desconhecimento da Operação (10/15 dias) e notas que entram no portal já com menos de 5 dias de prazo depois do horário do job (avisadas no dia seguinte, se ainda no prazo).
- **Tela do registro:** aba "Certificados A1" da rede › ícone de relógio (um CNPJ) ou "Registro de uso da rede"; em Clientes › "Certificados A1" › "Registro de uso de todos os certificados" — filtros de certificado, finalidade e período (padrão: últimos 30 dias, horário de Brasília, fim inclusivo), tabela e exportação **CSV/PDF** (`components/nf/RegistroUsoCertificado.jsx`, `utils/nfCertificadoUso.js`). Visível a todo admin (mesma regra de `nf_certificado`).
- Produção apenas (`tpAmb=1`), Ambiente Nacional (`cOrgao 91`), `nSeqEvento` 1.

**Fila admin (`AdminNfManifestacao.jsx`, regras puras em `utils/nfFilaCci.js`, DECISIONS D51):**
- **Redes:** carrega tudo o que o admin pode ver (RLS) e filtra na tela: Todas, uma rede ou **Minhas redes** (cada um marca as suas com a estrela; `localStorage` por usuário, só neste navegador; não é permissão). Com redes marcadas, abre em "Minhas redes". Etapa, rede e empresa escolhidas voltam ao sair do detalhe (`sessionStorage`).
- **Cartões (etapas):** "A lançar" = `enviada` sem ninguém lançando; "Em lançamento" = `enviada` com `lancamento_iniciado_por` (mostra o nome e quantas estão com você); "Devolvidas"; "Para cobrar" = `pendente` + `em_preenchimento` **e** sem manifestação (`situacao_manifestacao` 0 ou vazia); **"Sem entrada no ERP"** = lançada à mão pela CCI (`lancada_origem = manual`) que a sincronização não achou no ERP (`lancada_erp = false`); "Lançadas"; e **"Prazo acabando"**, que cruza as etapas em aberto. Os números dos cartões são das redes escolhidas, não da empresa clicada.
- No Webposto, `compraCodigo = 0` significa **sem compra**: a nota só vira "lançada pelo ERP" se a chave estiver em `COMPRA` ou o código for maior que zero (D45, migration 279);
- **Tempo limite de manifestação:** toda nota em aberto (não lançada) e sem manifestação (nem no ERP, nem Confirmação pelo portal) mostra "Manifestar até dd/mm" e quantos dias faltam: 90 dias da emissão, ou 20/35 para combustível — mesma regra de `nf_prazo_manifestacao_dias` (269), repetida em `prazoDiasDaNota` (**mudou uma, mude a outra**). Amarelo com até 5 dias; vermelho com 1 dia, no dia ou vencida. "Prazo acabando" = 0 a 5 dias; as vencidas ficam na opção "Vencidas" do mesmo cartão. Se a lista de fornecedores de combustível não carregar, a fila avisa e não mostra prazo. O detalhe da nota mostra o mesmo prazo, pela função do banco.
- **Espera** (desde o envio, ou desde o início do lançamento): horas no mesmo dia; depois, dias de calendário de Brasília — cinza no dia, amarelo com 1–2 dias, vermelho com 3 ou mais. Em "Para cobrar" e "Devolvidas" fica cinza (não depende da CCI).
- **Painel Empresas:** por rede, A lançar / Lançando / Cobrar / Mais antiga e quantas notas estão vencendo. Empresas ativas das redes já sincronizadas aparecem mesmo sem nota ("Em dia" = nada a lançar). "Só com pendência" = com nota a lançar, em lançamento ou com prazo acabando.
- Notas **em aberto** (pendente, em preenchimento, enviada, devolvida) vêm de qualquer data; o período (emissão) vale só para as **lançadas** (e "Sem entrada no ERP"). Leitura paginada (sem o limite de 1000 linhas).
- Exporta a lista atual em **CSV** (`;`, vírgula decimal, BOM para o Excel) e **PDF** (jsPDF), com a coluna "Manifestar até".
- Botão de sincronização no topo: vermelho com rede em falha, amarelo com notas sem empresa; abre o resumo das redes com "Sincronizar" por rede (`components/nf/PainelSincronizacaoNf.jsx`).
- Situação NF-e: 0 = sem manifestação; 1 = confirmação da operação.
- Painel de sincronização com uma rede escolhida (com as regras da rede): última execução e resultado, **Sincronizar agora**, liga/desliga a automática e a lista de notas sem empresa. Abrir a fila **não** sincroniza mais (antes o Autosystem sincronizava no navegador).
- "Lançadas" marca "pelo ERP" + como estava a conferência; o detalhe mostra o **histórico** (`nf_manifestacao_evento`) e o botão **Reabrir**.
- Tempo real (218): lista e detalhe recarregam quando nota/produto/anexo mudam; RLS vale no Realtime.

**RLS (261):** ver/editar = `cci_nf_pode_ver_cliente(cliente_id)` — admin no escopo de redes (238) ou usuário cliente da empresa **com `notas_fiscais`** (fecha o S9 para este módulo); criar/apagar só admin (a sincronização usa service_role). As transições de status são garantidas **no banco** (RPCs + trigger `trg_nf_manifestacao_guarda`), não mais só pela UI.

**Nota sobre o escopo:** a migração `166_analise_ia_notas_itens.sql` **não** é de manifestação de NF — trata de notas explicativas por item na Análise com IA.

### 5.2 Agendamento de emissão de NFS-e (`agendamentosNfService.js`, `NotasFiscais.jsx`, Edge `agendamentos-nf-emitir`; migrações 088–090, 101, 102, 115, 169)

**Objetivo:** emitir automaticamente, todo mês, a NFS-e de serviços da CCI para cada tomador, via **Asaas**.

**Regras de recorrência (SQL `calcular_proxima_emissao_nf`, versão da 101):**
- `periodicidade` só aceita `'mensal'` (CHECK). (Comentário da 088: "Futuro: 'semanal', 'quinzenal'" → **planejado, não implementado**.)
- `dia_emissao` = `'ultimo'` ou `1..31` (101 ampliou de 1..28). Dia inexistente no mês (ex.: 31 em fevereiro) cai no **último dia** do mês.
- Cálculo: a partir de uma data base `b`, tenta o dia no mês de `b`; se já passou (`< b`), usa o mês seguinte (com o mesmo ajuste de último dia).
- Trigger `trg_agendamento_nf_calcular_proxima`: no INSERT e quando muda a recorrência ou `ultima_emissao`, `base = coalesce(ultima_emissao + 1, current_date)` e recalcula `proxima_emissao`. O front nunca grava `proxima_emissao` (removido em `salvarAgendamento`).
- `cliente_id` vazio vira `null`; o tomador é **snapshot** (nome, CNPJ, e-mail) — continua funcionando se o cadastro do cliente mudar.

**Execução automática (Edge `agendamentos-nf-emitir`):**
- Disparada por `pg_cron` 1×/dia às 07:00 UTC (04:00 de Brasília) — job `agendamentos_nf_emitir_diario` (089), com a service role key lida do Vault.
- Seleciona `ativo = true` e `proxima_emissao <= hoje` (fuso do Brasil, `hojeBR`).
- Para cada agendamento: busca a config Asaas (`configuracoes_asaas`, precisa de `api_key`); encontra ou cria o customer no Asaas pelo CNPJ (sincroniza endereço/e-mail divergentes, best-effort; vazio local não sobrescreve); exige código de serviço **municipal** na config (senão erro); cria a invoice com `effectiveDate = hoje`, `value`, `deductions`, ISS (`aliquota_iss` do agendamento ou da config), NBS (`national_service_code` do agendamento ou da config), série (agendamento → config → '1'), `externalReference = agendamento:{id}`; grava em `notas_fiscais_asaas` (status inicial do Asaas, default `PENDING`).
- Sucesso → `ultima_emissao = hoje`, `notas_emitidas + 1`, `ultimo_erro = null` (trigger recalcula a próxima). Falha → grava `ultimo_erro` (≤ 500), **mantém ativo** e tenta de novo no dia seguinte; uma falha não para as demais.
- **Dependência Asaas:** configuração ativa em `configuracoes_asaas` (ambiente `producao` ou sandbox, `api_key`, código municipal, NBS padrão — 169).

**Emissão manual (front `NotasFiscais.jsx`):**
- "Emitir agora" (um agendamento) e "Emitir todas" (ativos, sequencial): chamam `criarNotaNoAsaas` com `autorizar` → cria a invoice e, se pedido, **autoriza na hora** (`autorizarInvoice`); depois `registrarEmissao` (sucesso → `ultima_emissao = hoje`; falha → `ultimo_erro`). Diferença: o caminho manual **não incrementa `notas_emitidas`** (comentário "gerenciado ... numa próxima iter") — só a Edge incrementa.
- `atualizarCodigoNacionalEmMassa`: troca NBS e/ou série de **todos** os agendamentos da config (corrigir NBS inválido; mudar o padrão da config não altera agendas já criadas).
- `verificarStatusCron` (RPC `verificar_status_cron_nf`, 102): mostra se o cron está agendado/ativo e o último status.

**Status das NFS-e (Asaas, `STATUS_CONFIG` em `NotasFiscais.jsx`):** `PENDING` (Aguardando), `SCHEDULED` (Agendamento), `SYNCHRONIZED`, `PROCESSING`, `AUTHORIZED` (Autorizada), `PROCESSING_CANCELLATION`, `CANCELED`, `CANCELLATION_DENIED`, `ERROR`. Regras de UI: cancelável se `AUTHORIZED`, `SCHEDULED` ou `PENDING`; reemitir permitido se não `AUTHORIZED` nem `PROCESSING_CANCELLATION` (`podeReemitir`). KPIs do mês: "Emitidas/total autorizado" = `AUTHORIZED`; "pendentes" = `PENDING`, `SCHEDULED`, `SYNCHRONIZED`, `PROCESSING`. O status é atualizado pelo botão "Sincronizar" (lista invoices no Asaas e grava no cache).
- **RLS (115):** `agendamentos_nf` e `notas_fiscais_asaas` passaram a admin-only (anon revogado); o cron usa service_role.

**Serviço órfão:** `nfseAgendamentosService.js` (tabela `nfse_agendamentos`, `calcularProxima` com `dia_do_mes`/`data_inicio`, comentário "A execucao real ... deve ser feita por uma Edge Function / cron externo") **não é importado por nenhuma tela**. A implementação em uso é `agendamentos_nf` + `agendamentos-nf-emitir`.

### 5.3 Páginas de notas fiscais

- **`NotasFiscais.jsx` (admin, permissão `fiscal`)**: abas "Notas" (NFS-e emitidas via Asaas, filtros por status/mês, emitir, cancelar, sincronizar) e "Agendamento" (CRUD de `agendamentos_nf`, emitir agora/todas, status do cron, correção de NBS em massa). Configuração do Asaas (testar conexão, buscar serviços municipais) na mesma página.
- **`ClienteNotasFiscais.jsx` (Webposto / Autosystem)**: lista de notas **a manifestar** do cliente por status; botão "Sincronizar" chama a Edge `nf-manifestacao-sync` para a rede inteira (Webposto: período da tela). Webposto exige chave/empresa configurada.
- **`ClienteNotaFiscalDetalhe.jsx`**: preenchimento de produtos (scan/busca, produto novo, uso e consumo, embalagem), anexos, envio à CCI, **"Trazer de volta"** (nota enviada) e correção de devolvidas (ver 5.1).

---


## 6. LMC e Estoque

### 6.1 LMC (Livro de Movimentação de Combustíveis)

**Objetivo.** Mostrar o LMC oficial do Webposto e, numa segunda aba, um **LMC gerencial**. No gerencial, a CCI ou o cliente digitam o "escritural real" e o motivo da diferença. O LMC oficial nunca é alterado (cabeçalho de `supabase/migrations/212_lmc_real.sql`; comentário inicial de `src/components/lmc/PainelLmc.jsx`).

**Escopo.** Só existe para Webposto. A fonte é o endpoint Quality `V1/LMCS` (`src/services/qualityApiService.js` → `buscarLmcs`).
- No admin só aparecem redes Webposto: `SeletorRedeBPO` recebe `redesAutosystem={[]}` e a tela diz "Por enquanto, só redes Webposto" (`src/pages/AdminLmc.jsx`).
- No portal do cliente, o item de menu só aparece quando `tipoCliente === 'webposto'` (`src/components/layout/cliente/clienteNavegacao.js:63`).
- **LMC para Autosystem: não implementado.** O texto "por enquanto" indica que está planejado.

**Permissões e rotas**

| Onde | Rota / guard | Chave |
|---|---|---|
| Admin | `/admin/bpo/lmc` → `RequirePermissaoAdmin permissao="lmc"` (`src/App.jsx:186`) | `PERMISSOES_ADMIN.lmc` |
| Cliente (ver) | `/cliente/webposto/lmc` → `RequirePermissaoCliente permissao="lmc"` (`src/App.jsx:256`) | `PERMISSOES_CLIENTE.lmc` ("só Webposto, visualização") |
| Cliente (lançar o gerencial) | `podeEditarReal = permissoes.includes('lmc_editar')` (`ClienteLmc.jsx`) | `PERMISSOES_CLIENTE.lmc_editar` |
| Reabrir dia | Só admin: `AdminLmc` passa `podeReabrir`, `ClienteLmc` não | RPC `lmc_real_reabrir_dia` exige `cci_is_admin()` (migração 239) |

- No admin, `podeEditarReal` é sempre true (`AdminLmc.jsx`). `cci_tem_permissao()` devolve true para admin.
- **No banco**:
  - leitura de `lmc_real`, `lmc_real_dia` e `lmc_real_historico`: `cci_pode_ver_cliente(cliente_id)`;
  - gravação só pela RPC `lmc_real_salvar_dia`, que exige `cci_pode_ver_cliente` e `cci_tem_permissao('lmc_editar')`;
  - a migração 239 faz `revoke insert, update, delete on lmc_real from authenticated`;
  - em `lmc_real_dia` e no histórico, só RPCs e triggers gravam.

**Fluxo operacional**
1. **Período padrão**: do dia 1º do mês até ontem. No dia 1º, mostra o mês anterior inteiro ("o LMC do dia fecha no dia seguinte") (`src/utils/lmc.js` → `periodoPadraoLmc`). Data inicial maior que a final bloqueia a consulta (`periodoInvalido`).
2. **Admin**: escolhe Rede → Empresa (só empresas com `usa_webposto && chave_api_id && empresa_codigo`) → período → "Carregar". O "Carregar" limpa o cache transacional (`qualityApi.limparCacheTransacional`).
3. **Cliente**: usa a empresa ativa. Sem configuração Webposto, aparece "Integração Webposto não configurada" (`ClienteLmc.jsx`).
4. **Busca**: `PainelLmc` chama `qualityApi.buscarLmcs` (remove duplicatas por `lmcCodigo` e filtra empresa e data de novo) e `buscarProdutos`. Na aba gerencial, também chama `lmcRealService.listarAjustes` e `listarDiasFechados`.
5. **Linha do livro**: um combustível num dia. A chave do produto é `produtoLmcCodigo`, ou os `produtoCodigo` unidos por "+" (`normalizar`).
6. **"Lançar medições"** (se `podeEditarReal`): o usuário digita o escritural real e o motivo de **todos os tanques do dia** (`ModalLancamento`). Ao salvar, a RPC grava o dia inteiro e **fecha o dia** numa transação só (`lmcRealService.salvarLancamentosDia` → `lmc_real_salvar_dia`).
7. **Reabrir** (só CCI): motivo obrigatório com no mínimo 5 caracteres (`reabrirDia` → `lmc_real_reabrir_dia`).
8. **Saídas**: PDF, Excel e texto para WhatsApp (`src/utils/relatorioLmc`); histórico (`HistoricoLmc.jsx`); gráfico de sobra/falta por tanque (`GraficoTanquesLmc.jsx`).

**Fórmulas** (`PainelLmc.jsx` → `normalizar`, `classificar`, `aplicarAjuste`, `disponivelTanque`)
- `disponível = abertura + entrada`. Usa o valor da API quando ele vem preenchido.
- `escritural = disponível − saída`. Usa o valor da API quando ele vem preenchido.
- `fechamento` = medição física, vinda da API.
- `perda/sobra = fechamento − escritural`. Negativo é falta, positivo é sobra. Sem medição, usa `perdaSobra` da API.
- `% = perda/sobra ÷ disponível`, só quando o disponível é maior que 0.
- **Situação do dia**:
  - `sem_medicao` se não há perda/sobra;
  - `ok` se |perda/sobra| < 0,5 L;
  - `falta_alta` / `sobra_alta` se |%|, arredondado a 2 casas, for **maior que 0,6%**;
  - senão `falta` / `sobra`.
- **Tolerância de 0,6%: confirmada.** `const TOLERANCIA_ANP = 0.006`, com comentário citando a "ANP (Portaria DNC 26/1992)".
  - O efeito é **só visual**: destaque, filtro "só alertas" e contagem de alertas.
  - Não bloqueia o salvamento nem exige motivo (o motivo é opcional na RPC).
- **Resumo do período**: `pctPeriodo = perdaSobra ÷ saída`. O denominador é diferente do % diário, que usa o disponível.
- **Gerencial por tanque**:
  - `disponível do tanque = abertura do tanque + Σ volumeRecebido das notas do tanque`;
  - `dif = medido − escritural real`;
  - `% = dif ÷ disponível do tanque`.
- **Gerencial por combustível**:
  - só conta como lançado quando **todos** os tanques têm escritural real; nesse caso usa a soma dos reais e a soma das medições;
  - sem lançamento, fica **em branco** (`sem_lancamento` / `parcial`) e **não** cai no escritural oficial.
  - O comentário da migração 212, "Sem linha aqui = usa o oficial", está desatualizado.

**Validações**
- **Na tela** (`ModalLancamento.salvar`):
  - ao menos 1 escritural preenchido;
  - números inválidos são apontados (`lerLitros` aceita "5.521,50");
  - pede `confirm` avisando que o dia vai fechar;
  - motivo com no máximo 500 caracteres;
  - avisa sobre alterações não salvas.
- **Na RPC `lmc_real_salvar_dia`** (migração 239):
  - `p_data` não pode ser nulo e `p_itens` tem de ser array;
  - usa `pg_advisory_xact_lock` por empresa e dia;
  - recusa dia já fechado;
  - item vazio apaga o lançamento daquele combustível;
  - se nenhum item vier preenchido, gera erro;
  - motivo cortado em 1000 caracteres.
- **Restrições da tabela**: `unique (cliente_id, data, produto_chave)` e `check char_length(motivo) <= 1000` (migração 212).
- **Trigger `lmc_real_trava`**: bloqueia alterações em dia fechado, exceto na exclusão em cascata (`pg_trigger_depth() > 1`).
- **Carimbo de autoria**: vem do JWT (`lmc_real_carimbo`, `cci_jwt_usuario_id()`).

**Transições de status do dia** (migração 239)
- `aberto` (sem linha em `lmc_real_dia`) → salvar (`lmc_real_salvar_dia`) → `fechado`. Grava em `lmc_real_dia` e no histórico `fechado`.
- `fechado` → reabrir (`lmc_real_reabrir_dia`, só admin, motivo com 5 ou mais caracteres) → `aberto`. Apaga a linha de `lmc_real_dia`, mantém os lançamentos e grava o histórico `reaberto` com a foto do dia.
- Os dias lançados antes da 239 foram fechados retroativamente.
- Ações do histórico: `lancado | alterado | removido | fechado | reaberto`, gravadas pelo trigger `lmc_real_log` e pelas RPCs. O histórico não tem FK em `cliente_id`, de propósito.

**Dependências.** API Quality (`buscarLmcs`, `buscarProdutos`); tabelas `lmc_real` (212), `motivos_tanques` (213), `lmc_real_dia` e `lmc_real_historico` (239).
- **Observação (inferência)**: a chave da API Quality é lida no navegador via `mapeamentoService.listarChavesApi` (`ClienteLmc.jsx`, `AdminLmc.jsx`). Isso parece contrariar a regra 3 do CLAUDE.md; a RLS de `chaves_api` não foi conferida aqui.

### 6.2 Análise de Estoques

**Rotas e permissões**
- `/cliente/{webposto|autosystem}/comercial/estoques` → `RequirePermissaoCliente permissao="comercial_estoques"` (`src/App.jsx:264,293`).
- **Abas por categoria** (`abasOpcionais: true`): `estoques_automotivos`, `estoques_conveniencia` e `estoques_combustivel`.
  - Se o usuário não tem nenhuma das três, vê todas.
  - Se tem alguma, as outras ficam bloqueadas (`categoriasBloqueadas` com `permissoesEfetivas` em `autosystem/ClienteEstoques.jsx`).
- No banco, a autorização é feita na Edge Function por `obterRede(supabase, redeId, req)`.

**Webposto: não implementado.** `src/pages/cliente/webposto/ClienteEstoques.jsx` é um placeholder "Em construção" com o texto "A implementação será adicionada após validar o autosystem".

**Autosystem: implementado** (`src/pages/cliente/autosystem/ClienteEstoques.jsx`)
1. **Busca**: `autosystemService.buscarEstoqueAnalise(asRede.id, { empresaCodigo, janelaDias })` → `autosystem-estoque-analise`. Sem empresa ativa, consulta a rede inteira.
2. **Edge Function**:
   - `rede_id` é obrigatório;
   - `janela_dias` entre 7 e 365, padrão 90;
   - `data_corte` padrão = amanhã no fuso do Brasil (`hojeBR(1)`);
   - **estoque atual** = `SUM(estoque_produto.estoque)` e `MAX(data)` com `data < data_corte`, por empresa e produto (a soma sugere que a tabela guarda deltas — inferência);
   - **vendas** = `lancto.operacao='V'` na janela, **excluindo vendas com devolução** (`NOT EXISTS … d.mlid = l.grid AND d.operacao='DC'`);
     - `venda_valor = Σ(valor − valor_desconto)`;
     - `venda_custo = Σ(quantidade × avg(custo_medio))`;
   - **custo de fallback**: último `custo_medio > 0` de qualquer empresa;
   - **fornecedores**: entradas `operacao='E'` em `max(janela, 365)` dias.
3. **Front**:
   - consolida por produto+grupo+subgrupo e recalcula `custo_unit = venda_custo/venda_qtd` e `preco_unit = venda_valor/venda_qtd`;
   - categoria pelo mapa de grupos (`listarGruposProdutoRede`); sem mapa, fica `sem_categoria`.

**Fórmulas** (`analisados`, `classificarStatus`, `analisadosCategoria`, `kpis`)
- `vendaDiaria = venda_qtd / janela`
- `cobertura = estoque / vendaDiaria`. Sem venda: 999 se há estoque, 0 se não há.
- `giro = (vendaDiaria × 365) / estoque`
- `valorImobilizado = estoque × custo_unit`
- `margem = (preço − custo) / preço`
- `pontoReposicao = vendaDiaria × leadTime`
- `sugestaoCompra = max(0, vendaDiaria × metaCobertura − estoque)`
- `valorEmRisco` = valor imobilizado quando o status é parado, inativo ou excesso
- `vendaPerdidaEst = vendaDiaria × min(diasSemVenda, 30) × preço` (só em ruptura)
- **Status**, em ordem:
  1. estoque ≤ 0 → `inativo` se não houve venda, senão `ruptura`;
  2. sem venda → `parado`;
  3. dias sem venda > diasParaMorto → `parado`;
  4. cobertura < leadTime → `critico`;
  5. cobertura < meta → `baixo`;
  6. cobertura > 2 × meta → `excesso`;
  7. senão `ok`.
- **Curva ABC por categoria** (`venda_valor` acumulado): até 80% = A, até 95% = B, o resto = C.
- **Quadrante giro × margem** pela mediana da categoria: `estrela`, `tracao`, `mina`, `lixo`.
- **Parâmetros padrão** (`PARAMS_DEFAULT`): janela 90, lead time 7, meta 30, dias para morto 90, ABC 0,80 / 0,95. São editáveis na tela, **sem persistência** (`useState`).

**Outras Edge Functions**
- `autosystem-estoque-produto`: retrato do estoque atual por empresa e produto. O serviço `buscarEstoqueProduto` existe, mas **nenhuma página o chama**.
- `autosystem-produtos-combustivel`: até 200 produtos vendidos (`operacao='V'`) nos últimos N dias (7–365, padrão 90), dos grupos de combustível. Serve a Configurações para classificar o mix aditivada/comum (`buscarCombustiveisDisponiveisAutosystem` → `ClienteConfiguracoes.jsx`; grava via RPC `as_rede_produto_mix_salvar`, que só aceita `tipo ∈ {aditivada, comum}`).

### 6.3 Compras (pedidos de compra — só Autosystem)

**Rotas e permissões**
- `/cliente/autosystem/compras` → `RequirePermissaoCliente permissao="compras"` (`src/App.jsx:271`). O menu só existe para Autosystem.
- **Liberar** exige `compras_liberar` **ou** a string `'admin'` em `usuario.permissoes` (`ModalDetalhePedido.jsx` → `temPermLiberar`). Usa `usuario.permissoes` cru, não `permissoesEfetivas`.
- **No banco** (migração 121, `pedidos_compra_tenant` / `pedidos_compra_item_tenant`): só checagem por tenant (`cci_is_admin() or chave_api_id = jwt or cci_pode_ver_cliente(cliente_id)`). **Não há** checagem de `compras_liberar` nem de transição de status. A liberação é controlada só pela interface (inferência).
- A migração 086 nasceu com a policy allow-all `"todos"`; a 121 a removeu.

**Fluxo**
1. **Lista** (`ClienteCompras.jsx`): `listarPedidos({ clientesIds, chaveApiId })`, com filtro por status e busca.
2. **Novo pedido** (`ModalNovoPedido.jsx`):
   - o usuário escolhe empresa e fornecedor (catálogos do Autosystem);
   - as sugestões vêm de `buscarEstoqueAnalise` com parâmetros **fixos** 90 / 7 / 30 / 90 e mostram só itens `ruptura | critico | baixo`;
   - quantidade sugerida = `ceil(sugestaoCompra)`, com mínimo 1;
   - cada item grava um retrato: `estoque_atual`, `status_estoque`, `cobertura_dias`.
3. **Validação** (`validar`): empresa, fornecedor, ao menos 1 item e cada item com código e quantidade > 0.
4. **Salvar**: `criarPedido` (status `rascunho`) → `adicionarItem` para cada item → opcionalmente `enviarParaLiberacao`. Não há transação (inferência).
5. **Enviar** (`enviarParaLiberacao`): exige ao menos 1 item → `aguardando_liberacao`, grava `enviado_em`. Só aparece em `rascunho`.
6. **Liberar** (`ModalDetalhePedido.confirmarLiberacao` → `liberarPedido`):
   - item marcado vira `liberado` com a quantidade informada; desmarcado vira `recusado` com quantidade 0;
   - se nenhum for marcado, pede `confirm` de recusa total;
   - os updates dos itens não verificam erro.
7. **Excluir** (soft delete, migração 087): `status='excluido'`, `excluido_em`, `excluido_por`, em qualquer status. `removerPermanentemente` existe ("apenas admin / manutenção") sem uso verificado.

**Transições de status** (`pedidosCompraService.js` → `STATUS`, `liberarPedido`)
- `rascunho` → `aguardando_liberacao`.
- `aguardando_liberacao` → um destes, conforme a liberação:
  - `recusado`, se todos os itens foram recusados;
  - `liberado_total`, se todos foram liberados com quantidade liberada ≥ quantidade solicitada;
  - `liberado_parcial`, nos demais casos.
- Qualquer status → `excluido`.
- `concluido` ("compra efetivada") é **planejado / não implementado**: o comentário diz "concluido (futuro)" e nenhum código grava esse status.
- Status do item: `pendente | liberado | recusado`.

**Totais** (`recalcularTotais`, calculados no cliente)
- `total_solicitado = Σ custo_unitario × quantidade_solicitada`
- `total_liberado = Σ custo_unitario × quantidade_liberada`
- Ambos arredondados a 2 casas.

**`autosystem-compras-fornecedor`.** Não faz parte do módulo de pedidos: alimenta a aba Compras do Fluxo de Caixa (`src/pages/RelatorioFluxoCaixa.jsx`).
- Compra = `movto` com `conta_creditar = '2.1.1%'` e `conta_debitar = '1.4%'`.
- Data de pagamento = `movto.child`; `child = 0` significa título em aberto.
- Exige `empresa_codigos`, `data_de` e `data_ate`.

### 6.4 Fora de escopo
- `supabase/migrations/193_tarefas_pedidos.sql` trata de pedidos de prazo e reabertura de **Tarefas** (`cci_tarefa_pedido`), não de compras.

## 7. Contratos e Propostas

> Escopo: catálogo de serviços, propostas comerciais (calculadora e consultiva, link público, aceite), contratos (motor de cláusulas, Anexo I/II, variáveis, rascunhos). Tudo é **ferramenta interna da CCI (admin)**, exceto a página pública `/proposta/:token`.
> Convenções: **[impl]** = implementado com evidência no código; **[planejado]** = há estrutura/comentário, mas não há fluxo que use; **(inferência)** = dedução minha a partir do código, não regra escrita.

### 7.0 Permissões e segurança (vale para toda a seção 7)

| Camada | Regra | Evidência |
|---|---|---|
| Rota | `/admin/contratos` exige a permissão admin `contratos` (`RequirePermissaoAdmin permissao="contratos"`). | `src/App.jsx` (rota `/admin/contratos`); catálogo `PERMISSOES_ADMIN` → `{ key: 'contratos', grupo: 'Financeiro' }` em `src/services/usuariosSistemaService.js` |
| Migração da permissão | Antes era aberta a todo admin. A migration 236 **acrescenta `contratos` a todos os admins N2** que ainda não a tinham; N1 perde o acesso (a CCI libera pela tela de acessos); N3 tem tudo automaticamente. | `supabase/migrations/236_permissao_contratos_n2.sql`; `expandirSessaoAdmin()` (N3 = todas as permissões) em `usuariosSistemaService.js` |
| Banco (RLS) | `cci_contratos`, `cci_propostas`, `cci_proposta_itens`, `cci_servicos_oferecidos`: `for all using (cci_is_admin()) with check (cci_is_admin())`, `revoke all ... from anon`. `cci_clausulas` e `cci_config_empresa`: idem (admin-only). `cci_proposta_aceites`: só `select` para admin. `cci_custo_funcionario_param`: `select`/`update` só admin. | `115_rls_b1_admin_only.sql`, `163_clausulas.sql`, `160_config_empresa.sql`, `183_proposta_aceite.sql`, `191_proposta_custo_funcionario.sql` |
| Observação | A permissão `contratos` **não** é verificada no RLS — qualquer admin (mesmo N1 sem `contratos`) passa no `cci_is_admin()`. O bloqueio por permissão é só de UI/rota (inferência a partir do RLS acima e da 236, que só altera arrays de permissões). | idem |
| Acesso público | A página `/proposta/:token` não tem guard (sem login). Lê/aceita **somente** via RPCs `SECURITY DEFINER` (`cci_proposta_publica`, `cci_proposta_aceitar`) com `grant execute ... to anon, authenticated`; a tabela `cci_propostas` continua admin-only. | `src/App.jsx` (rota `/proposta/:token`); migrations 180–183, 191 |

Tela: `src/pages/Contratos.jsx` com abas `ativos`, `rascunhos`, `propostas`, `servicos`, `clausulas`, `empresa` (const `TABS`). A aba **"Ativos" é um placeholder** ("Liste aqui os contratos em vigor…") → **[planejado / não implementado]** (`Contratos.jsx`, componente `Placeholder`).

---

### 7.1 Catálogo de serviços oferecidos

**Objetivo.** Centralizar os serviços da CCI (nome, descrição, categoria, valor de referência, periodicidade, forma de cobrança) para alimentar propostas e contratos sem redigitação (`091_servicos_oferecidos.sql`, comentário de cabeçalho).

**Dados e domínios [impl]**
- `categoria` ∈ `consultoria | bpo | fiscal | tecnologia | treinamento | outro` (default `outro`) — CHECK em `091_servicos_oferecidos.sql`; espelhado em `CATEGORIAS` de `src/services/servicosOferecidosService.js`.
- `periodicidade` ∈ `mensal | anual | unico` (default `mensal`) — CHECK em 091; `PERIODICIDADES` no service.
- `tipo_valor` ∈ `fixo | unitario` (default `fixo`) + `unidade` (texto livre, só relevante p/ unitário) — `093_servicos_oferecidos_unitario.sql`; `TIPOS_VALOR` no service. Regra documentada: **fixo** = valor total no período (quantidade sempre 1); **unitário** = valor por unidade, multiplicado pela quantidade da proposta.
- `contrato_meta` (jsonb) com `escopo`, `limitacoes`, `obrigacoes_*`, `envolve_dados_pessoais`, `clausula_chaves` — alimenta o motor de cláusulas (`162_servicos_contrato_meta.sql`).
- `ativo` (soft delete) preserva histórico em propostas/contratos (comentário em 091).

**Fluxo / funções [impl]** — `servicosOferecidosService.js`: `listarServicos({apenasAtivos})` (ordena por categoria, nome), `salvarServico` (insert/update), `alternarAtivo`, `excluirServico` (delete físico; UI pede `confirm` — `AbaServicos` em `Contratos.jsx`).

**Por que a categoria importa no contrato [impl]**
- `sugerirTipoContrato(itens)` (`src/lib/contratos/motor.js`): se **todos** os itens têm categoria `consultoria` → contrato tipo `consultoria`; caso contrário → `bpo`.
- A cláusula `consultoria_entrega_relatorios` (entrega de DRE/Fluxo até o dia X) só entra com `condicao = {modo:'categoria', valor:'consultoria'}` → **"relatórios só consultoria"**: contrato só de BPO não promete DRE/Fluxo (`242_contratos_relatorios_so_consultoria.sql`, mantido em `243_contratos_estrutura_mercado.sql`).

> ⚠ **Divergência de referência:** a migration `175_categoria_servicos.sql` **não** trata da categoria do catálogo de serviços. Ela amplia os CHECKs de `as_rede_grupo_produto.categoria` e `mapeamento_vendas_autosystem.categoria` para incluir `'servicos'` (classificação de grupos de produto Autosystem). As categorias `bpo/consultoria` do catálogo vêm da migration **091**.

---

### 7.2 Propostas comerciais

**Objetivo.** Montar uma oferta (serviços + valores + validade), compartilhá-la por link público, colher o aceite com prova e convertê-la em contrato rascunho.

#### 7.2.1 Modelos de proposta [impl]
`cci_propostas.modelo` ∈ `calculadora` (default) | `consultiva` (`182_proposta_modelo_consultiva.sql`).
- **Calculadora:** lista de itens (`cci_proposta_itens`) com snapshot do serviço (nome, descrição, categoria, periodicidade, tipo_valor, unidade, quantidade, valor_unitario) — `092_propostas.sql`, `094_proposta_itens_unitario.sql`.
- **Consultiva:** documento em markdown (`conteudo_md`) + bloco "Investimento" (`investimento_valor`, `investimento_periodicidade` ∈ `mensal|anual|unico`, CHECK `cci_propostas_inv_per_chk`). Sem itens.

#### 7.2.2 Validações no cadastro [impl]
`ModalProposta.handleSubmit` (`src/pages/contratos/AbaPropostas.jsx`):
- Calculadora sem itens → bloqueia ("Adicione pelo menos um item à proposta.").
- Consultiva sem `conteudo_md` → bloqueia ("Escreva o conteúdo da proposta (markdown).").
- Consultiva salva com `itens = []`.
- Seleção de cliente só entre clientes com `status === 'ativo'`; prospect (sem `cliente_id`) é permitido (`cliente_nome not null`, `cliente_id` opcional — `092_propostas.sql`).
- Item avulso permitido (`adicionarItemAvulso`: `servico_id null`, `categoria 'outro'`, `fixo`, `mensal`).
- Desconto R$ e desconto % são mutuamente exclusivos na UI: editar um zera o outro (inputs `desconto_valor`/`desconto_percentual` em `ModalProposta`).

`salvarProposta(proposta, itens)` (`src/services/propostasService.js`):
- Saneia `cliente_id`, `criada_por`, `token` vazios → `null`; `valida_ate ''` → `null`; `investimento_valor` vazio → `null`.
- **Recalcula totais no servidor-cliente** a partir dos itens ("não confia no que vem do front") e grava `valor_subtotal`/`valor_total`.
- Edição: apaga todos os itens e recria (estratégia MVP, comentário no código).
- Cada item: `quantidade = Number(q) || 1`, `valor_total = (Number(q) || 1) × valor_unitario`, `periodicidade` default `mensal`, `tipo_valor` default `fixo`.

#### 7.2.3 Fórmula de preço da proposta (explícita)

**(a) Admin — `calcularTotais(itens, descontoValor, descontoPercentual)`** (`propostasService.js`) [impl]:
```
subtotal  = Σ_itens ( quantidade_i × valor_unitario_i )          // quantidade vazia conta 0 aqui
desconto  = descontoValor            se descontoValor > 0
          = subtotal × descontoPercentual / 100   caso contrário
total     = max(0, subtotal − desconto)
```
- Não distingue periodicidade (mensal/anual/único somam juntos) nem fixo/unitário.
- `valor_total` de cada item gravado = `(quantidade || 1) × valor_unitario` (`salvarProposta`).

**(b) Consultiva — `valorDaProposta(proposta)`** (`src/services/contratosService.js`) [impl]:
```
valor        = investimento_valor        (0 se vazio)
periodicidade = investimento_periodicidade (default 'mensal')
```
Para calculadora: `valor = valor_total`, `periodicidade = 'mensal'`. Usado no KPI "Valor aceito" (Σ `valorDaProposta(p).valor` das propostas `aceita`, `AbaPropostas.jsx` → `totaisPorStatus`) e na conversão em contrato.

**(c) Página pública — calculadora interativa** (`src/pages/PropostaPublica.jsx`, `baseItem` e `totais`) [impl]:
```
q_i   = quantidade escolhida pelo cliente   se tipo_valor = 'unitario'  (inicial = quantidade da proposta ou 1; mínimo 0)
      = quantidade da proposta (ou 1)       se tipo_valor = 'fixo'
base_i = valor_unitario_i × q_i            (só itens com o switch "ativo"; todos começam ativos)

mensal = Σ base_i  (periodicidade 'mensal' ou vazia)
anual  = Σ base_i  (periodicidade 'anual')
unico  = Σ base_i  (periodicidade 'unico')
d      = desconto_percentual / 100

Valor mensal estimado (mensalMedio) = (mensal + anual / 12) × (1 − d)
Total anual exibido                 = anual × (1 − d)
Total único exibido                 = unico          // sem desconto
```
- Itens anuais são **rateados por 12** no valor mensal ("inclui serviços anuais rateados no mês").
- O cliente pode desligar serviços e mudar quantidades, mas **isso não é gravado** (a página é read-only; o aceite registra só a proposta — `cci_proposta_aceitar` não recebe itens/quantidades).

**(d) Argumento "custo mensal de um funcionário"** (opcional por proposta: `mostrar_custo_funcionario`, só na calculadora) — `src/utils/custoFuncionario.js` → `calcularCustoFuncionario(salario, params)`; parâmetros globais em `cci_custo_funcionario_param` (linha única id=1; `191_proposta_custo_funcionario.sql`). Defaults: salário mínimo 1621,00; periculosidade 30%; assiduidade 10%; INSS empresa 20%; FGTS 8%; RAT 3%; Terceiros 5,8%; VT 52 × 4,50; desconto VT 6%; alimentação 373,41. Todas as parcelas arredondadas a 2 casas (`r2`):
```
contratual     = max(0, salário informado)                 (input inicia no salário mínimo)
periculosidade = contratual × pct_periculosidade
assiduidade    = contratual × pct_assiduidade
bruto          = contratual + periculosidade + assiduidade
vtTotal        = vt_unidades × vt_valor_unitario
vtDesconto     = min(vtTotal, contratual × pct_desconto_vt)
salarioLiqVT   = bruto − vtDesconto
fgts           = bruto × pct_fgts
inssEmpresa    = bruto × pct_inss_empresa
rat            = contratual × pct_rat
terceiros      = contratual × pct_terceiros
13º = férias   = bruto / 12 ;  1/3 férias = férias / 3
baseProv       = 13º + férias + 1/3
provX          = baseProv × pct_X   (X = FGTS, INSS empresa, RAT, Terceiros)

TOTAL = salarioLiqVT
      + (fgts + inssEmpresa + rat + terceiros)
      + (vtTotal + valor_alimentacao)
      + (13º + férias + 1/3 + provFGTS + provINSS + provRAT + provTerceiros)
```
Comparação exibida (`src/components/contratos/ArgumentoCustoFuncionario.jsx`): `vezes = TOTAL / salário`; `pct = mensalMedio_da_proposta / TOTAL × 100`. `pct_inss_empregado` é informativo (não entra no total). A RPC pública só devolve os parâmetros quando `mostrar_custo_funcionario = true` (191).

#### 7.2.4 Link público, validade e expiração [impl]
- `gerarLinkPublico(id)` (`propostasService.js`): cria `token = crypto.randomUUID()` só se ainda não houver; link = `${origin}/proposta/${token}` (`montarLinkPublico`). Token único quando presente (`idx_propostas_token`, 180).
- `cci_proposta_publica(p_token)` (versão vigente = 191): token inexistente → `NULL` ("Proposta indisponível"); **`valida_ate < current_date` → só `{expirada:true, valida_ate}`** (sem serviços/valores — 181); caso contrário devolve campos não sensíveis (sem CNPJ/e-mail do cliente), itens ordenados, `status`, `aceito_em`, campos da consultiva e, se ligado, `custo_funcionario`.
- Status `expirada` existe no CHECK (`092`) e em `STATUS`, mas **nenhum código grava `status='expirada'`**; a expiração é avaliada pela data (`valida_ate`) — (inferência a partir de busca no código; só `alterarStatus` grava status e a UI não oferece "expirar").

#### 7.2.5 Aceite pelo cliente (com prova) [impl]
`AceiteProposta` (`PropostaPublica.jsx`) → `coletarDadosAceite()` (data/hora do cliente, user-agent, plataforma, idioma, tela/viewport, fuso, URL, referrer, geolocalização com `enableHighAccuracy`, timeout 8 s; status `ok|negada|erro|indisponivel`) → `aceitarPropostaPublica(token, dados)` → RPC `cci_proposta_aceitar` (183):
1. Token não encontrado → `{ok:false, erro:'nao_encontrada'}`.
2. `valida_ate < current_date` → `{ok:false, erro:'expirada'}`.
3. `status ∈ {aceita, convertida}` → idempotente `{ok:true, ja_aceita:true}`.
4. `status = 'rejeitada'` → `{ok:false, erro:'rejeitada'}`.
5. Senão: captura IP (`x-forwarded-for` 1º item → `x-real-ip` → `cf-connecting-ip`) e user-agent **no servidor**; `update status='aceita', aceita_em=now()`; insere `cci_proposta_aceites (ip, user_agent, dados)`.
- Observação: a RPC não exige `status='enviada'` — uma proposta em `rascunho` (ou com status `expirada` mas sem `valida_ate` vencida) com link gerado pode ser aceita pelo link (inferência a partir do corpo da RPC).
- Admin vê os comprovantes em `ModalAceites` (`listarAceites`, ordenado por `aceito_em desc`).

#### 7.2.6 Excluir aceitação e exclusão de proposta [impl]
- `excluirAceitacao(propostaId)` → RPC `cci_proposta_aceite_excluir` (184): exige `cci_is_admin()`; apaga todos os `cci_proposta_aceites` da proposta e reverte **somente se `status='aceita'`** para `enviada` (zera `aceita_em`). Botão só aparece com `status === 'aceita'` (`ModalAceites`, footer).
- Exclusão: trigger `trg_propostas_bloqueia_delete_aceita` (185) impede `DELETE` com `status='aceita'` ("exclua a aceitação antes"); a UI repete a regra (`remover` em `AbaPropostas.jsx`) e pede `confirm`. Itens caem em cascata. Propostas `convertida` **podem** ser excluídas (trigger só olha `aceita`); contratos ficam com `proposta_id = null` (`on delete set null`, 105).

#### 7.2.7 Transições de status da proposta
Domínio (CHECK 092): `rascunho | enviada | aceita | rejeitada | expirada | convertida`. `alterarStatus(id, novo)` (`propostasService.js`) grava carimbos: `enviada_em`, `aceita_em`, `rejeitada_em`. **Não há validação de transição no service nem no banco** — as regras abaixo são da UI (`AbaPropostas.jsx`, coluna de ações) e das RPCs.

| De | Para | Quem/onde | Status |
|---|---|---|---|
| (novo) | `rascunho` | criação (`estadoInicial`) | [impl] |
| `rascunho` | `enviada` | botão "Marcar como enviada" | [impl] |
| `enviada` | `aceita` | botão "Aceitar" (admin, sem prova) ou RPC pública `cci_proposta_aceitar` (com prova) | [impl] |
| `enviada` | `rejeitada` | botão "Rejeitar" | [impl] |
| `aceita` | `enviada` | RPC `cci_proposta_aceite_excluir` | [impl] |
| qualquer salva | `convertida` | "Converter em contrato" (`ModalConverter.gerar`) | [impl] |
| — | `expirada` | nenhum fluxo grava | [planejado/não usado] |

- "Converter em contrato" aparece no modal de edição para **qualquer proposta já salva** (`{propostaId && ...}`), sem checar status, e pode ser repetido (gera contratos duplicados) — inferência a partir do código do botão e de `ModalConverter`.

---

### 7.3 Conversão proposta → contrato rascunho [impl]

`ModalConverter.gerar` (`AbaPropostas.jsx`):
- **Proposta de rede** (`proposta.empresas` jsonb não vazio, `106_proposta_empresas.sql`: `[{nome, cnpj, cliente_id, total, itens}]`): o admin marca empresas (todas por padrão; ao menos uma obrigatória) → `criarDeEmpresa(proposta, emp)` por empresa: título = título da proposta com "Proposta"→"Contrato" e sem o sufixo "— rede…", + " — {empresa}"; `valor_total = emp.total`; `itens = emp.itens`.
- **Proposta simples** → `criarDeProposta(proposta)`: `valor_total = valorDaProposta(p).valor`; itens = itens da proposta, ou, na **consultiva**, um item sintético `{nome: título, periodicidade: investimento_periodicidade, tipo_valor:'fixo', quantidade:1, valor_unitario = valor_total = investimento}` (`itensDaProposta`; sem item se investimento = 0).
- Ao final: `alterarStatus(proposta.id, 'convertida')`.
- `criarContrato(...)` grava `status='rascunho'`, `conteudo = { itens, clausulaIds, geradoEm }` (`clausulaIds` = legado por nome, `idClausulaPorNome` em `src/data/clausulasContrato.js`; a seleção real é do motor).
- ⚠ Não encontrei no frontend atual nenhum código que **grave** `cci_propostas.empresas` (só leitura em `ModalConverter` e `atualizarRascunho`). A calculadora de precificação que o preenchia (`cci_precificacao_vinculo`, migration 103) não tem consumidor em `src/` — (inferência por busca).

---

### 7.4 Contratos — motor de cláusulas

**Objetivo.** Gerar o contrato a partir dos serviços contratados com o princípio "**serviço contratado → cláusula aplicável**", sem valores comerciais embutidos no texto (vêm de variáveis da config) — cabeçalho de `src/lib/contratos/motor.js`.

#### 7.4.1 Pipeline (`montarDocumento`, `motor.js`) [impl]
1. `resolverContexto(itens, servicosMeta)` → `categorias` (dos itens/serviço), `servicoChaves` (de `contrato_meta.clausula_chaves`; se vazio, **fallback por nome** `NOME_PARA_CHAVE`: `fatur|boleto`→faturamento; `nota` (exceto `fatur`)→lançamento de notas; `bancár`→conciliação bancária; `caixa` (exceto "fluxo de caixa")→conciliação de caixas; `estoque|lmc`→estoques/LMC; `contas a pagar`; `frota`→cartões frota) e `flags` (`envolve_dados_pessoais`).
2. `selecionarClausulas(catalogo, ctx)` → cláusulas `ativo` cuja `condicao.modo` é satisfeita (`sempre`; `categoria` = valor ∈ categorias; `servico` = chave ∈ servicoChaves; `flag` = flag ativa), ordenadas por `ordem` (default 100). Modo desconhecido → não entra (`clausulaAplicavel`).
3. `construirValores(...)` → mapa de variáveis (7.4.3).
4. `preencherBlocos` → substitui `{{var}}` em subtítulos, parágrafos, listas e tabelas; variável sem valor permanece visível e entra em `faltantes`.
5. `validarContrato` → erros (bloqueiam emissão) e avisos.
6. Saída: `tipo`, `titulo`, `preambulo`, `clausulas` (corpo), `anexoServicos` (Anexo I), `quadroPrecos` (Anexo II), `validacao`.

Carregamento (`montarDocumentoDeContrato`, `src/lib/contratos/gerarContrato.js`): config da empresa (`obterConfigEmpresa`), cláusulas **ativas** (`listarClausulas({apenasAtivas:true})`), catálogo de serviços (metadados), cliente (`buscarCliente`, se houver vínculo). **Precedências:**
- CONTRATANTE = cadastro do cliente ⟵ sobreposto por `conteudo.contratante` (só campos não vazios) ⟵ `cliente_nome`/`cliente_cnpj` do contrato.
- Texto de cláusula = `conteudo.clausulasEditadas[chave]` (editado só neste contrato) ⟵ catálogo.
- Regras = `mesclarRegras(config.regras, conteudo.condicoes)` (condições do contrato sobrepõem por campo).
- Tipo = `conteudo.tipo_contrato` ou sugerido (`resolverTipoContrato`).

#### 7.4.2 Corpo × Anexo I × Anexo II (estrutura de mercado — migration 243, commit fefcb8b) [impl]
- **Corpo:** só cláusulas gerais/jurídicas/comerciais. `clausulaDeAnexo(c)` = `tipo === 'servico'` **e** `condicao.modo === 'servico'` → essas saem do corpo.
- **Anexo I — Descrição dos Serviços:** um bloco por item contratado (`nome`, `descricao`) com as cláusulas de condições específicas que aquele serviço ativou; cada cláusula aparece **uma única vez**, no primeiro serviço que a ativa (`usadas`).
- **Anexo II — Quadro de Preços:** `montarQuadroPrecos(itens, valorTotal)` (ver 7.4.4). O marcador legado `{{quadro_precos}}` dentro de cláusula ainda é substituído pela tabela, mas em 243 a cláusula `geral_preco_pagamento` já não o contém.
- A antiga cláusula `geral_servicos_contratados` foi desativada (`ativo=false`) — "virou o Anexo I" (243).
- `consultoria_entrega_relatorios` tem `tipo='servico'` mas `modo='categoria'` → fica **no corpo** (não é de anexo).
- Cláusulas do catálogo após 243 (ordem): `geral_objeto` (10), `geral_prazos_entregas` (20), `consultoria_entrega_relatorios` (25, só consultoria), obrigações contratada/contratante (30/31), `geral_acessos` (35), `geral_servicos_adicionais` (40), condições específicas `servico_*` (41–47, Anexo I), `geral_preco_pagamento` (50), `geral_reajuste` (55), `geral_vigencia` (60), `geral_suspensao` (65), `geral_rescisao` (70), `geral_responsabilidade` (75), `geral_vinculo` (78), `geral_confidencialidade` (80), `geral_lgpd` (82, flag dados pessoais), `geral_nao_aliciamento` (84: 12 meses após o término), `geral_comunicacoes` (86), `geral_disposicoes` (90), `geral_foro` (99).
- Testes do motor confirmam: nenhuma condição de serviço no corpo; Anexo I com um bloco por serviço; quadro montado; cláusula de preço remete ao Anexo II; sem texto comercial ("Benefícios") — `src/lib/contratos/motor.test.mjs`, cenário K.

#### 7.4.3 Variáveis/placeholders e como são resolvidas (`construirValores`) [impl]
Valores vazios **não entram** no mapa → a variável vira "faltante" e bloqueia a emissão.

| Variável | Origem |
|---|---|
| `contratada.razaoSocial / cnpj / endereco / representante / representanteCpf / representanteCargo` | `cci_config_empresa` (razão social → fallback nome fantasia; endereço montado por `montarEndereco`: "endereço, nº · compl. · bairro · cidade - UF · CEP") |
| `contratante.*` (mesmos campos) | CONTRATANTE mesclado (7.4.1) |
| `contrato.numero` | `contrato.numero` ou 8 primeiros chars do id |
| `contrato.data` | `dataContratoExtenso`: `conteudo.dataContrato` (escolhida no rascunho) ou `geradoEm`, por extenso pt-BR |
| `contrato.valorTotal` | `formatarMoeda(valor_total)` |
| `contrato.precoDescricao` / `contrato.precoVariavel` | 7.4.4 |
| `contrato.natureza` / `contrato.finalidade` | `TIPOS_CONTRATO[bpo|consultoria]` |
| `servicos` | nomes dos itens separados por "; " |
| `vigencia.descricao` | `descreverVigencia`: determinado → "pelo prazo de N meses… [renovando-se automaticamente…]"; senão "prazo indeterminado" |
| `reajuste.indice` / `reajuste.periodicidade` | config: índice; periodicidade 12 → "período de 12 (doze) meses", 6 → "período de 6 (seis) meses", outro → "período de N meses" |
| `rescisao.avisoPrevio` | "`aviso_previo_dias` dias" |
| `entregas.diaEnvioDocumentos` | config ou **5** |
| `entregas.diaRelatorios` | config ou **10** |
| `entregas.prazoRetorno` | horas da config ou **24** → "24 (vinte e quatro) horas" / "48 (quarenta e oito) horas" / "N horas" |
| `pagamento.vencimentoDia`, `pagamento.forma`, `pagamento.encargosAtraso` | config (texto livre) |
| `foro.comarca`, `foro.uf` | config |
| `lgpd.papel` | `lgpd.papel_contratada` |

Substituição: regex `{{ chave.com.pontos }}` (`substituirTexto`).

#### 7.4.4 Preço no contrato: fixo + variável [impl] (migration 241)
Definições (`motor.js`): `ehUnitario(i) = tipo_valor === 'unitario'`; `totalItem(i) = valor_total || quantidade × valor_unitario`.
- **Só itens fixos:** `precoDescricao` = "…pagará o valor total mensal de {valorTotal}, conforme o Anexo II…"; `precoVariavel` = null → o parágrafo `{{contrato.precoVariavel}}` **é removido** do corpo (filtro em `montarDocumento`).
- **Com itens unitários:** `fixo = Σ totalItem(itens fixos)`; texto: "pagará mensalmente… a parcela fixa de {fixo}, acrescida da parcela variável correspondente à **quantidade efetivamente executada no mês** de cada serviço cobrado por unidade, multiplicada pelo respectivo valor unitário…". `precoVariavel`: quantidades do Anexo II são **estimativas** que "não limitam nem garantem a cobrança"; valor mensal estimado = `valorTotal`; cobrança pelo realizado, apurado pela CONTRATADA.
- **Quadro de preços (Anexo II)** — colunas `Serviço | Forma de cobrança | Preço | Valor mensal` (ou `Referência mensal` se houver variável):
  - unitário: `Variável, por {unidade}` | `{unit} por {unidade}` | `Estimativa: {q} {unidade(s)} = {totalItem}`
  - fixo: `Fixo mensal|anual|em parcela única` | `totalItem || unit` | idem
  - linha final: `Valor total mensal` (ou `Valor mensal estimado`) = `valorTotal` do contrato se houver; senão `Σ totalItem`.
- Edição de serviços no rascunho (`atualizarServicosContrato`, `contratosService.js`): fixo ⇒ `quantidade = 1`; unitário ⇒ `quantidade || 1`; `valor_total_item = round2(unit × qtd)`; `valor_total do contrato = round2(Σ valor_total_item)`.

#### 7.4.5 Reajuste, encargos, prazos e rescisão [impl — apenas como texto contratual]
- **Reajuste** (`geral_reajuste`, 243): "reajustados a cada {periodicidade}, pela variação acumulada do {índice} no período, ou, na falta/extinção, por índice oficial substituto; partes podem negociar condição diversa". Índices oferecidos na config: **IPCA, IGP-M, INPC**; periodicidade em meses (placeholder 12) — `AbaConfigEmpresa.jsx`. **Não existe cálculo de reajuste no sistema** (nenhuma função aplica índice a valores) → [planejado/não implementado como cálculo]. `data_base` e `negociavel` aparecem só no comentário de `160_config_empresa.sql`, sem uso no motor.
- **Encargos de atraso:** texto livre (`pagamento.encargos_atraso`; placeholder "multa de 2% e juros de 1% ao mês") — não há cálculo de multa/juros.
- **Prazos** (`geral_prazos_entregas`, 243): documentos do mês até o dia `diaEnvioDocumentos` do mês seguinte; **retorno recíproco** — "As partes deverão responder uma à outra… no prazo máximo de {prazoRetorno}" (a CONTRATANTE sobre dúvidas/inconsistências; a CONTRATADA sobre dúvidas da CONTRATANTE) — introduzido em `195_contratos_retorno_reciproco.sql`; atraso/incompletude da CONTRATANTE prorroga proporcionalmente os prazos da CONTRATADA.
- **Relatórios (só consultoria):** DRE e Fluxo até o dia `diaRelatorios` do mês subsequente, condicionado aos trabalhos da CONTRATANTE; Fluxo depende de lançamentos/conciliações corretos (242/243).
- **Serviços adicionais:** só com autorização prévia e expressa por escrito (inclusive e-mail/app), cobrados com a mensalidade subsequente (194/243).
- **Rescisão** (`geral_rescisao`, 194→243): qualquer parte cancela **a qualquer tempo, sem multa**, com aviso prévio de `{avisoPrevio}`; durante o aviso, serviços continuam e a mensalidade é cobrada **proporcional aos dias do aviso em cada mês**; rescisão de pleno direito por descumprimento essencial não sanado; entrega de posição/documentos em até 10 dias e revogação de acessos. A migration 194 **remove `rescisao.multa_descricao`** da config.
- **Suspensão** (`geral_suspensao`): CONTRATADA pode suspender, com comunicação prévia, por inadimplência ou descumprimento relevante.

#### 7.4.6 Validação pré-emissão (`validarContrato`) [impl]
Erros que **bloqueiam** o envio para assinatura:
- CONTRATADA sem razão social, CNPJ, representante ou CPF do representante.
- CONTRATANTE sem nome/razão social, sem CNPJ/CPF, sem representante ou sem CPF do representante.
- Nenhum serviço; ou `Σ (valor_total || qtd × unit) ≤ 0`.
- Regras ausentes: vigência (`tipo`), índice de reajuste, foro (comarca **e** UF), dia de vencimento, forma de pagamento.
- Qualquer variável `{{…}}` sem valor nas cláusulas selecionadas.
- Nenhuma cláusula selecionada.

Avisos (não bloqueiam): cada cláusula com `revisar_juridico = true` ("requer revisão jurídica antes da emissão").
- Regra declarada: "NENHUM valor é semeado" na config — sem preenchimento, a validação aponta o que falta (`160_config_empresa.sql`).
- O bloqueio é aplicado na **UI** (`AbaRascunhos.enviar` monta o documento e só chama `alterarStatus(id,'enviado')` se `validacao.ok`); `contratosService.alterarStatus` **não valida** (inferência: um chamador direto poderia mudar o status).

---

### 7.5 Rascunhos e "Atualizar rascunho"

**Lista** (`AbaRascunhos`): contratos com status `rascunho` ou `enviado`. Ações: ver/imprimir (`window.print()` — "Imprimir / Salvar PDF"), enviar p/ assinatura (só `rascunho`), excluir (com `confirm`; sem bloqueio por status no service/banco).

**Edições permitidas somente com `status === 'rascunho'`** (cada função relê o contrato e lança erro caso contrário — `contratosService.js`):
- `atualizarServicosContrato` (Editar serviços; recalcula valor, 7.4.4).
- `atualizarContratante` (Dados da contratante — campos `CAMPOS_CONTRATANTE`; vazio→null; UF maiúscula; CNPJ também atualiza `cliente_cnpj`; opção `atualizarCliente` grava no cadastro `clientes` vinculado).
- `atualizarTipoContrato` (`bpo|consultoria` → título, preâmbulo, natureza).
- `atualizarCondicoesContrato` (Dados do contrato: grupos `vigencia, reajuste, rescisao, entregas, pagamento, foro`; só campos preenchidos ou booleanos são guardados; `data` troca a data do contrato).
- `atualizarClausulaContrato` (texto de uma cláusula só neste contrato; `null` restaura o padrão).
- `atualizarRascunho` (abaixo).

**`atualizarRascunho(id)`** (commit a98a734) [impl]:
1. Exige `status='rascunho'`.
2. Se há `proposta_id` e a proposta ainda existe:
   - proposta de rede → acha a empresa por `cliente_id`, ou CNPJ (só dígitos), ou nome (case-insensitive); **se não achar, erro** "Não encontrei esta empresa na proposta de rede de origem."; itens e `valor_total = emp.total`;
   - senão → `itensDaProposta` e `valor_total = valorDaProposta().valor`.
   Sem proposta (ou excluída) → mantém itens/valor atuais.
3. Reaplica o **cadastro de serviços** a cada item (casamento por `servico_id`, senão por nome normalizado): grava `servico_id` e `categoria` do catálogo.
4. **Detalhamento (descrição):** se o item anterior tinha `descricao_editada` → mantém a descrição editada; senão catálogo > proposta.
5. Recalcula `clausulaIds` (legado) e grava `conteudo` + `valor_total`.
6. **Preservados:** `conteudo.contratante`, `condicoes`, `dataContrato`, `tipo_contrato`, `clausulasEditadas` (spread de `conteudo`).
A UI explica a regra num `confirm` diferente conforme haja ou não proposta vinculada (`AbaRascunhos.jsx`, `atualizarRascunho`).

---

### 7.6 Status do contrato

Domínio (CHECK `105_contratos.sql`; `STATUS_CONTRATO` em `contratosService.js`): `rascunho | enviado | assinado | ativo | cancelado`. `alterarStatus` grava `enviado_em` (enviado) e `assinado_em` (assinado).

| De | Para | Onde | Status |
|---|---|---|---|
| (conversão) | `rascunho` | `criarContrato` | [impl] |
| `rascunho` | `enviado` | `AbaRascunhos.enviar` (com validação) | [impl] |
| `enviado` | `assinado` / `ativo` / `cancelado` | **sem botão/fluxo na UI**; aba "Ativos" é placeholder | [planejado/não implementado] |

- Imutabilidade/versionamento: `CONTRATO_IMUTAVEL_STATUS = ['assinado','ativo']`, `contratoImutavel()`, `proximaVersao()` existem e são testados (`motor.test.mjs`, cenários I/J), mas **não são chamados** fora do motor; comentário cita "nova versão/aditivo (Fase 2)" → [planejado]. Na prática, a imutabilidade vigente é "só rascunho é editável" (checagens do service).
- `enviado` não volta a `rascunho` por nenhum fluxo de UI (inferência).

---

### 7.7 Catálogo de cláusulas e config da empresa [impl]
- `cci_clausulas` (163): `chave` única, `corpo` (blocos `subtitulo|paragrafo|lista|tabela|marcador`), `tipo` ∈ `objeto, servico, geral, pagamento, juridica, lgpd, encerramento`, `obrigatoria`, `condicao`, `ordem`, `ativo`, `variaveis`, `revisar_juridico`, `versao`.
- `listarClausulas` semeia automaticamente se a tabela estiver vazia (`seedSeVazio`, a partir de `src/data/clausulasSeed.js`); `restaurarPadroes` faz upsert por `chave` de todas as padrão **sem remover** as customizadas (`clausulasService.js`). As migrations 194/195/241/242/243 "espelham" o seed no banco.
- `cci_config_empresa` (160): singleton `id=1`; dados da CONTRATADA + `regras` jsonb (`vigencia, reajuste, rescisao, foro, pagamento, lgpd`, + `entregas` usado pelo motor).

### 7.8 Cobrança do BPO — demonstrativo mensal (272–275, DECISIONS D38 a D40) [impl]

**Objetivo.** Gerar, por empresa (CNPJ) e por mês, o demonstrativo que o contrato de BPO manda enviar ao cliente: parcela fixa + contas bancárias conciliadas + relação das notas lançadas. Tela `/admin/cobranca-bpo` (menu Administrativo › "Cobrança do BPO", permissão admin `contratos`; no banco, `cci_cobranca_pode` aceita admin N3 ou com `contratos`, no escopo de redes — 273); `AdminCobrancaBpo.jsx`, `components/cobranca/TermosCobranca.jsx` e `UsuariosCciRede.jsx`, `cobrancaBpoService.js`, Edge `nf-usuario-lancamento`, cálculo em `utils/cobrancaBpo.js` (testado), PDF em `utils/cobrancaBpoPdf.js`.

- **Termos da empresa** (`bpo_cobranca_termo`, um por empresa): início e término dos serviços, **dia de fim do período de apuração** (padrão 20), itens da parcela fixa, preço por conta, preço por **aplicação automática** e preço por nota. **Contas cobradas** (`bpo_cobranca_conta`): banco/agência/conta, tipo (corrente, aplicação, automática), desde quando e encerramento. Não vêm do módulo de Contratos (que não tem contrato ativo estruturado): são digitados a partir do contrato assinado.
- **Competência e período:** competência = mês da cobrança (`AAAA-MM`). Período de apuração = do dia seguinte ao `dia_fim_periodo` do mês anterior até o `dia_fim_periodo` do mês da competência (dia 20 → 21/12 a 20/01 para 01/2027). A tela abre na competência do último período fechado (`competenciaFechada`).
- **Parcela fixa:** valor cheio; nos meses de início e de término, proporcional aos **dias de serviço no mês civil** da competência (dias de serviço ÷ dias do mês).
- **Contas:** preço por conta e por mês (automática usa o preço próprio). Usam o **mês civil da competência** (dia 1 ao último dia) — o `dia_fim_periodo` **não** se aplica às contas, só às notas e aos títulos. Conta aberta ou encerrada no meio do mês é proporcional aos **dias dentro do mês** (e da vigência dos serviços).
- **Notas:** quantidade × preço das notas com `status_portal = 'lancada'`, cuja **data de lançamento** cai no período e na vigência, **lançadas por usuário da CCI** (274, D39). Data de lançamento = `lancada_erp_data` (entrada no ERP) ou, sem ela, o dia (Brasília) em que o portal registrou o lançamento (`lancada_em`).
  - **Quem lançou** (`lancado_por`): o usuário do sistema de gestão gravado em `nf_manifestacao.lancada_erp_usuario`; para nota marcada como lançada à mão no portal e sem usuário do ERP, o usuário do portal que marcou.
  - **É da CCI** (`da_cci`): o usuário do ERP está na lista **da rede** (`bpo_cobranca_usuario_cci`, comparação sem acento/caixa/espaços duplos — `cci_norm_usuario`); ou a nota foi marcada à mão no portal por um admin da CCI. A lista é mantida em "Termos e contas › Usuários da CCI no sistema de gestão", que mostra quem já lançou notas da rede para marcar com um clique.
  - **Situação da nota** (`situacaoNota`): `cobrada`; `excluida` (tirada à mão, com motivo — `bpo_cobranca_nota_excluida`: duplicidade, relançamento por erro da CCI); `nao_cci` (lançada por quem não está na lista); `sem_usuario` (ainda não se sabe quem lançou). Só a `cobrada` entra no valor; as outras ficam listadas à parte com o motivo. Nota sem usuário gera aviso na prévia.
  - **Identificar quem lançou** (botão no demonstrativo → Edge `nf-usuario-lancamento`): para as notas do período ainda sem usuário, busca no ERP e grava pela RPC `nf_marcar_erp` (usuário e, se a nota não tinha, a data de entrada). **Webposto:** auditoria da Quality (`V1/AUDITORIA`, origem `RETAGUARDA`), item "Nota Entrada"/`INCLUIR`, campos "Chave NFe Cte" e "Usuário Inclusão" (relançada: vale a última inclusão); consulta dia a dia, da emissão da nota (ou 2 dias antes da entrada informada) até o dia em que o portal viu o lançamento, do mais recente para trás, 60 dias por chamada (a tela continua sozinha até 6 chamadas); exige usuário vinculado à chave da API. **Autosystem:** `lancto.usuario` do lançamento da `nota_fiscal` ligada à `nfe` (pelo `mlid`), e `lancto.data` como data de entrada. A sincronização de hora em hora não busca o usuário (o endpoint `COMPRA` não informa).
- **Títulos sem nota de entrada** (275, D40; só Webposto): **todos** os títulos a pagar **incluídos no período** (dia da inclusão, Brasília), **de qualquer usuário**, **sem nota de entrada vinculada** e não excluídos no ERP — os que nascem da nota (linha "Nota de Entrada" na auditoria) já são cobrados pela nota. Lidos sob demanda pelo botão "Buscar títulos no Webposto" (Edge `bpo-titulos-cci`: auditoria `V1/AUDITORIA`, item "Título Pagar"/`INCLUIR`; chave = "Referência" do título quando o texto a traz — só os títulos que nascem da nota trazem; os criados no contas a pagar usam o item da auditoria `A:<auditoriaCodigo>:<sequencia>`; `EXCLUIR` posterior tira o título da lista, casando pela Referência ou por número + parcela + fornecedor + valor). **A CCI marca um a um quais cobrar** (padrão: não cobrar); valor = marcados × `preco_titulo` dos termos ("Por título sem nota"). Preço zerado com título marcado gera aviso. Cada parcela é um título. Autosystem: ainda não.
  - **Serviço × outras contas (276):** em cada título a CCI marca também **"Serviço"** (o título era lançamento de serviço). No demonstrativo, os títulos **cobrados** se dividem em **"Notas de serviços lançados"** (marcados) e **"Outras contas"** (os demais), com o mesmo preço por título; marcar "Serviço" num título não cobrado não muda nada. Demonstrativo emitido antes da 276 mostra tudo em "Outras contas" (`divisaoTitulos`). A relação dos títulos (PDF à parte) traz a coluna "Tipo".
- **Arredondamento:** cada linha em 2 casas; total = soma das linhas (parcela fixa + contas + notas + títulos).
- **Emitir:** grava a fotografia do cálculo (`bpo_cobranca_demonstrativo.dados`), um por empresa e competência; a tela passa a mostrar os valores da emissão. Não se altera: para corrigir, exclui e emite de novo. Com a cobrança inativa (`ativo = false`) não emite.
- **Saídas:** PDF (resumo + relação das notas cobradas, com a coluna "Lançada por", e dos títulos cobrados; "PRÉVIA" enquanto não emitido) e CSV das notas. O envio ao cliente é por fora do portal (e-mail/WhatsApp); o cliente não vê a tela.
- **Não implementado:** identificação automática de quem lançou (hoje é pelo botão), aviso automático até o dia 25, visão do cliente no portal, vínculo com o boleto/NFS-e (Asaas/Inter), registro de contestação.

---

## 8. Boletos/Asaas e Financeiro Admin

> Tudo aqui é **financeiro interno da CCI** (admin). Clientes não acessam estas telas.

### 8.0 Permissões (rotas × Edge Function × RLS)

| Recurso | Rota (UI) | Servidor | Evidência |
|---|---|---|---|
| `/admin/financeiro` (+ `/contas-pagar`, `/contas-receber`, `/banco-inter`) | `RequirePermissaoAdmin permissao="contas_pagar"` em **todas** | — | `src/App.jsx` |
| `/admin/boletos` | `contas_pagar` | — | `src/App.jsx` |
| Aba "Banco Inter" (extrato/saldo) | só aparece se o usuário tem `banco_inter` (`podeInter`) | Edge `inter-api`: `banco_inter` ou N3 | `src/pages/Financeiro.jsx`; `supabase/functions/inter-api/index.ts` |
| Aba "Contas a Receber" (= `Boletos`) | herda `contas_pagar` da rota | Edge `inter-api` (ações de cobrança): `contas_receber` **ou** `banco_inter` ou N3; RLS `cci_inter_cobranca` idem (`cci_pode_receber_inter`) | `inter-api/index.ts` (`ACOES_COBRANCA`, `podeReceber`); `190_banco_inter_cobrancas.sql` |
| Contas a pagar / lançamentos / motivos | — | RLS `cci_is_admin()` (qualquer admin) | `115_rls_b1_admin_only.sql` |
| Plano de contas | `/admin/cadastros/plano-contas` (`qualquer` de clientes/colaboradores/usuarios/fornecedores/plano_contas/motivos) | RLS: `plano_contas_read` `using (true)` + escrita restrita | `116_rls_b2_config_leitura.sql` |
| Fornecedores | `/admin/cadastros/fornecedores` (mesmo `qualquer`) | RLS `fornecedores_admin_all` | `112_rls_canario_fornecedores.sql` |
| NFS-e Asaas | `/admin/notas-fiscais`, `/admin/fiscal/notas-fiscais`, `/admin/fiscal/agendamento`: permissão `fiscal` | RLS `configuracoes_asaas`, `asaas_customers`, `notas_fiscais_asaas`: `cci_is_admin()` | `src/App.jsx`; `125_rls_h_configuracoes_asaas.sql`; 115 |

⚠ **Contradições de permissão:**
- A aba "Contas a Receber" exige `contas_pagar` na rota, mas o servidor exige `contas_receber` ou `banco_inter`: um admin só com `contas_pagar` vê a aba e recebe 403 ("Sem permissão para o Banco Inter."); um admin só com `contas_receber` não entra na rota. A chave `contas_receber` do catálogo não é usada em nenhuma rota.
- As abas Fornecedores/Plano de Contas/Motivos ficam sob a rota de Cadastros com `qualquer=[...]`; a granularidade por aba não foi verificada aqui.

---

### 8.1 Contas a Receber da CCI — Boletos Banco Inter (Cobrança v3)

**Objetivo.** Emitir, listar, baixar PDF e cancelar boletos (com Pix) da conta da própria CCI no Banco Inter, para cobrar clientes (cabeçalho de `src/pages/Boletos.jsx`). **Os "Boletos" atuais são do Inter, não do Asaas.**

**Arquitetura [impl].** Toda chamada ao Inter passa pela Edge Function `inter-api` (mTLS + segredos no Vault via RPCs `cci_inter_set_segredos/get_segredos`, só `service_role`) — `src/services/bancoInterService.js` (`chamar(acao, params)`), `186_banco_inter.sql`. Cópia local em `cci_inter_cobranca` (escrita só pela Edge Function; leitura via RLS) — 190. Ambiente `producao|sandbox` (187). Uma única conta (`ux_cci_inter_conta_unica`, 186).

**Fluxo operacional.**
1. Tela verifica a conta (`buscarConta` → ação `status`); sem `tem_segredos` não lista. Se não configurada: "Banco Inter ainda não configurado."; segredos incompletos: "envie client secret, certificado e chave".
2. Período padrão: do 1º dia do mês atual ao último dia do mês seguinte (`inicioMes`, `fimMesSeguinte`), filtrado por **vencimento**.
3. "Atualizar do Inter" → `sincronizar_cobrancas` (`filtrarDataPor='VENCIMENTO'`, paginação de 1000 itens/página até `totalPaginas`), com UPSERT idempotente por `codigo_solicitacao`; **preserva** `cliente_id` e `emitido_por` já gravados; vincula cliente pelo CPF/CNPJ do pagador quando ainda não vinculado (`vincularClientes`). Período inválido (`dataInicial > dataFinal` ou formato errado) → 400.
4. Emissão (`ModalEmitir` → `emitir_cobranca`, `emitirCobranca` na Edge).
5. PDF (`pdf_cobranca`, base64 gerado na hora pelo Inter).
6. Cancelamento (`cancelar_cobranca`).

**Validações de emissão** (UI espelha o servidor — `ModalEmitir.bloqueios` em `Boletos.jsx`; servidor em `emitirCobranca`):
- Cliente obrigatório; a lista só traz clientes com `status === 'ativo'` (UI).
- **Pagador montado no servidor a partir do cadastro** (`clientes`), não do navegador. Exige: CNPJ/CPF com 11 ou 14 dígitos, endereço, cidade, UF com 2 letras, CEP com 8 dígitos ("Complete o cadastro do cliente antes de emitir: …"). `tipoPessoa = JURIDICA` se 14 dígitos, senão `FISICA`. Truncamentos: nome 100, endereço 90, número 10, complemento 30, bairro 60, cidade 60.
- `valor = round2(valor)`; **mínimo R$ 2,50** (servidor: "Informe o valor do boleto (mínimo R$ 2,50)."; UI `VALOR_MINIMO = 2.5`).
- Vencimento `YYYY-MM-DD` obrigatório (servidor); UI também impede **vencimento no passado** (o servidor não checa isso). Default de vencimento na UI: hoje + 7 dias.
- Envio por e-mail opcional: exige e-mail válido no cadastro (`/^\S+@\S+\.\S+$/`); o e-mail só vai ao Inter quando `enviarEmail` está marcado.
- `seuNumero`: informado (até 15 chars) ou gerado `CCI` + `Date.now()` em base36, cortado em 15.
- Mensagem (linha 1) até 78 caracteres.
- `numDiasAgenda: 60` fixo no payload.
- **Não são enviados multa, juros nem desconto** ao Inter (payload só tem `seuNumero, valorNominal, dataVencimento, numDiasAgenda, pagador, mensagem`) → não há regra de multa/juros/desconto implementada para boletos.
- Pós-emissão: tenta consultar o boleto; se o Inter ainda não o devolve (emissão assíncrona), grava linha básica com `situacao='EM_PROCESSAMENTO'`, `data_emissao = hoje (fuso BR)`, `cliente_id`, `emitido_por` (= `cci_usuario_id` do JWT).

**Cancelamento:** motivo obrigatório, até 50 caracteres (UI `maxLength=50`, servidor `slice(0,50)`); irreversível (aviso na UI). Após cancelar, re-consulta; se falhar, força `situacao='CANCELADO'` localmente.

**Status (derivado na UI — `statusDe(b)`, `Boletos.jsx`) [impl]:**
| `situacao` Inter | Status na tela |
|---|---|
| `RECEBIDO`, `MARCADO_RECEBIDO` | `pago` |
| `CANCELADO`, `EXPIRADO`, `FALHA_EMISSAO` | `cancelado` |
| `EM_PROCESSAMENTO` | `processando` |
| `ATRASADO`, ou qualquer outro com `data_vencimento < hoje` | `vencido` |
| demais (ex.: `A_RECEBER`) | `pendente` |

**Cálculos (cards de resumo):** para `pago`, soma `valor_recebido ?? valor_nominal`; para `pendente` e `vencido`, soma `valor_nominal`; mais contagem por status (`resumo`). Na lista, se pago com `valor_recebido ≠ valor_nominal`, mostra "recebido R$ X" (diferença por juros/desconto aplicados pelo banco — inferência).

**Extrato/saldo (aba Banco Inter, `BancoInterPainel`)** — só `banco_inter`/N3: `saldo` (`/banking/v2/saldo`), `sincronizar_extrato` em janelas de até **89 dias** por chamada (`MAX_DIAS_POR_CHAMADA`), UPSERT por `id_transacao` (ou SHA-256 do JSON quando ausente), `tipo_operacao` normalizado para `C`/`D`, valor sempre positivo arredondado em centavos (`lerValor`); valor sem limite de dígitos (189). Teste de conexão grava `ultimo_teste_*`.

---

### 8.2 Asaas — NFS-e e faturamento da CCI

**Objetivo.** Emitir NFS-e da CCI pelo Asaas (Portal Nacional) e medir o faturamento. Hoje o Asaas **não emite boletos** no app: `asaasApiService.js` só tem clientes (customers), serviços municipais e invoices (NFS-e). Consumidores: `src/pages/NotasFiscais.jsx` e `src/pages/Dashboard.jsx` (via `faturamentoService`).

**Arquitetura [impl].**
- Toda chamada passa pela Edge **`asaas-proxy`** (1.75.2, DECISIONS D47): só admin N3 ou com a permissão `fiscal`, e só as rotas listadas em `supabase/functions/_shared/asaasRotas.js` (transferência, Pix e exclusão ficam de fora). O ambiente (`api.asaas.com` ou `api-sandbox.asaas.com`) vem da configuração salva. **Nunca chamar o Asaas do navegador, nem por rewrite: ele invalida a chave.**
- A chave (`configuracoes_asaas.api_key`) não volta ao navegador (282): a tela sabe só se existe uma (`tem_chave`). Campo em branco mantém a chave salva; trocar o ambiente exige a chave do outro. "Testar" e "Consultar serviços" aceitam a chave digitada antes de salvar.
- Config ativa = registro mais recente com `ativo = true` (`buscarConfigAtiva`, `asaasConfigService.js`).

**Fluxo de emissão (`criarNotaNoAsaas`, `NotasFiscais.jsx`) [impl]:**
1. `encontrarOuCriarCustomer`: busca customer por CPF/CNPJ (só dígitos); se existe, **sincroniza só os campos que temos preenchidos e diferentes** (`diffCustomer`: e-mail, endereço, número, complemento, bairro, cidade, UF, CEP, telefones — vazio do nosso lado não apaga o deles); falha no update não bloqueia a emissão; se não existe, cria. Grava cache em `asaas_customers` (upsert `config_id,asaas_customer_id`).
2. Monta a invoice: `municipalServiceCode/Id` (código **municipal**, raiz) da nota ou da config; `nbsCode` (NBS, dentro de `taxes`) = `form.national_service_code || config.national_service_code`; também envia `nationalServiceCode` na raiz (compat); `serie = form.serie || config.serie || '1'` (série até 6 chars); `taxes.iss = aliquota_iss` (form ou config), `retainedIss: false`; `deductions`; `effectiveDate = data_emissao`.
3. Cria (fica agendada até `effectiveDate`); grava no cache `notas_fiscais_asaas` (upsert `config_id,asaas_invoice_id`, com ISS/PIS/COFINS/INSS/IR/CSLL, URLs de PDF/XML, `erro_mensagem = statusDescription`).
4. Com `autorizar: true` → `/invoices/{id}/authorize` (emissão imediata) e regrava.
- **Validação:** o formulário exige Código de Tributação Nacional/NBS (do form ou da config) — "O Código de Tributação Nacional (NBS) é obrigatório." (`handleSubmit`, `NotasFiscais.jsx`).
- **Migration 169** adiciona em `configuracoes_asaas` `national_service_code` (padrão, ex.: 17.03.03) e `serie` (default `'1'`), usados como fallback quando a nota/agendamento não informa. Ação em massa "Aplicar NBS/série padrão a TODAS as agendas" exige a config preenchida e sobrescreve cada agendamento (`aplicarCodigoPadraoAgendamentos`).
- Cancelamento: `/invoices/{id}/cancel` com descrição (default "Cancelamento solicitado").

**Faturamento (`listarNotasFaturamento({de})`, `faturamentoService.js`; agregação em `src/utils/faturamento.js`) [impl]:** lê, só leitura, as notas da config Asaas ativa desde `de` (Dashboard usa 1º/jan de dois anos antes do mês atual), paginando de 1000 em 1000. Soma **apenas notas com `status = 'AUTHORIZED'`** (`AUTORIZADA`), por mês de `data_emissao`; variação mês a mês `(atual − anterior) / anterior` quando anterior > 0; média de 12 meses considera só meses com faturamento. Sem config → `{notas:[], ambiente:null}`; ambiente ≠ produção gera aviso no Dashboard.

---

### 8.3 Financeiro admin CCI — Contas a Pagar, Plano de Contas, Fornecedores, Motivos

**Objetivo.** Controlar as contas a pagar da própria CCI com contabilização por **partidas dobradas** a partir de "motivos de movimentação" (`src/services/cciFinanceiroService.js`; schema `012_cci_financeiro.sql`, `013_cci_plano_contabil.sql`, `014_cci_grupo_custo.sql`).

> Nota: o commit mais recente (598f41c, "contas fora do sistema, conta bancária do pagamento e relatório do dia") altera o **BPO de contas a pagar dos clientes** (`bpoContasPagarService`, `PainelContasPagarBpo`, migrations 244/245), **não** o financeiro interno da CCI descrito aqui.

#### 8.3.1 Plano de contas [impl]
- Código hierárquico de 5 segmentos `X.XX.XX.XXX.XXXX` (tamanhos 1,2,2,3,4), níveis não usados = zeros (`proximoCodigoHierarquico`).
- Raiz = prefixo do grupo: `ativo 1, passivo 2, patrimonio 3, custo 4, despesa 5, receita 6` (`GRUPO_PREFIX`); `custo` foi adicionado ao CHECK em `014_cci_grupo_custo.sql`.
- Filho: segmento do nível = profundidade do pai; valor = maior irmão + 1, com zero-padding; profundidade máxima 5 níveis (retorna vazio além disso).
- `classificacao` ∈ `A` (analítica, recebe lançamento) | `S` (sintética, agrupa); `natureza` ∈ `devedora | credora`; `codigo` único (012/013).
- UI: natureza sugerida automaticamente — `ativo/despesa/custo → devedora`, `passivo/patrimonio/receita → credora` (só em criação); filho herda o grupo do pai (`CciPlanoContas.jsx`).
- Contas a pagar só aceitam contas **analíticas, ativas, do grupo `despesa`** (`listarPlanoContasAnaliticas('despesa')` em `CciContasPagar.carregar`).

#### 8.3.2 Motivos de movimentação [impl]
`tipo_operacao` ∈ `lancamento_pagar` (provisão), `pagamento_pagar` (baixa), `lancamento_receber`, `recebimento`, `transferencia`, `ajuste`, `outro`; `codigo` único; `conta_debito_id` / `conta_credito_id` com `on delete restrict` (013). A tela de contas a pagar usa `lancamento_pagar` no cadastro e `pagamento_pagar` na baixa; se não houver, mostra instrução para cadastrar em Cadastros > Motivos.

#### 8.3.3 Contas a pagar — fluxo, cálculos e status
1. **Criação** (`criarContaPagar`): `status='aberto'`, `parcela=1`, `quantidade_parcelas=1`. Campos obrigatórios na UI: descrição, vencimento, valor (`required`). Se houver `motivo_lancamento_id` → gera **lançamento de provisão** (`gerarLancamentoDoMotivo`): D = conta débito do motivo, C = conta crédito, `valor`, competência = `data_emissao || vencimento`, histórico "Provisao: {descrição}", `origem_tipo='conta_pagar'`. Motivo sem as duas contas → erro "Motivo não tem contas de debito/credito configuradas" (a conta já foi inserida antes do erro — inferência pela ordem das chamadas).
2. **Parcelamento** (`criarContasPagarParcelado(base, n)`, UI 1–120 parcelas): n linhas com o **mesmo valor** (o valor informado é por parcela, não dividido), vencimento = 1º vencimento + i meses (`setMonth`), `parcela = i+1`, `quantidade_parcelas = n`; um lançamento de provisão por parcela, histórico "(i/n)".
3. **Pagamento** (`marcarComoPaga`): `status='pago'`, `data_pagamento` (default hoje, fuso BR via `isoDataBR`), `valor_pago`, `juros`, `desconto`, `forma_pagamento`, `motivo_pagamento_id`. Lançamento de pagamento (se motivo informado): `valor = valor_pago || valor original`, competência = data de pagamento, `origem_tipo='pagamento'`.
   - **Juros/desconto:** a UI mostra `totalLiquido = valor_pago + juros − desconto` (`ModalPagamento`), mas **não grava** esse total; o lançamento contábil usa só `valor_pago` (juros/desconto não geram lançamento próprio) — inferência a partir do código.
4. **Cancelamento** (`cancelarContaPagar`): `status='cancelado'`. **Exclusão** (`excluirContaPagar`): delete físico com confirmação.
   - Nenhum dos dois estorna/remove os lançamentos contábeis gerados: `excluirLancamentosPorOrigem` existe no service mas **não é chamada** em lugar nenhum (inferência por busca).
5. **Edição** (`atualizarContaPagar`): update livre, sem regenerar lançamentos.

**Status** (CHECK 012: `aberto | pago | vencido | cancelado | parcial`). Na tela (`calcStatus`, `CciContasPagar.jsx`): `pago`, `cancelado` e `parcial` vêm do banco; senão, `vencimento < hoje` → **`vencido` (derivado, não gravado)**, caso contrário `aberto`. `parcial` existe no domínio, mas **nenhum fluxo o grava** → [planejado/não implementado]. Ações: "Registrar pagamento" só se não `pago`/`cancelado`; "Cancelar" se não `cancelado`; editar/excluir sempre.

**KPIs:** aberto e vencido somam `valor`; pago soma `valor_pago || valor` (`kpis`).

#### 8.3.4 Fornecedores [impl]
CRUD simples (`criarFornecedor`, `atualizarFornecedor`, `excluirFornecedor`): `nome`, `cpf_cnpj`, `email`, `telefone`, `observacoes`, `ativo`. Excluir um fornecedor mantém as contas (`fornecedor_id on delete set null`, 012).

---

### Pontos não verificados ou contraditórios (resumo)
- **Migration 175** não trata da categoria `bpo/consultoria` do catálogo de serviços (é `'servicos'` em grupos de produto Autosystem); a categoria vem da **091**.
- **Desconto da proposta divergente:** admin (`calcularTotais`) usa `desconto_valor` (prioritário) ou `%`, sem olhar periodicidade; a página pública aplica **só `desconto_percentual`**, ignora `desconto_valor`, rateia anuais /12 e não desconta itens "único". Propostas com desconto em R$ mostram ao cliente um valor diferente do total do admin.
- **Item com quantidade vazia:** `calcularTotais` usa `quantidade || 0`, mas o item é gravado com `quantidade || 1` → subtotal da tela pode diferir do item gravado.
- **Valor do contrato x Anexo II com desconto:** `criarDeProposta` usa `valor_total` (já com desconto), mas os itens mantêm valores sem desconto; o quadro mostra linhas sem desconto e o total com desconto; ao "Editar serviços" o total volta a ser Σ itens (desconto perdido), e "Atualizar rascunho" volta ao valor com desconto (inferência).
- **Fixo com quantidade > 1:** a proposta aceita quantidade em item fixo; `atualizarServicosContrato` força 1 em fixo.
- **Status `expirada` (proposta), `assinado/ativo/cancelado` (contrato) e `parcial` (contas a pagar)** existem no domínio, mas nenhum fluxo grava; aba "Contratos ativos" é placeholder; `contratoImutavel/proximaVersao` não são usados.
- **Aceite público** não exige `status='enviada'` (rascunho com link pode ser aceito); "Converter em contrato" não exige `aceita` e pode duplicar contratos.
- **Bloqueio de emissão do contrato** e regra de "só rascunho" de envio só na UI; `alterarStatus`/`excluirContrato` não validam no service nem no banco.
- **Permissão `contratos`** não está no RLS (qualquer admin passa em `cci_is_admin()`).
- **`cci_propostas.empresas`** (propostas de rede) é lido, mas não achei quem grava no frontend atual.
- **Boletos:** rota exige `contas_pagar`; Edge/RLS exigem `contas_receber`/`banco_inter`. Sem multa/juros/desconto no boleto Inter. O servidor não bloqueia vencimento no passado (só a UI).
- **Asaas:** não emite boletos no app atual (só NFS-e).
- **Contas a pagar CCI:** juros/desconto não entram no lançamento contábil; cancelar/excluir não estorna lançamentos; erro de motivo sem contas ocorre depois de a conta já ter sido criada.
- **Reajuste:** só texto contratual (índices IPCA/IGP-M/INPC + periodicidade); não há cálculo de reajuste. `data_base`/`negociavel` estão só documentados na migration 160.
- `CLAUDE.md` diz "there are no tests", mas existe `src/lib/contratos/motor.test.mjs` (mini-assert próprio) e um `vitest.config.js` na raiz — não executei.

## 9. Tarefas, Pendências, Orçamento, Acessos, Exportação, Push, IA e Novidades

### 9.1 Tarefas (rotinas dos funcionários dos clientes)

**Objetivo.** A CCI define rotinas e tarefas avulsas para os funcionários do cliente, que executam (checklist, evidências, comentários) e enviam para a CCI validar. Inspirado no módulo de Tarefas do Visor360 (`supabase/migrations/192_tarefas.sql`, cabeçalho).

**Papéis** (`192_tarefas.sql`; `src/services/tarefasService.js`, comentário inicial):
- **Gestor = CCI (admin)**: cria rotinas e tarefas avulsas, edita, cancela, **valida** (aprova ou devolve) e decide pedidos de prazo/reabertura.
- **Funcionário = usuário do portal do cliente com a permissão `tarefas`**: vê e executa só as tarefas em que é responsável.
- Exceção: cliente com `sangrias_tarefa_deposito` cria a tarefa "Depósito em banco" ao confirmar a sangria (`198_sangrias_deposito.sql`: vence no próximo dia útil às 12:00, comprovante obrigatório, a CCI valida).

**Permissões / rotas** [impl]:
- Admin: `/admin/tarefas` → `RequirePermissaoAdmin permissao="tarefas"` (`src/App.jsx`); item de menu `permissao: 'tarefas'` (`src/components/layout/adminNavegacao.js`).
- Cliente: `/cliente/{webposto|autosystem}/tarefas` → `RequirePermissaoCliente permissao="tarefas"` (`src/App.jsx`). Quem só tem `tarefas` cai direto nas tarefas após o login (`src/utils/clientePrimeiraPagina.js`, `PAGINAS_ORDEM`).
- Banco: RLS em `cci_tarefa` — admin vê/altera tudo; cliente só `responsavel_id = cci_jwt_usuario_id()`; INSERT só admin; **sem DELETE** ("tarefa se cancela, não se exclui") (`192_tarefas.sql`, policies `cci_tarefa_*`). `cci_rotina` e escrita em `cci_tarefa_setor`: só admin.
- Responsáveis elegíveis: usuários da rede **ativos**, com a permissão `tarefas` e com acesso à empresa (`empresas_permitidas` vazio/nulo ou contendo a empresa) (`tarefasService.listarResponsaveis`, `listarResponsaveisPorClientes`).

**Entidades.** `cci_tarefa_setor` (lista única gerida pela CCI; semente: Operacional, Financeiro, Fiscal, Estoque, Compras, RH, Administrativo, Caixa), `cci_rotina`, `cci_tarefa`, `cci_tarefa_checklist`, `cci_tarefa_evidencia` (foto/documento/comentário), `cci_tarefa_evento` (histórico, gravado só por gatilhos/RPCs), `cci_tarefa_pedido` (193), `cci_tarefa_aviso` (230).

**Validações de cadastro** (`192_tarefas.sql`):
- Setor: nome 2–60 caracteres, único.
- Rotina: nome 3–160; prioridade `baixa|media|alta|critica`; horário padrão 18:00; `data_inicio` padrão = hoje (Brasília).
- Tarefa: título 2–200; `vence_em` obrigatório.
- Rede (`chave_api_id`/`as_rede_id`) sempre copiada da empresa por gatilho (`cci_tarefa_tenant`) — o tenant não vem do front.

**Recorrência** (`cci_rotina_no_dia`, redefinida em `196_tarefas_rotina_visor.sql` e `250_rotina_escala.sql`):
- `diaria` = todo dia; `dias_uteis` = seg–sex (ISO 1–5); `dias_semana` (1=seg … 7=dom); `dias_mes` (dia 29/30/31 em mês mais curto **cai no último dia do mês**); `dias_ano` (formato `MM-DD`, validado por `cci_dias_ano_validos`; mesma regra do último dia).
- `escala` (250): trabalha N dias × folga M dias (1–60 cada; atalhos 4×4, 1×1, 2×1, 2×2, 5×2, 6×1). O dia `d` gera tarefa quando `(d − escala_ancora) mod (N + M) < N`. Na tela, o admin informa em que ponto do ciclo o responsável está na data de início (ex.: "2º dia de trabalho") e o app grava `escala_ancora = início − posição`; a 1ª leva gera só os dias que faltam do bloco atual. Duplicar a rotina copia a âncora (mesmo ciclo). Espelho no front: `recorrenciaNoDia` / `posicaoNaEscala` / `ancoraDaEscala` em `src/utils/tarefas.js` (testes em `tarefasEscala.test.js`).
- Feriados **não** são considerados em `dias_uteis` (inferência: nenhuma tabela de feriados é consultada).

**Geração das tarefas** (`cci_tarefas_gerar`, 192/196) [impl]:
1. pg_cron `cci-tarefas-gerar-diario` às 00:05 de Brasília (`5 3 * * *` UTC).
2. Gera para rotinas `ativa`, `data_inicio <= dia`, que caem no dia, **e cujo responsável existe e está ativo** (join com `cci_usuarios_sistema`). Rotina sem responsável **não gera** (comentário "null = não gera").
3. `vence_em` = dia + horário da rotina (Brasília). Copia setor, prioridade, exige_evidencia, documentos.
4. Idempotente: índice único `(rotina_id, dia_rotina)` + `on conflict do nothing`.
5. Ao criar/alterar uma rotina ativa, gera **já a tarefa de hoje** (`cci_rotina_gerar_hoje`).
6. Na criação, o checklist da rotina é copiado para a tarefa (`cci_tarefa_eventos`).

**"Referente a"** (`196`, `cci_rotina_referencia`): `mesmo_dia` (sem referência) | `dia_anterior` (d−1) | `dia_util_anterior` (seg→sex anterior, dom→sex, sáb→sex, demais→véspera) | `mes_anterior` (1º dia do mês anterior, tipo `mes`). Gravado na tarefa (`referencia_tipo`, `referencia_data`); só a CCI altera (`cci_tarefa_guard_referencia`).

**Edição/exclusão de rotina** (`196`):
- Editar referência, documentos exigidos ou `exige_evidencia` atualiza as tarefas **em aberto** (`a_fazer`/`em_andamento`) daquela rotina (`cci_rotina_sync_abertas`); o resto só vale para as próximas.
- Excluir a rotina **cancela** as tarefas em aberto dela; as demais ficam no histórico com `rotina_id = null` (`cci_rotina_cancelar_abertas`; `tarefasService.excluirRotina`).
- Duplicar rotina para outras empresas: cópias **sem responsável**, ativas, início hoje; ignora empresas que já têm rotina com o mesmo nome (case-insensitive) (`tarefasService.duplicarRotina`).

**Status e transições** (`192_tarefas.sql`, `cci_tarefa_regras`):

| De | Para | Quem | Condição |
|---|---|---|---|
| `a_fazer` | `em_andamento` | funcionário/CCI | marcar um item do checklist também inicia (`cci_tarefa_checklist_regras`) |
| `a_fazer` / `em_andamento` | `aguardando_validacao` | funcionário/CCI | checklist 100% feito; se `exige_evidencia`: cada documento exigido com anexo correspondente, ou ao menos 1 foto/documento quando não há lista |
| `aguardando_validacao` | `concluida` | só CCI (`cci_tarefa_validar`, aprovar) | grava `concluida_em`, `validada_por(_nome)` |
| `aguardando_validacao` | `em_andamento` | só CCI (devolver) | motivo ≥ 5 caracteres; evento "Devolvida para refazer" |
| qualquer | `cancelada` | só CCI | — |
| `aguardando_validacao`/`concluida` | `em_andamento` | CCI ao aprovar pedido de reabertura | (193) |

- Funcionário **não edita** título, descrição, prazo, responsável, prioridade, setor, empresa, evidência exigida, documentos, rotina ("Somente a CCI pode editar a tarefa").
- Funcionário só move status **para frente** (tabela acima); qualquer outra mudança → "Mudança de situação não permitida".
- Voltar a aberta limpa `concluida_em`, `validada_por`, `enviada_em`.
- **"Atrasada" não é status gravado**: calculado = status aberto (`a_fazer`/`em_andamento`) e `vence_em < agora` (`src/utils/tarefas.js`, `estaAtrasada`; comentário da 192). Tarefa em `aguardando_validacao` não conta como atrasada.
- Checklist: funcionário só marca/desmarca, e só com a tarefa em execução; registra quem e quando.
- Evidências: só com a tarefa em execução (exceto comentários); autoria carimbada pelo servidor; bucket privado `tarefas-evidencias`, limite 15 MB, MIME: jpeg/png/webp/heic/pdf/xlsx/docx/csv (`192`). No front, fotos são reduzidas para JPEG ≤ 1600 px, qualidade 0,82 (`tarefasService.comprimirImagem`); URL assinada de 300 s (`urlEvidencia`). Apagar evidência: admin ou o próprio autor.

**Pedidos de mais prazo / reabertura** (`193_tarefas_pedidos.sql`) [impl]:
- Só o **responsável** pede; motivo 10–1000 caracteres; **um pedido pendente por tarefa e tipo**.
- `prorrogacao`: só com a tarefa aberta; novo prazo futuro e **≤ 90 dias**. Aprovado → a CCI pode ajustar a data concedida (padrão = a solicitada) e `vence_em` é atualizado.
- `reabertura`: só com a tarefa `aguardando_validacao` ou `concluida`. Aprovado → `em_andamento`.
- Só a CCI decide (`cci_tarefa_decidir_pedido`); recusa exige motivo ≥ 5 caracteres. Status do pedido: `pendente → aprovado | recusado`.

**Indicadores** (`src/utils/tarefas.js`, `indicadores`):
- **Execução % = enviadas no prazo ÷ (concluídas + aguardando validação + atrasadas) × 100**, arredondado; canceladas ignoradas; pendentes ainda no prazo não contam contra.
- "No prazo" = `enviada_em <= vence_em` (`noPrazo`).
- Cores: ≥ 90% verde, ≥ 75% âmbar, senão vermelho (`corExecucao`).
- Ordenação de urgência: atrasadas → vencem hoje → prioridade → vencimento (`src/components/tarefas/ListaTarefas.jsx`).

**Avisos de expediente** (`230_tarefas_avisos_expediente.sql`) [impl]:
- `cci_usuarios_sistema.expediente` (jsonb): por dia da semana (0=dom … 6=sáb), um ou mais períodos `HH:MM`–`HH:MM` (Brasília). `null` = recebe a qualquer hora.
- Quem configura: quem pode gerir o usuário (`cci_pode_gerir_usuario`) ou admin N3 (`cci_definir_expediente`); valida formato e fim > início.
- "Nova tarefa para você": na criação ou troca de responsável, no próximo instante dentro do expediente — **não** é enviado se o criador é o próprio responsável.
- "Tarefa vence em breve": 1 h antes do vencimento; se cair fora do expediente, vai para o fim do período anterior (15 min antes de acabar), buscando até 8 dias para trás; se não houver, usa o próximo instante útil; só se ficar antes do vencimento e a mais de 15 min do aviso de criação.
- Fila `cci_tarefa_aviso`; cron `cci-tarefas-avisos` a cada 5 min (`cci_tarefas_avisos_enviar`), até 500 por rodada; reconfere status, responsável, usuário ativo e expediente; descarta "vencendo" já vencido; apaga avisos enviados há mais de 30 dias. Link: `/admin/tarefas?tarefa=` ou `{prefixo do cliente}/tarefas?tarefa=`.
- Mudou o expediente → reagenda os avisos das tarefas abertas daquela pessoa.

**Dependências.** RLS helpers (111), `notificacoes` + push (219), pg_cron, Realtime (211/228), sangrias (198/233: reabrir sangria cancela a tarefa de depósito).

**Restrição conhecida.** A restrição de redes do admin N1 (238) **não** se aplica às tabelas de tarefas — só aos catálogos (`238_admin_acesso_redes.sql`, comentário "Limite desta fase"; `docs/seguranca/AUDITORIA_PERMISSOES.md`, "Pendente").

---

### 9.2 Pendências (comunicação CCI → cliente)

**Objetivo.** Assunto criado pelo admin que o cliente precisa responder ou tomar ciência — o caso típico é o BPO achar no extrato um lançamento que não identifica e perguntar ao proprietário. Vai para a rede, uma empresa ou **pessoas específicas**; o destinatário é notificado, vê um aviso ao abrir o app e responde; fica aberta até o admin marcar como resolvida (`src/services/pendenciasService.js`; `082_pendencias.sql`, `083`, `246_pendencias_destinatarios.sql`).

**Permissões** [impl]:
- Admin: menu **BPO › Pendências**, `/admin/pendencias` → `RequirePermissaoAdmin permissao="pendencias"`. Desde a migration 237, N2 recebeu `pendencias`/`portal_demo`, **N1 deixou de ver**, N3 tem tudo.
- Cliente: `/cliente/{tipo}/pendencias` — **sem guarda de permissão desde a 1.33.1** (só `RequireCliente`). A permissão `pendencias` controla o **item do menu** e o que a pessoa enxerga: com a permissão, vê as destinadas a ela **e** as enviadas a "todos"; sem a permissão, vê **só as destinadas a ela** (`listarAbertasCliente`, `temPagina`) e chega à página pelo aviso ou pela notificação. As duas rotas (webposto e autosystem) usam o mesmo componente `ClientePendencias` (webposto).
- RLS (246): leitura = admin **ou** [(rede do JWT — `cci_rede_bate(chave_api_id, as_rede_id)` — **ou** `cci_pode_ver_cliente(cliente_id)`) **e** `cci_pendencia_para_mim(destinatarios)`]; escrita só admin. Respostas (`cci_pendencia_resposta`): quem vê a pendência lê e insere; **alterar/apagar só admin**. Visualizações (119): `cci_pode_ver_cliente`.

**Fluxo.**
1. Admin cria (`criarPendencia`): título obrigatório; **rede** (Webposto `chave_api_id` ou Autosystem `as_rede_id`) e, opcionalmente, **empresa** (`cliente_id` — nesse caso grava só a empresa); prioridade `alta|media|baixa`; **quem vê**: "Pessoas específicas" (padrão; sugere os destinatários da última pendência da mesma rede — ou a única pessoa da rede; não há campo de "proprietário": em 02/12/2026 nenhum usuário de cliente tinha `is_master`, e a tela só sinaliza como "Gestor da rede" quem tem `gerenciar_usuarios`) ou "Todos com acesso a Pendências" (`destinatarios = null`). Opcional: janela `mostrar_apos`/`mostrar_ate` e recorrência. Na edição, rede/empresa não mudam; os destinatários podem mudar.
1a. **Anexos** (1.40.0, migration 257): no formulário, "Anexar arquivo", arrastar ou **Ctrl+V** (print copiado da tela; colar texto num campo continua sendo texto). Até 15 MB por arquivo; imagens acima de 1,5 MB são reduzidas (JPEG até 1600px), prints menores vão como estão para o texto não borrar. Os arquivos sobem depois de gravar a pendência (o caminho usa o id); se algum falhar, a pendência fica e o aviso diz quais anexos não subiram. Na edição dá para remover anexos já enviados. O cliente vê os anexos ao abrir a pendência ("Anexos da CCI"); a lista do admin e a conversa também mostram. Clique abre o arquivo numa aba nova (URL assinada de 5 min). Excluir a pendência apaga os arquivos do bucket.
2. O banco valida os destinatários (usuário **cliente da mesma rede**; lista vazia vira `null`) e carimba `criada_por` pelo JWT (`cci_pendencias_carimbo`).
3. **Notificação** (sino + push, `cci_pendencia_notificar`): "Nova pendência da CCI" para os destinatários; sem lista, para os usuários ativos da rede/empresa com a permissão `pendencias` (master sempre), respeitando `empresas_permitidas` quando a pendência é de uma empresa. Tipo `aviso` se prioridade alta, senão `info`. A notificação sai **quando a pendência fica visível** e só uma vez (`notificada_em`, migration 247): na criação; quando a hora de `mostrar_apos` chega (job `cci-pendencias-agendadas`, a cada 5 min); ou quando o admin edita e ela passa a estar na janela. Incluir alguém depois notifica só quem entrou. Reabrir ou repetir (recorrência) não notifica de novo.
4. Cliente vê o **aviso ao abrir o app** (`ModalPendenciasLogin.jsx`): um modal único, "Você tem N pendência(s)", clicável, que leva à página Pendências. Não lista nem deixa responder ali (pedido do responsável em 02/12/2026 — a 1.33.0 respondia no próprio aviso). "Agora não" fecha; volta na próxima abertura do app — "abrir" = cada carregamento da página (abrir, recarregar) e cada login. O "já mostrei" fica só na memória, por usuário + `loggedAt` (1.33.2; antes ficava no `sessionStorage`, que no computador sobrevivia a sair/entrar e ao F5). Não aparece se a pessoa já está na página Pendências.
5. Cliente responde na página. O banco carimba autoria pelo JWT (`autor_tipo` não é escolhido pelo front), grava `ultima_resposta_em/tipo` na pendência e notifica **o admin que criou** (se não existir/inativo: admins com `pendencias` e N3) com link `/admin/pendencias?pendencia=<id>`.
6. Admin responde → notifica os mesmos destinatários do cliente (link `…/pendencias?pendencia=<id>`); a pendência volta a "aguardando cliente".
7. Só o admin resolve (`resolverPendencia`) ou reabre (`reabrirPendencia`). Admin pode excluir.

**Situação da conversa** (`aguardandoCliente`): aberta e `ultima_resposta_tipo ≠ 'cliente'` = **aguardando o cliente**; `= 'cliente'` = **cliente respondeu** (filtro e KPI na tela do admin; "Respondida · aguardando a CCI" na página do cliente).

**Regras de exibição no portal do cliente.**
- **Página** (`ClientePendencias.jsx`): pills em duas linhas — situação (**Não respondidas** = `aguardandoCliente`, padrão ao abrir; **Respondidas** = aberta e última resposta do cliente; **Finalizadas** = `resolvida`) e prioridade (Todas/Alta/Média/Baixa), combinadas. Cards compactos; tocar abre a conversa num modal (resposta só se não finalizada). `?pendencia=<id>` abre o modal direto. Finalizadas vêm de `listarFinalizadasCliente`: mesmo escopo e destinatários, `resolvida_em` nos últimos 90 dias, no máximo 50, sem a janela `mostrar_apos/ate`; a conversa delas é buscada ao abrir.
- **Lista de abertas e badge do menu** (`listarAbertasCliente`): `status = 'aberta'` E escopo (rede do usuário OU qualquer empresa de `clientesRede`) E destinada a ele E (`mostrar_apos` nulo ou ≤ agora) E (`mostrar_ate` nulo ou ≥ agora). Ordenação: alta → média → baixa, mais recentes primeiro. (Antes da 1.33.0 a página aplicava também a recorrência, o que escondia lembretes já vistos.)
- **Aviso ao abrir o app** (`pendenciasParaModal`), sobre a lista acima:
  - sem recorrência: enquanto estiver **aguardando o cliente** (depois que ele responde, só volta se a CCI responder);
  - com recorrência (lembrete), independente de resposta — `deveMostrar`: `diaria` = não vista hoje; `dias_semana` = hoje está na lista (0=dom…6=sáb) e não vista hoje; `intervalo` = N dias (mín. 1) desde a última visualização.
  - A última visualização é rastreada por **(pendência, primeira empresa da lista do usuário)** — todos da rede compartilham o rastreio.
  - 1× por carregamento da página e por login (variável em memória em `ModalPendenciasLogin.jsx`); navegar entre páginas não repete.

**Status:** `aberta ↔ resolvida`.

**Observações.**
- Destinatário que não tem a permissão `pendencias` não tem o item no menu (a tela do admin sinaliza "sem menu"); abre a página pelo aviso/notificação e vê só as destinadas a ele.
- A RLS continua permitindo que qualquer usuário da rede **leia** pendências sem destinatários; o filtro "sem permissão ⇒ só as destinadas" é do front (`listarAbertasCliente`).
- Modo demo (token de admin, usuário `demo-<uuid>` sem a permissão `pendencias`): não aparece nenhuma pendência.
- Tempo real: `cci_pendencias` e `cci_pendencia_resposta` estão no `supabase_realtime`; a tela do admin e a página do cliente recarregam sozinhas.
- Contagem do badge: admin conta todas as abertas (`contarAbertasAdmin`); cliente conta as abertas para ele (`contarAbertasCliente`).

---

### 9.3 Solicitação de orçamento — **[inativo]**

**Evidência de inatividade:** `docs/solicitar-orcamento-inativo.md`; em `src/App.jsx` os imports e as rotas `/solicitar-orcamento` e `/admin/orcamento-solicitacoes` estão **comentados** ("INATIVO — uso futuro"). A landing usa "Agendar diagnóstico".

**Como funcionaria (código mantido):**
- Wizard público de 4 passos (`src/pages/SolicitarOrcamento.jsx`): (1) nome ≥ 3 caracteres, WhatsApp ≥ 10 dígitos, e-mail válido; (2) "o que deseja melhorar" ≥ 10 caracteres; (3) quantidade de empresas confirmada e, para cada uma, nome, litros/mês > 0 e faturamento/mês > 0 (demais campos opcionais: contas bancárias, cartão frota, adquirentes, funcionários, custo médio, conveniência); (4) revisão e envio.
- Grava em `cci_orcamento_solicitacoes` com `status = 'nova'` e `postos` (JSONB) (`orcamentoSolicitacoesService.criarSolicitacao`).
- Funil admin: `nova → em_analise → proposta_enviada → aceita | recusada | arquivada` (`STATUS_OPCOES`); o admin muda status e observações; pode excluir.
- RLS (`123_rls_publico.sql`): INSERT público (qualquer um); demais operações só admin.
- Para reativar: passos no doc (migrations 084/085, descomentar 4 trechos, item de menu, botões da landing).

---

### 9.4 Acessos (logins de adquirentes/plataformas do cliente)

**Objetivo.** Guardar login, senha e contrassenha de adquirentes, bancos, sistemas, fornecedores e órgãos do governo do cliente (`197_acessos.sql`; `src/services/acessosService.js`).

**Regras** [impl]:
- Vale para **uma empresa** (`cliente_id`) ou para a **rede toda** (`cliente_id` nulo); exatamente uma rede (`num_nonnulls(chave_api_id, as_rede_id) = 1`). Com empresa, a rede vem da empresa (gatilho `cci_acesso_tenant`).
- Plataforma 2–120 caracteres; categoria `adquirente|banco|sistema|fornecedor|governo|outro`; `atualizado_por_nome` carimbado pelo servidor.
- **Senhas em texto puro por decisão do negócio**, protegidas só pelo RLS (comentário da 197).
- RLS (`cci_acesso_visivel`): admin tudo; cliente precisa da permissão `acessos` **no JWT**, rede igual e, se por empresa, acesso à empresa (`cci_pode_ver_cliente`, que respeita `empresas_permitidas`). Cliente vê, cria e edita; **excluir só a CCI**.
- No formulário da CCI a **rede é escolhida primeiro** (já vem a do filtro) e a lista de empresas mostra só as dela; trocar a rede limpa a empresa (`AcessoModal`).
- **Exportação (só CCI)** em PDF paisagem e Excel (`utils/acessosExportacao.js`): exatamente os acessos da tela (rede + empresa, categoria e busca, e os filtros saem escritos no arquivo), **com login, senha e contrassenha legíveis**. Ordem: rede toda, depois empresas em ordem alfabética, plataformas em ordem dentro de cada uma. O arquivo leva o aviso "Confidencial". O portal do cliente não tem os botões.
- Rotas: admin `/admin/acessos` (`acessos`); cliente `/cliente/{tipo}/acessos` (`acessos`).
- Observação da auditoria: no admin, a chave `acessos` só esconde o menu/rota — **no banco todo admin vê** (`docs/seguranca/AUDITORIA_PERMISSOES.md`, tabela Admin).

### 9.5 Uso do portal (analytics)

**Objetivo.** Medir o uso do portal do cliente (`src/services/usoPortalService.js`; `058_cci_uso_portal.sql`).
- **Coleta:** 1 INSERT em `cci_uso_portal` por mudança de rota **ou** troca de empresa ativa no portal cliente (`ClienteLayout.jsx`, efeito com `location.pathname` e `session.cliente.id`), "fire-and-forget" (`registrarPageview`). Grava usuário, tipo de portal, rede, empresa, path e user-agent. Admin não é rastreado (só o layout do cliente chama).
- **RLS** (122): insert/select = admin ou rede do JWT.
- **Tela** `/admin/uso-portal` → permissão `uso_portal`.
- **Cálculos** (RPCs `uso_portal_resumo`, `uso_portal_serie_diaria`, `uso_portal_top_paginas`): data em Brasília; **tempo na página = intervalo até o próximo pageview do mesmo usuário**, considerado só entre 1 s e 1800 s (descarta aba esquecida > 30 min); média por página e global.
- Filtros: período, rede (`wp:`/`as:`), usuário. Os RPCs aceitam **um** usuário; com vários selecionados, KPIs ficam agregados pela rede/período e só o ranking/lista aplicam a lista (`pickFiltros`).
- Ranking de redes e "Últimos acessos" consideram **só usuários tipo cliente**; ranking agrega no front com limite de 50 000 linhas.
- Inconsistência (inferência): RPCs filtram o dia em horário de Brasília; `rankingRedes`/`acessosRecentes` filtram `created_at` por string `T00:00:00` sem fuso — as bordas do período podem divergir.

---

### 9.6 Exportação contábil (Autosystem)

**Objetivo.** Exportar os lançamentos financeiros (tabela `movto` do Autosystem) para o layout da contabilidade, convertendo contas gerenciais em contas contábeis (`src/pages/AdminExportacaoContabil.jsx`, cabeçalho).

**Permissão:** rota `/admin/ferramentas/exportacao-contabil` → `RequireNivelAdmin nivel={3}` (**só admin N3**) (`src/App.jsx`; menu `nivelMinimo: 3` em `adminNavegacao.js`). Tabelas de plano: RLS admin-only (comentário de `planoContabilService.js`, migration 154).

**Abas:** Plano Contábil · De/Para · Exportação.

**Plano contábil** (`src/services/planoContabilService.js`):
- Plano importado de planilha; **importar = substituir** o plano inteiro por padrão (`importarContas`, `substituir = true`).
- Linhas sem código ou sem descrição são descartadas; **códigos repetidos: vale a última ocorrência**, mantendo a ordem do primeiro visto; upsert em lotes de 500 por `(plano_id, codigo)`. Retorna entrada, inseridas, duplicados e sem dados.
- Plano atribuído a redes por allowlist `plano_contabil_rede` (Autosystem e/ou Webposto), gravado em modo "replace-all" (`definirRedesDoPlano`).

**Busca dos dados** (`supabase/functions/autosystem-movto-export/index.ts`):
- Body: `rede_id`, `empresa_codigos` (array não vazio), `data_de`, `data_ate` — todos obrigatórios.
- Autoriza o chamador via `obterRede(supabase, redeId, req)` (admin ou rede do JWT).
- SQL parametrizado: `movto` das empresas no período, com nome das contas débito/crédito, nome da pessoa e **rastreio da provisão de origem** (`movto.child = m.grid` ou `m.parent`); `distinct on (m.grid)` para não duplicar quando uma provisão tem vários filhos. Textos decodificados de windows-1252.

**De/para** (`src/utils/resolverDePara.js`):
- **Classificação da linha:** "pagamento" = débito em conta marcada como **passagem** **e** existe provisão de origem rastreada; senão "provisão" (`classificar`).
- **Débito contábil:** (1) se pagamento, regra de pagamento mais específica (condições: débito gerencial = 1 ponto, despesa de origem = 2 pontos); (2) senão regra de provisão (lado `debito|ambos`; condições débito/crédito, 1 ponto cada); (3) senão mapa direto conta gerencial → contábil (`resolverContas`).
- **Crédito contábil:** regra de provisão (lado `credito|ambos`) → mapa direto.
- Empate de especificidade: vence a ordem recebida (prioridade desc) (`escolher`).
- **Histórico:** template por tipo de lançamento, mais específico vence o padrão (regra sem condição); tokens `{documento} {pessoa} {doc_provisao} {pessoa_provisao} {valor} {data} {vencto} {obs}`; sem histórico e com a opção da rede+plano ligada, usa a `obs` do lançamento (`resolverHistorico`, `aplicarTemplate`).
- **Exclusões:** regra por conta débito/crédito; linha excluída não vai para o arquivo e não conta como pendente (`linhaExcluida`).
- **Pendente** = não excluída e sem débito **ou** sem crédito contábil (`resolverLinha`).

**Saída** (`src/components/exportacaoContabil/AbaExportacao.jsx`): `.xlsx` `exportacao-contabil-{de}_a_{ate}.xlsx`; colunas padrão Data, Conta contábil débito/crédito, Reduzidos, Valor, Histórico; opcionais (contas e nomes gerenciais, documento, pessoa). Filtro único (1.58.0): **Todos** (padrão, todas as exportáveis) · **Apenas mapeados** (débito e crédito resolvidos; pode incluir linhas sem histórico) · **Sem mapeamento completo** · **Sem histórico**, cada um com a contagem; o `.xlsx` sai com o que o filtro mostra (sufixo no nome do arquivo) e as excluídas nunca entram. "Mostrar excluídas" só em Todos; prévia limitada a 500 linhas.

**Observação.** O texto "layout da contabilidade do cliente" sugere formatos específicos por contabilidade; o código atual só gera `.xlsx` com colunas configuráveis — não há layout fixo de importação (inferência). A ferramenta é só Autosystem (`movto`); embora o plano aceite redes Webposto na allowlist, as funções de de/para usam `as_rede_id` (`deParaService.js`).

---

### 9.7 Notificações (sino) e Push

**Notificações in-app** (`src/services/notificacoesService.js`): uma linha por destinatário em `notificacoes` (tipos `info|sucesso|aviso|erro`); listar as 30 mais recentes, contar não lidas, marcar uma/todas como lidas. RLS: dono ou admin (`122`). O sino conta a cada 60 s e escuta Realtime (`NotificacoesBell.jsx`). **Aviso na tela (16/12/2026, computador ≥ 768px, admin e cliente, `AvisosNotificacao.jsx`):** a notificação que chega com o portal aberto aparece embaixo, no centro, por 10 s (o tempo não corre com o mouse/foco em cima nem com a aba em segundo plano); até 3 por vez, o resto vira "Mais N no sino". Clicar marca como lida e abre o link (sem link, abre o sino); o X só tira da tela, continua não lida. Ao abrir o portal, as que já existiam não geram aviso (`utils/avisosNotificacao.separarNovas`). Com o sino aberto não aparece. Com o **Resumo de ontem** aberto (cliente), aviso e som esperam ele fechar (`lib/resumoAberto.js`). No celular não há aviso na tela. **Som** (`lib/somNotificacao.js`): duas notas suaves junto com o aviso, uma vez por chegada (várias juntas ou várias abas = um som), também com a aba em segundo plano; liga/desliga no rodapé do sino, salvo no aparelho (ligado por padrão). O navegador só permite som depois de um clique ou tecla na página.

**Eventos que geram notificação** [impl] (`219_push_notificacoes.sql`, `221_push_outras_contas.sql`, `224`, `230`):

| Evento | Destinatário | Regra de destino |
|---|---|---|
| CCI incluiu contas no banco (`bpo_contas_pagar_status` status `incluida`) | usuários da empresa com `bpo_contas_pagar` | 1 notificação por comando (statement), não por conta |
| Cliente autorizou contas | admins com `bpo_contas_pagar` | não dispara se quem marcou é admin |
| NF enviada pelo cliente | admins com `notas_fiscais` | — |
| NF devolvida / lançada | usuários da empresa com `notas_fiscais` | — |
| Outra conta enviada / reenviada | admins com `outras_contas` | — |
| Outra conta lançada / devolvida | usuários da empresa com `outras_contas` | link fixo `/cliente/webposto/...` |
| Permissões/empresas/nível alterados | o próprio usuário | "Seus acessos foram atualizados" (224/226) |
| Tarefa nova / vencendo | responsável | ver 9.1 |

- `cci_usuarios_da_empresa`: cliente ativo, mesma rede, empresa liberada e com a permissão — **`is_master` do cliente recebe sempre**.
- `cci_admins_com_permissao`: admin ativo com a permissão — **N3 recebe sempre**.
- "Notificar nunca bloqueia a ação": todos os gatilhos têm `exception when others → warning`.

**Push (Web Push / PWA)** [impl]:
- Inscrição por aparelho em `push_inscricoes` (único por usuário+endpoint), RLS só o dono (`219`). iPhone só funciona com o app instalado (iOS 16.4+) (`pushService.js`, `estado`).
- Estados: `indisponivel | sem_sw | precisa_instalar | negado | ativo | inativo` (`pushService.estado`).
- Envio: toda linha nova em `notificacoes` dispara `push-enviar` via `pg_net` **se o usuário tem aparelho inscrito** (`cci_push_disparar`).
- `push-enviar` só aceita chamada da **service_role**; manda para todos os aparelhos do usuário (TTL 24 h, urgência alta); apaga inscrições que retornam 404/410 (`supabase/functions/push-enviar/index.ts`).
- Ao sair do portal, remove a inscrição daquele aparelho via RPC `push_remover_inscricao` (aceita anon, exige endpoint + usuário); sessão demo não remove (`src/lib/auth.js`, `logoutCliente`).

---

### 9.8 IA (Claude)

**Arquitetura atual** [impl]:
- O navegador chama a Edge Function `ia-proxy` com o JWT da sessão (`src/services/iaSharedHelpers.js`, `chamarClaudeAPI` / `conversarClaudeAPI`); o proxy lê a chave em `configuracoes_ia` com service_role e repassa o **stream SSE** da Anthropic (evita o timeout de 150 s) (`supabase/functions/ia-proxy/index.ts`).
- **Autorização do proxy:** só exige que o JWT tenha `cci_tipo` (admin **ou cliente**); rejeita a chave anon pura. Não checa a permissão `analise_ia` (inferência a partir do código do proxy).
- Validações do proxy: precisa de `user` ou `messages`; `messages` 1–200 itens, só `user`/`assistant`, 1º do usuário; `tools` ≤ 16, só ferramentas "custom" do cliente (bloqueia ferramentas de servidor pagas, como web search); IA desativada (`ativo = false`) → 403; sem chave → 400.
- **Modelo e parâmetros** (precedência): parâmetro da chamada → `configuracoes_ia` (`modelo`, `max_tokens`, `adaptive_thinking`) → padrão do código (`claude-opus-4-7`, 20 000 tokens, adaptive thinking ligado) (`ia-proxy`, `iaSharedHelpers.carregarConfiguracaoIa`, `configuracoesIaService.DEFAULTS`).
- **Prompt caching:** o último bloco do `system` recebe `cache_control: ephemeral`; nas conversas, o histórico também é cacheado (`ia-proxy`).
- `configuracoes_ia` é singleton (`id = 1`), RLS **só admin** (`124_rls_h_configuracoes_ia.sql`); edição em Admin › Configurações (`AdminConfiguracoes.jsx` → `salvarConfiguracaoIa`).

**Recursos e o que é enviado:**

| Recurso | Arquivo | Quem usa | Dados enviados | Saída |
|---|---|---|---|---|
| Análise de vendas | `vendasInsightsService.js` (`gerarAnaliseVendasIA`) | admin, página "Análise de IA" (`analise_ia` + `relatorios_cliente`) | JSON agregado: mês, mesmo mês do ano anterior, trimestre vs trimestre, tendência 6 meses, mix por categoria, produtos/grupos, formas de pagamento e taxas; nome e CNPJ da empresa/rede | JSON |
| Análise de DRE | `dreInsightsService.js`, `dreInsightsAutosystemService.js` | idem | DRE por grupo da máscara + comparativos | JSON |
| Análise de fluxo | `fluxoInsightsService.js`, `fluxoInsightsAutosystemService.js` | idem | fluxo por grupo (regime de caixa, contas banco/caixa), concentração de risco | JSON |
| Diagnóstico geral | `diagnosticoGeralService.js` | idem | os 3 resultados acima (vendas → margem → caixa) | JSON |
| Controller | `analiseControllerService.js` | idem | pacote determinístico de evidências (fluxo, DRE, transferências, capital de giro, vendas); a IA deve citar os fatos e a resposta é validada (ids/valores) | JSON |
| Chat DRE / Chat Fluxo | `dreChatIaService.js`, `fluxoChatIaService.js` | **só admin** (`disponivel={!modoCliente ...}` em `RelatorioDRE.jsx`/`RelatorioFluxoCaixa.jsx`) | snapshot dos números já montados na tela no system (cacheado); ferramentas executadas **no navegador** (buscar lançamentos, evolução, DRE/fluxo de uma empresa, comparar empresas, transferências, gerar `.xlsx`/`.pdf`) — "nada de nova consulta ao ERP" | texto + relatórios |
| Serviços (Contratos) | `servicosIaService.js` | admin | descrição livre do serviço → nome + detalhamento; `maxTokens 4000`, sem thinking | JSON |

- **Estrutura dos prompts:** system em português com regras de linguagem para o dono do posto (frases curtas, sem jargão, trocas obrigatórias como "YoY" → "vs. mesmo mês do ano passado"), referências do setor (margens típicas, mix), modelo de dados Quality e regras de classificação; a mensagem do usuário é `"Analise ... :\n\n" + JSON.stringify(dados)`; espera-se **JSON** de volta (`extrairJsonDeTexto` remove cercas ``` e procura o maior bloco `{...}`). Resposta truncada → erro `MAX_TOKENS`.
- Loop de ferramentas dos chats: até 8 voltas, `maxTokens 32000`; erro de ferramenta volta para a IA como `is_error` (`perguntarComFerramentas`).
- **Anonimização** (`src/services/anonimizarService.js`): só no **modo demonstração** (`localStorage cci_modo_demo = '1'`) — botão "Demo" do portal da CCI; no portal do cliente só vale na sessão de demonstração (`_demo`), nunca num login de cliente de verdade: empresa vira "Empresa NXXX" e rede "Rede RXX" (hash determinístico), CNPJ vira máscara/nulo. **Valores numéricos não são mascarados.** Fora do modo demo, **nome e CNPJ reais vão para a Anthropic** (`vendasInsightsService.js`, `nome: ativo ? mascararEmpresa(...) : cliente.nome`, `cnpj: ativo ? null : cliente.cnpj`).
- **Cache dos resultados** (`src/services/analiseIaRelatorioService.js`; migration 165): uma linha por (escopo, aba, ano, mês) em `analise_ia_relatorios`, com insights, dados e uso, para **reabrir sem gastar tokens**; guarda também a nota do consultor (entra no PDF) e notas por item. Escopo: `cli:<id>` (empresa), `wp:<chave>` (rede Webposto), `as:<rede>` (rede Autosystem). RLS: leitura admin ou rede do JWT; escrita só admin.
- Erros mapeados para o usuário: sem créditos, chave inválida, limite de requisições (`chamarClaudeAPI`).

**Legado / contradições:**
- `src/services/insightsService.js` (`gerarInsightsIA`) ainda chama `api.anthropic.com` **direto do navegador** (`anthropic-dangerous-direct-browser-access`, modelo fixo `claude-sonnet-4-5-20250929`) com a chave do `localStorage` (`anthropic_api_key`). `InsightsView.jsx` (aba "insights" da DRE) o chama **sem passar a chave**, embora o comentário diga que vai pelo `ia-proxy` — essa aba provavelmente falha ou cai no modo local `gerarInsightsLocal` (inferência).
- `carregarConfiguracaoIa` ainda **grava a chave Anthropic no `localStorage`** do admin quando lê a config ("hydration" para código legado) — contraria a regra "segredos nunca chegam ao navegador" do CLAUDE.md.

---

### 9.9 Novidades ("O que há de novo")

- **Fonte única:** `public/novidades.json`; a **1ª entrada de `versoes` é a versão do app** (hoje 1.32.0, 2026-12-02; 61 versões no arquivo). Itens: `tipo` novidade|melhoria|correcao; `publico` cliente|admin|todos (`_como_usar` no JSON).
- **Dois caminhos** (`src/lib/novidades.js`): embutido no bundle no build (`__NOVIDADES__` em `vite.config.js`) e buscado na rede (`/novidades.json?t=…`, `no-store`, fora do precache — `globPatterns` do workbox não inclui `.json`).
- **Regras de exibição** (`src/components/ui/NovaVersaoToast.jsx`):
  1. SW detecta deploy novo → toast "Nova versão disponível" com as notas da versão nova; "Atualizar" abre `TelaNovidades` sem saída, tempo mínimo de 2,5 s, termina com "Ok, reiniciar portal". Sem notas → texto padrão "Melhorias e correções para o portal."
  2. 1ª abertura numa versão ainda não vista → mostra as notas embutidas uma vez. **1º acesso da vida: só registra, sem aviso** (`versaoPosAtualizacao`). Controle em `localStorage cci_versao_vista`.
  3. Outra aba instalou → toast para reiniciar.
- Só aparece **dentro do sistema** com sessão ativa do portal correspondente (`dentroDoSistema`): login, landing, senha e proposta ficam de fora.
- Itens filtrados pelo público da rota (`publicoDaRota`, `itensDoPublico`): `/admin` → admin; `/cliente` → cliente; itens `todos` valem para qualquer um.
- A versão também aparece no modal de perfil do cliente (`PerfilModalCliente.jsx`).

---

## 10. Usuários e Permissões

### 10.1 Identidade e tipos de usuário

- Tabela única `cci_usuarios_sistema`; `tipo` = `admin` (CCI) | `cliente` (rede). Auth **própria** (não usa Supabase Auth).
- Admin: `nivel_admin` 1–3 (constraint `chk_nivel_admin`: obrigatório para admin, nulo para cliente) (`149_admin_nivel_hierarquia.sql`). Migração inicial: `is_master` → N3, demais admins → N1.
- Cliente: vinculado a **exatamente uma** rede — Webposto (`chave_api_id`) **ou** Autosystem (`as_rede_id`) (XOR garantido também em `sanitizarPayload`).
- Duas sessões independentes no `localStorage` (`cci_session_admin`, `cci_session_cliente`): dá para estar logado nos dois portais ao mesmo tempo (`src/lib/auth.js`). Reatividade por `useSyncExternalStore` + eventos `storage` e `cci:session-change` (`src/hooks/useAuth.js`).

### 10.2 Login

**Fluxo** (`src/lib/auth.js` → `supabase/functions/auth-login/index.ts`):
1. Front normaliza o e-mail (trim + minúsculas); exige e-mail e senha.
2. `auth-login` exige `portal` = `admin|cliente`; confere a senha **com hash bcrypt no servidor** (`cci_verificar_senha`, hash-only desde a 131).
3. Mensagem genérica "E-mail ou senha inválidos" (não revela se o e-mail existe).
4. Usuário precisa estar `ativo` (senão 403 "Usuário inativo") e o `tipo` precisa bater com o portal ("Este acesso é exclusivo para administradores/clientes").
5. Emite **access token JWT HS256 de 1 h** + **refresh token opaco de 30 dias** (guardado só como SHA-256 em `cci_refresh_tokens`, com portal e user-agent) (`_shared/auth-jwt.ts`: `ACCESS_TTL_SEG`, `REFRESH_TTL_MS`).
6. Atualiza `ultimo_acesso` (best-effort). Nunca devolve senha/hash nem segredos da rede (só `id, nome, provedor, ativo` da chave; `id, nome, slug, ativo, exibir_dre, exibir_fluxo_caixa, usa_visor360` do `as_rede`).

**Claims do JWT** (`montarClaims`): `sub`, `cci_usuario_id`, `cci_tipo`, `cci_permissoes`, `chave_api_id`, `as_rede_id`, `empresas_permitidas` (se array), `cci_nivel_admin` (admin), `role/aud = authenticated`.

**Cliente — detecção do tipo** (`loginCliente`): `as_rede.id` presente → `autosystem`; senão `chaves_api.id` → `webposto`; nenhum → erro "não está vinculado a nenhuma rede". Define o prefixo de URL `/cliente/webposto/*` ou `/cliente/autosystem/*`.

**Cliente — empresas permitidas** (`loginCliente`):
- Carrega `clientes` da rede com `status = 'ativo'`, ordem por nome.
- `empresas_permitidas` nulo ou vazio = **todas as empresas da rede**; senão só as listadas.
- Nenhuma empresa → logout + erro "A rede ... ainda não tem empresas cadastradas".
- **Empresa ativa inicial = a 1ª da lista (ordem alfabética).**
- Destino após login = primeira página permitida (`primeiraPaginaPermitida`), na ordem Visão Geral → Tarefas → DRE (se `exibir_dre`) → Fluxo (se `exibir_fluxo_caixa`) → BI → Comercial → Financeiro → Sangrias → Fechamento → BPO → NF → Outras contas → Acessos → Usuários → Configurações; nada permitido → `/dashboard` (mostra "Acesso restrito").

**Admin** (`loginAdmin`): sessão com usuário + tokens; Admin N3 recebe **todas as permissões do catálogo admin** ao ler a sessão, inclusive as criadas depois (`expandirSessaoAdmin`; no servidor, equivalente ao claim `cci_nivel_admin = 3`).

### 10.3 Sessão, expiração e renovação

- O token vai em toda requisição Supabase via opção `accessToken` (`src/lib/authToken.js`, `getAccessTokenAtivo`). Qual sessão usar é decidido **pela rota**: `/admin*` e `/tela-cheia/*` (exceto `/tela-cheia/cliente*`) = admin; resto = cliente; `/proposta/*` sempre anon; sem sessão = anon.
- **Renovação silenciosa** quando faltam ≤ 60 s para expirar; uma renovação por portal por vez (evita "stampede"); se falhar, tenta com o token antigo (`resolverToken`, `renovar`).
- `auth-refresh`: refresh token inválido, revogado ou expirado → 401 (novo login); **rotação**: revoga o antigo e emite outro de 30 dias; **relê o usuário** (permissões atuais no novo JWT); usuário inativo → 403.
- Resposta 401 "JWT expired" do servidor → renova e repete a requisição **1 vez**; falhando, mostra "Sua sessão expirou. Saia e entre novamente para continuar." (`src/lib/supabase.js`).
- **Permissões em tempo real** (`224_permissoes_tempo_real.sql`; `sincronizarPermissoes`; `NotificacoesBell.jsx`): alterar permissões, empresas ou nível gera notificação "Seus acessos foram atualizados" (Liberado/Retirado com rótulos legíveis — `cci_permissao_rotulo`, nunca a chave crua desde a 226). O portal relê o cadastro, força novo token, troca a sessão; se a empresa ativa saiu da lista, vai para a 1ª liberada; **usuário desativado é deslogado**.
- Logout: cliente limpa caches Webposto/fluxo e remove push do aparelho; admin remove push e cache de fluxo (`logoutAdmin`, `logoutCliente`).
- Sessões antigas com segredos (chave Quality, credenciais Autosystem) são limpas na 1ª leitura (`limparSegredosSessao`).

### 10.4 Troca de empresa ativa

- `trocarEmpresaAtiva(empresaId)` (`src/lib/auth.js`): só aceita empresa presente em `session.clientesRede` (já filtrada por `empresas_permitidas`); senão não faz nada.
- UI: só aparece com a permissão **`trocar_empresa`** e mais de uma empresa (`PerfilModalCliente.jsx`, `podeTrocar`; seletores em Sangrias, LMC, Fechamento de caixa).
- Observação: a troca é só no front; o banco limita por `empresas_permitidas` do JWT, não pela empresa ativa (inferência a partir de `cci_empresa_liberada`, migration 146).

### 10.5 Primeiro acesso

- Primeiro acesso = usuário **cliente**, **ativo**, com `senha_hash` nulo/vazio (importado sem senha) (`supabase/functions/auth-primeiro-acesso`, ação `verificar`).
- No login do cliente, antes de autenticar, o front verifica; se for primeiro acesso, redireciona para `/cliente/criar-senha?email=` e **ignora a senha digitada** (`ClienteLogin.jsx`, `handleSubmit`).
- Criar senha (desde 1.33.6): a tela `/cliente/criar-senha` só **pede um link por e-mail** (`authResetService.solicitarPrimeiroAcesso` → `auth-reset` `solicitar` com `primeiroAcesso: true`); o servidor só gera o link para cliente ativo sem senha, com validade de **48 h**, e o envia ao e-mail cadastrado. A senha (mínimo 6) é criada na tela `/redefinir-senha`, que consome o token. A ação `definir` de `auth-primeiro-acesso` foi desativada (responde 410).
- Admin não tem fluxo de primeiro acesso (só `tipo = 'cliente'`).
- ~~Risco: o fluxo não pedia token; quem soubesse o e-mail de um usuário ainda sem senha podia defini-la.~~ Corrigido na 1.33.6 (link por e-mail).

### 10.6 Esqueci a senha (reset)

`supabase/functions/auth-reset/index.ts` (pública, pré-login) + `src/services/authResetService.js`:
1. **Solicitar:** e-mail normalizado; usuário precisa existir, não estar `inativo` e ser admin ou cliente. Gera token aleatório (2 UUIDs), **validade 1 hora** (`TTL_HORAS = 1`), grava em `password_reset_tokens`.
2. Envia e-mail pelo Resend com link `{base}/redefinir-senha?token=…`. A base vem **do ambiente** (portal web ou PWA, escolhida por `origem`), **nunca do body** (evita sequestro de conta). Se o envio funcionar, o token **não** volta para a tela. **Sem provedor ou com falha → fallback: o token volta e a tela mostra o link** para a CCI repassar manualmente (`Login.jsx`: "O envio automático por e-mail não está ativo no momento").
3. A tela sempre diz "se este e-mail existir, enviamos um link" (`solicitarReset`, comentário).
4. **Validar** (não consome): motivos `token_vazio | nao_encontrado | ja_usado | expirado | usuario_invalido`.
5. **Redefinir:** senha ≥ 6 caracteres + confirmação (`ClienteRedefinirSenha.jsx`); token válido, não usado e não expirado; grava o hash e **marca `consumed_at` (uso único)**. Depois redireciona para `/admin` ou `/cliente/login` conforme o tipo.
- Divergência (inferência): o token fica em texto em `password_reset_tokens.token`; o plano da Fase 6 previa "token hasheado" (`docs/seguranca/PLANO_OPCAO2.md`).

### 10.7 Regras de senha

- **Mínimo 6 caracteres** em todos os caminhos: primeiro acesso, reset, troca pelo admin (`cci_admin_definir_senha`) e troca própria (`cci_alterar_minha_senha`). Não há regra de complexidade (letras/números/símbolos) nem de expiração.
- Hash bcrypt custo 10 (`gen_salt('bf', 10)`) (202, 234).
- **Troca própria** ("Meu perfil", `alterarMinhaSenha` → `202_alterar_minha_senha.sql`): identidade do JWT; usuário ativo; confere a senha atual; a nova precisa ser **diferente da atual**.
- **Reset pelo gestor** (`usuariosSistemaService.resetarSenha`): define a senha padrão **`123456`** e a devolve para a tela (`CciUsuarios.jsx`). Não há obrigação de trocar no próximo login (inferência: nenhum campo/flag para isso).
- A coluna de senha em texto puro foi **removida** pela migration `131_seguranca_drop_senha.sql`.

### 10.8 Quem cria/edita usuários (níveis N1/N2/N3)

Matriz do banco (`cci_pode_gerir_usuario`, 149 + 234) espelhada no front só para a UI (`usuariosSistemaService.podeGerirUsuario`, `podeGerirUsuarios`, `podeDefinirNivel`):

| Ator | Gere clientes | Gere admin N1 | Gere admin N2 | Gere admin N3 | Altera nível/tipo |
|---|---|---|---|---|---|
| Admin N3 | sim | sim | sim | **não** (nem a si mesmo) | **sim** (só N3) |
| Admin N2 | sim | sim | não | não | não |
| Admin N1 | não | não | não | não | não |
| Cliente com `gerenciar_usuarios` | só **outros** clientes da **própria rede** | — | — | — | — |

Regras adicionais (`234_seguranca_gestao_usuarios.sql`):
- **Criar** (`cci_gerir_criar_usuario`): admin precisa ser N2+; N2 só cria admin **N1**; admin novo sem nível = N1. Cliente-gerente só cria **cliente** e **na própria rede** (rede vem do JWT, ignora o payload). Grava `criado_por`.
- **Editar** (`cci_gerir_atualizar_usuario`): precisa poder gerir o alvo; só N3 muda `tipo` ou `nivel_admin`; **sem `permissoes` no payload mantém as atuais** (S7); cliente **não troca a rede** do usuário (S6); admin sempre com rede e empresas nulas.
- **Concessão** (`cci_validar_concessao`, S3/S4): quem não é N3 só **acrescenta** permissões que ele mesmo tem (o que o alvo já tinha pode ser mantido ou removido). Admin gerindo **cliente** está isento (catálogos diferentes). Gerente restrito a algumas empresas só libera empresas dele e **não pode dar "todas" (nulo)**.
- **Excluir** (`cci_gerir_excluir_usuario`): ninguém exclui a si mesmo; precisa poder gerir o alvo.
- **Senha de terceiros** (`cci_admin_definir_senha`): quem gere o alvo, **ou** o criador enquanto o usuário ainda não tem senha (permite N3 criar outro N3).
- Escrita direta em `cci_usuarios_sistema` revogada do `authenticated`; tudo via RPCs `SECURITY DEFINER` (149). Leitura sempre com lista explícita de colunas (`COLS`), sem senha/hash.
- `cascata_revogar_permissoes` fechada (S8); a função do front que a chama ficou sem uso (`cascataRevogarPermissoes`).
- Desmarcar a última empresa não é permitido na tela (lista vazia = acesso total) (`AUDITORIA_PERMISSOES.md`, F1).
- Front: `permissoesQuePodeDelegar` / `concedivel={minhasPerms}` mostram só o que o ator pode conceder (`ClienteUsuarios.jsx`).

**Redes do admin N1** (`238_admin_acesso_redes.sql`) [impl parcial]: `acesso_redes` jsonb — `null` = todas; `{chaves_api:[], as_redes:[], empresas:[]}` = rede inteira (inclui empresas futuras) ou empresas avulsas. Vale **só para N1** (N2/N3 ignoram), lido do banco a cada consulta (vale na hora). Aplicado no RLS de `clientes`, `chaves_api`, `as_rede`, `empresas_api`. Define quem gere o alvo, só para admins (`cci_definir_acesso_redes`). **Não** aplicado ainda às tabelas de dados por empresa nem às Edge Functions Autosystem (pendente, ver 10.12).

**Perfis-modelo de permissão** (`235_perfis_permissao.sql`; `perfisPermissaoService.js`) [impl]: modelos editáveis que **só pré-marcam** a tela; não concedem nada (continua valendo `cci_validar_concessao`). Nome 2–60 caracteres, descrição ≤ 300, único por tipo. Leitura: admin vê todos; cliente vê os modelos de cliente ativos. Escrita: admin **N2/N3**. Modelos iniciais (cliente): Gerente, Financeiro, Operacional, Comercial, Consulta.

**Horário de trabalho** (`definirExpediente`): ver 9.1.

### 10.9 Catálogo de permissões

Fonte: `src/services/usuariosSistemaService.js`. O banco não tem catálogo (aceita qualquer texto) (`AUDITORIA_PERMISSOES.md`).

**`PERMISSOES_ADMIN` (29 chaves)**

| Grupo | Chaves |
|---|---|
| Principal | `dashboard` |
| Cadastros | `clientes`, `colaboradores`, `usuarios`, `fornecedores`, `plano_contas`, `motivos` |
| Financeiro | `contas_pagar`, `contas_receber`, `banco_inter`, `contratos` |
| Consultoria | `tarefas`, `parametros`, `relatorios_cliente`, `relatorios_bi`, `analise_ia` |
| Fiscal | `fiscal`, `notas_fiscais` |
| BPO | `bpo_contas_pagar`, `bpo_contas_receber`, `outras_contas`, `acessos`, `conciliacao_caixas`, `lmc`, `pendencias`, `caixa_administrativo` |
| Comunicação | `uso_portal` |
| Configurações | `portal_demo`, `webposto_sync` |

**`PERMISSOES_CLIENTE` (30 chaves + 6 de aba)**

| Grupo | Chaves |
|---|---|
| Principal | `dashboard`, `tarefas` |
| Relatórios | `dre`, `fluxo_caixa`, `relatorios_bi` |
| Comercial | `comercial_vendas`, `comercial_operacao`, `comercial_produtividade` (abas `produtividade_rank` — Autosystem, `produtividade_pista` — Webposto, `produtividade_conveniencia`), `comercial_estoques` (abas `estoques_automotivos`, `estoques_conveniencia`, `estoques_combustivel`; **nenhuma aba marcada = vê todas**), `compras`, `compras_liberar` |
| Operacional | `sangrias`, `sangrias_consultar`, `fechamento_caixa`, `sangrias_tarefa_deposito`, `documentos`, `financeiro`, `notas_fiscais`, `bpo_contas_pagar`, `bpo_contas_pagar_autorizar`, `bpo_contas_receber`, `outras_contas`, `acessos`, `lmc`, `lmc_editar` |
| Atendimento | `pendencias` |
| Administração da Rede | `trocar_empresa`, `gerenciar_usuarios`, `configuracoes` |

- Migration 223: quem tinha `conferencia_recebimentos(_consultar)` ganhou `fechamento_caixa` (as chaves antigas continuam no usuário).
- Usuário demo (admin vendo o portal cliente) recebe um conjunto fixo: `dashboard, comercial_vendas, comercial_operacao, comercial_produtividade, comercial_estoques, financeiro, documentos, notas_fiscais, sangrias, fechamento_caixa` (`acessarPortalDemo`). Usa o token do admin.

### 10.10 Guardas de rota (UI) — `src/components/auth/RequireAuth.jsx`

> As guardas são só de interface; a proteção real é o RLS/RPC.

- `RequireAdmin`: sem sessão admin → `/admin`.
- `RequireNivelAdmin` (padrão nível 3): abaixo do nível → "Acesso restrito". Usado em Exportação Contábil e Análise de Cartões.
- `RequirePermissaoAdmin` (`permissao` | `qualquer` | `todas`): mesma regra do menu (`adminAtendeRegra`); sem permissão → "Acesso restrito" com link para a 1ª página permitida.
- `RequireDashboardAdmin`: sem `dashboard` → redireciona para a 1ª página do menu.
- `RequireCliente`: sem sessão cliente → `/cliente/login`.
- **`RequireDashboardCliente`**: sem a permissão `dashboard` → redireciona para `primeiraPaginaPermitida(session)` (não mostra erro) (`temAcessoDashboard`).
- `RequirePermissaoCliente` (uma chave ou lista; basta uma): sem permissão → aviso "Acesso restrito" (não redireciona).

### 10.11 Helpers de RLS (banco)

`111_seguranca_rls_helpers.sql` + atualizações:
- `cci_jwt_tipo()`, `cci_is_admin()` (`cci_tipo = 'admin'` — **qualquer nível**), `cci_jwt_chave_api_id()`, `cci_jwt_as_rede_id()`, `cci_jwt_usuario_id()`.
- `cci_rede_bate(chave, as_rede)`: a linha é da rede do JWT.
- `cci_pode_ver_cliente(cliente_id)`: admin, ou empresa da rede **e** liberada (`cci_empresa_liberada`, redefinido em 146).
- `cci_tem_permissao(chave)` (146): admin ou chave em `cci_permissoes`.
- `cci_empresa_liberada(id)` (146): claim ausente/vazio = todas.
- `cci_nivel_admin()` (149), `cci_jwt_empresas()` (234), `cci_admin_acesso()` / `cci_admin_ve_rede()` / `cci_acesso_ve_empresa()` (238).

### 10.12 Resíduos conhecidos (docs/seguranca)

Segundo `docs/seguranca/PLANO_OPCAO2.md`, `ROTACAO_CHAVES.md`, `FASE3_RLS.md` e `AUDITORIA_PERMISSOES.md` (marcados como pendentes nesses docs):
- **Rotação de chaves** pendente: senha seed do admin (migration 016), senhas de usuários que já foram legíveis, credenciais dos ERPs Autosystem, chave do Vault (030), chaves Quality, token Asaas, chave Anthropic.
- TLS nas conexões Autosystem (TCP) desligado.
- Policies de **Storage** (buckets `extratos_bancarios`, `nf_manifestacao`, `outras-contas`, `melhorias`, anexos do suporte) ainda allow-all. (`nfs-manifestacao` já é por empresa desde a 249.) (`tarefas-evidencias` já tem policy própria, 192.)
- CORS `*` nas Edge Functions.
- Chaves de admin **não** são checadas no banco: todo admin passa em `cci_is_admin()` (exceção: Banco Inter).
- Restrição de redes do N1 ainda não chega às tabelas de dados nem às Edge Functions Autosystem.
- S9: tabelas como `outra_conta_pagar`, `bpo_conciliacoes_caixas` aceitam leitura/escrita de qualquer usuário da empresa sem a chave correspondente.
- S10: qualquer cliente lê permissões e empresas de todos os usuários da rede.
- S11: só algumas Edge Functions Autosystem checam a chave de permissão.
- `conferencia_recebimentos(_consultar)` existe no banco e não está no catálogo.
- Permissões que juntam várias ações (ex.: `financeiro`, `outras_contas`, `acessos`, `contas_pagar`, `parametros`) ainda não foram divididas.


---

## 11. Regras não verificadas, contradições e observações (consolidado)

### 11.1 DRE e Fluxo de Caixa

1. **`grupos_*.sinal` e `formula`**: editáveis ou armazenados, mas não usados no cálculo da DRE nem do Fluxo. O botão "+/−" da DRE nem aparece para os tipos que a UI cria.
2. **`mascara_dre_rede` / `mascara_fluxo_rede`** com política `Allow all` (`153`), contrariando a regra de RLS do CLAUDE.md. Nenhuma migração posterior aperta essas tabelas.
3. **`mapeamento_vendas_dre` por máscara (não por rede)**: o destino das vendas Webposto é compartilhado por todas as redes que usam a mesma máscara. Não confirmei se isso é intencional.
4. **Flags da Análise de Lançamentos em `localStorage`**: não persistem no servidor nem entre admins.
5. **Subtotal/resultado**: semânticas diferentes entre DRE (acumulado posicional) e Fluxo (resultado = total geral). Subtotal aninhado não é calculado (o Fluxo permite criá-lo).
6. **Intercompany no portal do cliente**: a eliminação heurística fica ativa por padrão sem o painel explicativo (inferência; não testado em execução).
7. **Aba "Insights" da DRE** visível sem checagem de `modoCliente` ou `analise_ia` (inferência pela leitura do `TabsBar`). Não verifiquei a autorização no `ia-proxy`.
8. **`ativo` das máscaras** exibido mas sem efeito. **`CategoriasTab`** é código morto com dados mock.
9. CLAUDE.md diz que "não há testes", mas existem `*.test.js` em `src/utils/dre`, `src/utils/fluxoCaixa` e `src/utils/analiseFinanceira`.
10. Não verifiquei o código de `SeletorMascarasRede.jsx`, `FiltrosFluxo.jsx`, `FluxoProjetado.jsx`, `PainelPontosAtencao.jsx` e as regras completas de `anomalias.js` (limiares de pico/queda); nem a implementação interna de `obterRede`/`autorizarRede`.

### 11.2 BPO e Notas Fiscais

1. **VALE_FUNCIONARIO (verificada):** confirmada no Relatório geral (`qualityApiService.buscarValesFuncionario`, `relatorioGeralCaixas.difPorVale`/`modeloWebposto`, teste em `relatorioGeralCaixas.test.js`). O "zerar" é comportamento do Webposto, não do app. **Não** é usada em `fechamentoCaixaService` (Fechamento de caixa do cliente) nem em `conferenciaRecebimentosService` → nesses, caixa consolidado deve aparecer sem diferença (inferência; não validei com dados reais). Também não verifiquei se a sobra/falta consolidada aparece no campo `valeFun` do `CAIXA_APRESENTADO` (contado como forma "Vale funcionário").
2. **Conciliação bancária/OFX:** removida da UI (commit `f4d4c23`); serviços órfãos. Não há critério automático de matching nem tolerância no código atual. A mensagem "ao menos um item em cada lado" não bate com a validação (aceita um lado vazio).
3. **`BpoAnaliseCartoes`:** comentário (divergência formas × valor) contradiz o filtro real (vendas com mais de um combustível).
4. **Manifestação:** conferir soma dos produtos = valor da NF — **não implementado** (o valor unitário não é pedido; fica para a fase do XML).
5. **Migração 209 × serviço:** `ocorrencias` documentada como "o que houve" e usada como lista de formas adicionadas.
6. **Fechamento de caixa (cliente):** legenda "recebido − (vendas + outras entradas)" × valor exibido `Σ CAIXA.diferenca`.
7. **Prazos "dia útil" diferentes:** Contas a pagar usa feriados nacionais (`diasUteis.js`); a tarefa de depósito das sangrias usa só seg–sex (sem feriados).
8. **Agendamento NFS-e:** caminho manual não incrementa `notas_emitidas`; `periodicidade` só mensal (outras planejadas); `nfseAgendamentosService` órfão.
9. **Segurança (observações, sem testes):**
   - ✅ Resolvido na 1.75.2: `NotasFiscais.jsx` lia a chave do Asaas no navegador; agora passa pela Edge `asaas-proxy` (D47).
   - A Edge `agendamentos-nf-emitir` não decodifica o JWT nem confere `cci_tipo` (regra 4 do CLAUDE.md); depende só do `verify_jwt` da plataforma (não confirmei a configuração de deploy).
   - `outra_conta_pagar`: RLS por tenant sem restringir transições de status (inferência). (`nf_manifestacao` corrigida na 261: transições só por RPC.)
   - Rotas `/admin/financeiro/banco-inter` e `/admin/boletos` guardadas por `contas_pagar`, enquanto a Edge `inter-api` exige `banco_inter`/`contas_receber`.
10. **Caixa Administrativo Autosystem:** não implementado (mensagem explícita no código).
11. **Outras contas no portal Autosystem:** sem rota (só Webposto).
12. **Permissões `conferencia_recebimentos[_consultar]`** usadas na RLS (206/208) não existem mais em `PERMISSOES_CLIENTE`; a tela é só admin hoje.


### 11.3 Veredito sobre regras já estabelecidas em sessões anteriores
- **Webposto — caixa consolidado zera a diferença e lança sobra/falta em VALE_FUNCIONARIO:** *confirmada* (`src/services/qualityApiService.js` `buscarValesFuncionario`; `relatorioGeralCaixas` `difPorVale`/`modeloWebposto` + teste). Quem zera é o próprio Webposto; o app só lê. Usada **apenas** no Relatório Geral de Caixas (admin); `fechamentoCaixaService.montarWebposto` e `conferenciaRecebimentosService` usam `Σ CAIXA.diferenca` e provavelmente mostram diferença zero para caixas consolidados (inferência). Ver seção 4.
- **Webposto — CAIXA = turno; funcionário real = `VENDA.funcionarioCodigo`:** *confirmada* em alterações de caixas, relatório geral e análise de cartões; **diverge** na Produtividade Webposto, que atribui por `VENDA_ITEM.funcionarioCodigo`. Ver seção 3.
- **Autosystem — `caixa` = responsável do PDV/turno, vínculo ao `movto` por (empresa, data, turno, conta_creditar):** *confirmada com ressalva* — o vínculo é `caixa.conta` = lado `1.1.2%` do lançamento (`conta_creditar` **ou** `conta_debitar`; na sobra o PDV é debitado). Só a consulta de cartões de `autosystem-lancamentos` usa estritamente `conta_creditar`. Vendas/Produtividade Autosystem usam `lancto.vendedor`. Ver seção 3.

### 11.4 Demais pontos
Os pontos não verificados/contraditórios das seções 3, 6, 7, 8, 9 e 10 estão nos fechamentos de cada seção (ex.: 6.4, final da seção 8 e final da seção 10).
