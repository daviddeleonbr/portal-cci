# Estado do desenvolvimento — Portal CCI

> **Última atualização:** 11/12/2026 · Contas a pagar: saldo da conta no relatório do WhatsApp (1.52.2) · versão do app **1.52.2** (topo de `public/novidades.json`).
> Método: leitura do código, das migrations e do histórico git; `npm test` e `npm run lint` executados (sem correções). Uma funcionalidade só é "completa" se a implementação foi lida, não apenas porque a página existe.
> Legenda: ✅ completo · 🟡 parcial · 🧪 mock/placeholder · 🗄 legado/não roteado · ⚠ problema · ❓ não verificado.

---

## 1. Estado atual

### 1.1 Visão geral

Projeto **em produção e em evolução rápida**: 489 commits entre 20/04/2026 e 02/12/2026, 61 versões publicadas nas notas de versão (1.1.0 → 1.32.0 entre 23/11 e 02/12/2026). A maior parte dos módulos está completa e em uso. Os pontos fracos são **resíduos de segurança no banco** (seção 5), um punhado de telas mock/placeholder e dívida de lint.

| Indicador | Valor |
|---|---|
| Testes (`npm test`, Vitest) | 14 arquivos, **103 testes, todos passando** (inclui o motor de contratos via `motor.test.js`) |
| Lint (`npm run lint`) | ⚠ **380 problemas** (287 erros, 93 warnings) em 137 arquivos — quase todos `no-unused-vars`; 2 erros reais (seção 2.2) |
| Migrations | 248 arquivos (`001`–`250`), última aplicada: `250_rotina_escala.sql` (03/12/2026, `npx supabase db push`) |
| Edge Functions | 35 (+ `_shared/`) |

### 1.2 Módulos do portal admin

| Módulo | Status | Observação |
|---|---|---|
| Dashboard (faturamento CCI pelas NFS-e) | ✅ | exige `fiscal` |
| Cadastros › Clientes / Redes | ✅ | `src/pages/Clientes.jsx` |
| Cadastros › Usuários e permissões (N1/N2/N3, perfis, expediente) | ✅ | RPCs `cci_gerir_*` |
| Cadastros › Fornecedores / Plano de contas / Motivos | ✅ | |
| Cadastros › **Colaboradores** | 🧪 mock | `src/pages/Colaboradores.jsx` usa `data/mockData` |
| Financeiro CCI (contas a pagar, boletos/Banco Inter) | ✅ | ⚠ guard de rota usa `contas_pagar`; `inter-api` exige `banco_inter`/`contas_receber` |
| Notas Fiscais (NFS-e Asaas) e agendamento | ✅ | o ativo é `agendamentosNfService.js` (o órfão `nfseAgendamentosService.js` foi removido em 05/12/2026) |
| Parâmetros › Máscaras DRE | 🟡 | ⚠ bug ao excluir máscara (2.2); seção "categorias financeiras" usa mock |
| Parâmetros › Fluxo de Caixa, Mapeamento | ✅ | |
| Parâmetros › Análise de lançamentos (flags) | 🟡 | flags só no `localStorage` (não compartilhadas) |
| Relatório DRE (empresa / rede WP / rede AS) + chat IA | ✅ | ⚠ aba **Insights** quebrada (2.2) |
| Relatório Fluxo de Caixa (empresa / rede WP / rede AS) + chat IA | ✅ | |
| Análise com IA / Controller | ✅ | via `ia-proxy` |
| Análise de Lançamentos | 🟡 | só Webposto; flags em localStorage; ⚠ hook condicional |
| Consultoria › Análise de cartões | 🟡 | beta, só N3 |
| BPO › Conciliação de caixas (Relatório geral, alterações, cartões, sangrias, resumo) | ✅ | |
| BPO › Conciliação **bancária / OFX** | 🗄 | removida da UI (commit `f4d4c23`); services órfãos removidos em 05/12/2026 |
| BPO › Caixa administrativo | ✅ Webposto · 🟡 Autosystem não implementado (mensagem no código) | |
| BPO › Contas a pagar (inclusão, autorização, conta bancária, avulsos/DDA, relatório WhatsApp/PDF) | ✅ | 1.32.0 |
| BPO › Contas a receber, Outras contas | ✅ | |
| BPO › LMC (oficial + gerencial com fechamento do dia) | ✅ só Webposto | |
| NF Manifestação | ✅ | |
| Tarefas / rotinas / avisos | ✅ | |
| Pendências (menu BPO) | ✅ | destinatários por pessoa, notificação nos dois sentidos, rede Webposto e Autosystem (1.33.0); falta um envio real ponta a ponta |
| Contratos / Propostas | 🟡 | aba **"Ativos" é placeholder**; status `assinado/ativo/cancelado` não são gravados por nenhum fluxo |
| Acessos, Uso do portal, Relatórios BI, Configurações, Webposto sync | ✅ | |
| Exportação contábil | ✅ só Autosystem | |
| Portal demo | ✅ | chama `supabase` direto na página |
| `/admin/relatorios` (Relatorios.jsx) | 🧪 mock | roteado, fora do menu |
| Solicitar orçamento (público + admin) | 🗄 inativo | rotas comentadas; ver [solicitar-orcamento-inativo.md](solicitar-orcamento-inativo.md) |
| Landings (`/`, `/bpo-postos`, `/bpo-financeiro`, …) | ✅ | vídeo da landing BPO Postos "em breve" até haver URL |

### 1.3 Portal do cliente (Webposto × Autosystem)

| Página | Webposto | Autosystem |
|---|---|---|
| Dashboard, DRE, Fluxo de Caixa | ✅ | ✅ |
| Comercial · Vendas / Operação / Produtividade | ✅ | ✅ |
| Comercial · **Estoques** | 🧪 placeholder ("em breve") | ✅ |
| Compras (pedidos) | — | ✅ |
| Financeiro · Contas a pagar / receber | ✅ | ✅ |
| Notas fiscais | ✅ | ✅ |
| BPO contas a pagar / receber, Fechamento de caixa, Sangrias | ✅ | ✅ |
| Outras contas | ✅ | — (sem rota) |
| LMC | ✅ | — (sem rota) |
| Tarefas, Acessos, Pendências, Relatórios BI, Usuários, Configurações | ✅ | ✅ |
| **Documentos** | 🧪 mock, fora do menu | 🧪 "em construção", fora do menu |
| `ClienteFinanceiro.jsx` (ambos) | 🗄 removido (05/12/2026) | 🗄 removido (05/12/2026) |

---

## 2. Desenvolvimento em andamento e problemas conhecidos

### 2.1 Últimas entregas (dezembro/2026)

| Versão | Entrega | Arquivos principais |
|---|---|---|
| 1.52.2 | **Relatório do WhatsApp mostra o saldo de cada conta** (saldo atual com a data + depois dos pagamentos, ⚠️ saldo insuficiente); `textoRelatorioWhatsapp` ganhou `saldos`. A versão impressa não mudou. `npm test` 155/155, build ok, lint sem erro novo | `src/services/bpoContasPagarService.js`, `src/components/bpo/PainelContasPagarBpo.jsx` |
| 1.52.1 | **Pagamento do dia mostra o saldo de cada conta** (saldo atual + "Depois dos pagamentos do dia", descontando também os pagamentos do proprietário na conta); a CCI informa/atualiza ali; o cliente vê só leitura. Sem migration (usa a 265). Build ok, lint sem erro novo | `src/components/bpo/PainelContasPagarBpo.jsx` |
| 1.52.0 | **BPO Contas a pagar — saldo atual e conta favorita.** No campo "Conta bancária do pagamento" a CCI informa o saldo atual da conta e vê quanto sobra depois do pagamento (alerta de saldo insuficiente); pode marcar uma conta como **favorita** da rede, que já vem escolhida ao incluir no banco / montar o pagamento do dia / novo pagamento do proprietário. Migration **265** (`bpo_cp_conta_banco`). Build ok, lint sem erro novo. ✅ 265 aplicada (db push em 11/12/2026). ⏳ Conferir no navegador | `supabase/migrations/265_bpo_cp_contas_banco.sql`, `src/services/bpoContasPagarService.js`, `src/components/bpo/PainelContasPagarBpo.jsx` |
| 1.51.0 | **Menu lateral com grupos (acordeão)** nos dois portais. Admin: Consultoria → Relatórios / Análises; BPO → Caixas / Contas / Fiscal (Pendências fica no 1º nível por causa do contador); a seção Ferramentas entrou em Configurações → Sistema. Cliente: BPO → Caixa / Contas BPO / Fiscal. Regra única `resolverGrupo` (`menuGrupos.js`): grupo some sem filhos permitidos e vira item simples com um só. `primeiraPaginaAdmin` passou a achatar os grupos (`itensDoMenuAdmin`); submenu destaca pelo `hrefAtivo`. Sem mudança de rota/guarda. **Moldura do conteúdo** (desktop, os dois portais): `MolduraConteudo.jsx` — camada fixa sem cliques cuja sombra (`.moldura-conteudo` no index.css) pinta com a cor do menu tudo fora de um painel arredondado; a página continua rolando a janela (sticky/scroll intactos); posição esquerda por modo do menu (`classesModoMenu().moldura`); sem as bordas entre menu, cabeçalho e conteúdo. **Abas padrão** (`ui/AbasPagina.jsx`, modelo pasta, ~50 telas): conteúdo da aba dentro de um painel colado na aba ativa (curvas côncavas `.aba-pasta-ativa`), `alturaTotal` (painel até o fim da página) e `alturaFixa` (só o conteúdo rola — Cadastros). **Filtros flutuantes** (`ui/FiltrosFlutuantes.jsx`, ~40 telas): barra de filtros que sai da tela vira botão de vidro no canto superior direito; o clique faz a própria barra flutuar (sem remontar). Espaçamento interno da moldura = 24px nos 4 lados (sticky com sangria ajustados). **Tarefas (admin):** filtros na linha de cima e nada carrega sem rede; **Agenda** no estilo Google (grade de horas, linha da hora atual, mês com horários). **Menu da conta** no avatar (`MenuUsuario`): corrige logoff acidental com a barra recolhida (o Sair invisível ficava sobre o avatar). **Impressão sempre clara** (`lib/impressaoClara.js`) e **`.folha-clara`** (regras `html.dark` e `dark:` ignoram o que está dentro; via `:not(:where())`, sem mudar especificidade) — prévia do contrato em folha branca, fundo desfocado e zoom. Fade de entrada do AppLayout sem transform (quebrava `fixed`). `npm test` 155/155 (novo `clienteNavegacao.test.js`), build ok, lint sem erro novo. ⏳ Conferir no navegador as telas do cliente migradas | `src/components/layout/adminNavegacao.js`, `src/components/layout/cliente/clienteNavegacao.js`, `src/components/layout/menuGrupos.js`, `src/components/layout/MolduraConteudo.jsx`, `AppLayout.jsx`, `ClienteLayout.jsx`, `Sidebar.jsx`, `ClienteSidebar.jsx`, `ControleMenuLateral.jsx`, `src/components/ui/AbasPagina.jsx`, `src/components/ui/FiltrosFlutuantes.jsx`, `src/components/tarefas/VisoesTarefas.jsx`, `src/lib/impressaoClara.js`, `src/index.css` |
| 1.50.0 | **Manifestação de Notas — fase 4: SEFAZ com certificado A1** (DECISIONS D33). Certificados por raiz de CNPJ no Vault (só N3, botão "Certificados A1" na fila); quadro SEFAZ no detalhe com **Ciência** e **Confirmação da Operação**; "Buscar XML" cai para a **Distribuição DF-e** (Webposto passa a ter XML sem anexo); regra **Ciência automática** após a sincronização; bloqueio por consumo indevido. Ponte Node na Vercel `api/sefaz.js`. **Correção:** o `Toast` não aparecia em 12 telas (recebiam `tipo`/`mensagem` em vez de `type`/`message`) — o componente aceita as duas formas e some sozinho. Migration **264**, Edge nova **`nf-sefaz`**, `nf-xml` e `nf-manifestacao-sync` republicadas. `npm test` 150/150, build ok, lint sem erro novo. ✅ Publicado em 10/12/2026: ponte em `https://www.cci.app.br/api/sefaz` (sem segredo → 401; com segredo e host fora da SEFAZ → 400), `SEFAZ_PONTE_SEGREDO` na Vercel (Production) e `SEFAZ_PONTE_URL`/`SEFAZ_PONTE_SEGREDO` no Supabase; `nf-sefaz` sem sessão → 401. ⏳ **Falta:** cadastrar o 1º certificado A1 e testar Ciência e XML com uma nota real | `supabase/migrations/264_nf_manifestacao_fase4_sefaz.sql`, `supabase/functions/_shared/sefaz.ts`, `supabase/functions/nf-sefaz`, `api/sefaz.js`, `vercel.json`, `src/components/nf/ModalCertificados.jsx`, `src/components/nf/CaixaSefazNota.jsx`, `src/components/ui/Toast.jsx` |
| 1.49.0 | **Manifestação de Notas — fase 3: XML da nota** (DECISIONS D32). Itens do XML (`nf_manifestacao_xml_item`) importados do ERP (Autosystem `nfe_xml`), do XML anexado ou de arquivo; ligação automática ao conferido (vínculo da rede → sugestão `produto_fornec` do Autosystem → código de barras) com fator; painel da CCI com quantidade esperada × conferida, ligação manual que grava o **vínculo da rede** (`nf_produto_vinculo`), "Vínculos do ERP" e **comparação com a última compra** (Webposto); regra **Conferência pelo XML** (cliente confere sem ver a quantidade, "Não veio"; envio só com tudo resolvido). Migration **263**, Edge nova **`nf-xml`** (sessão conferida antes de procurar a nota). `npm test` 150/150 (9 novos em `utils/nfeXml`), build ok. ✅ Publicado em 10/12/2026. ⏳ Falta testar com notas reais (XML do Autosystem, anexo do Webposto, comparação de preço) | `supabase/migrations/263_nf_manifestacao_fase3_xml.sql`, `supabase/functions/nf-xml`, `src/utils/nfeXml.js` (+ teste), `src/components/nf/PainelXmlNota.jsx`, `src/components/nf/ConferenciaXmlCliente.jsx` |
| 1.48.0 | **Manifestação de Notas — fase 2** (DECISIONS D31): fila da CCI com **todas as redes** (rede vira filtro), abas Aguardando lançamento / **Em lançamento** / **Sem entrada no ERP**, notas em aberto de qualquer data, leitura paginada, exportação CSV/PDF, resumo da sincronização de todas as redes; **Começar/Assumir lançamento** (`nf_iniciar_lancamento`); item com **validade** e **observação**; quantidade de itens informada; **embalagem lembrada** pela rede; **regras por rede** (só enviar com todos os itens; só produto do catálogo do ERP — desligadas, com auditoria); **câmera no iPhone** (ZXing/WebAssembly) e **Ler nota** pelo código de barras do DANFE. Migration **262**. `npm test` 141/141, build ok. ✅ Publicado em 10/12/2026 (1ª sincronização automática às 18h17: 7 redes ok, 6.274 notas lançadas pelo ERP, 239 pendentes). ⏳ Falta testar no navegador (fila, começar/assumir, regras, câmera no iPhone, ler nota) | `supabase/migrations/262_nf_manifestacao_fase2.sql`, `src/pages/AdminNfManifestacao.jsx`, `src/components/nf/LeitorCamera.jsx`, `src/components/nf/ModalLerChaveNota.jsx`, `src/utils/nfManifestacao.js` (+ teste) |
| 1.47.0 | **Manifestação de Notas — fase 1 do porte do NotaOK** (DECISIONS D30; plano em 4 fases: 1 servidor/segurança, 2 fila consolidada e quem lança, 3 XML, 4 SEFAZ com A1 — Visor360 fora). Status só por RPC (`nf_enviar`, `nf_trazer_de_volta`, `nf_lancar` com referência, `nf_devolver`, `nf_reabrir`) + trigger de guarda (fecha o S9 do módulo: cliente sem `notas_fiscais` não vê; status/motivos não mudam por UPDATE); histórico `nf_manifestacao_evento`; sincronização da rede inteira no servidor (Edge **`nf-manifestacao-sync`**, pg_cron de hora em hora 06h–22h nas redes com automática ligada), atualiza notas existentes; **nota com entrada no ERP é lançada sozinha** (Webposto `COMPRA`; Autosystem `nfe.nota_fiscal`/Confirmação), sem aviso ao cliente; notas sem empresa listadas na fila; barra de sincronização, "pelo ERP" nas lançadas, histórico e Reabrir no detalhe; "Trazer de volta" no cliente. Migration **261**. `npm test` 131/131, build ok, lint sem erro novo. ✅ 261 aplicada, função publicada e app no ar em 10/12/2026 (7 redes com a automática ligada; função recusa chamada anônima com 401). ⏳ Falta testar no navegador. A Edge `autosystem-nfe-manifestacao` ficou sem uso | `supabase/migrations/261_nf_manifestacao_fase1.sql`, `supabase/functions/nf-manifestacao-sync`, `src/services/notaManifestacaoService.js`, `src/pages/AdminNfManifestacao.jsx`, `src/pages/AdminNfManifestacaoDetalhe.jsx`, `src/pages/cliente/*/ClienteNotasFiscais.jsx`, `src/pages/cliente/webposto/ClienteNotaFiscalDetalhe.jsx` |
| 1.44.0 | **Caixa Administrativo no portal do cliente** (Webposto): permissão de cliente `caixa_administrativo` (Operacional), rota `/cliente/webposto/caixa-administrativo` e item no menu BPO; mesma página do admin com `portal="cliente"` (rede fixa, empresas liberadas). Cliente concilia e só desfaz conciliações feitas por clientes. Migration **260** (coluna `criado_por_tipo`, policies de cliente com empresas liberadas, rótulo da permissão). `npm test` 131/131, build ok, lint sem problema novo. ✅ Migration 260 aplicada em 09/12/2026 (5 policies de cliente criadas, 18 conciliações antigas marcadas como admin, rótulo conferido). ⏳ Não testado no navegador com usuário cliente | `supabase/migrations/260_caixa_adm_conciliacao_cliente.sql`, `src/pages/BpoCaixaAdministrativo.jsx`, `src/services/caixaAdmConciliacaoService.js`, `src/services/usuariosSistemaService.js`, `src/utils/permissoesCatalogo.js`, `src/App.jsx`, `src/components/layout/cliente/clienteNavegacao.js` |
| 1.43.0 | **Consultoria › Análise de cartões › Painel** (Webposto e Autosystem): topo Em atraso / Recebíveis hoje / Em aberto (ao vivo) + Taxa média do mês (taxa ÷ bruto); gráfico da taxa média dos últimos 12 meses por tipo; abas Recebíveis em atraso (tipo › cartão › títulos), A vencer (cartão × próximas datas), Cartões liquidados (bruto/líquido/taxa/taxa efetiva, abre por dia) e Análise gráfica (árvore de cartões + taxa diária por tipo). Liquidados importados para o banco (migration **259**, Edge `cartoes-sync-liquidados`, pg_cron 01:30 com 45 dias); em aberto ao vivo (Autosystem pela Edge nova `autosystem-cartoes-abertos`, já somado; Webposto pela Quality). Tipo pela modalidade cadastrada ou pelo nome. A análise antiga virou a aba "Margem por cartão". `utils/cartoesPainel` 13/13, `npm test` 131/131, build ok, lint limpo nos arquivos novos, sintaxe TS (esbuild). ✅ Migration 259 aplicada e as 2 funções publicadas em 09/12/2026. Conferido: importação de nov/26 da Rede Trivela (Webposto, 4 empresas, 735 linhas) e da Rede Diamante Negro (Autosystem, 323 linhas), HTTP 200; bruto = líquido + taxa em todas as linhas e taxas plausíveis (crédito ~3,3%, débito ~0,8%, PIX ~0,5%, benefícios 8–11%); RPC do painel ok; cron 04:30 UTC agendado; `autosystem-cartoes-abertos` recusa chave de servidor ("Rede não autorizada") como esperado. ⏳ Falta testar no navegador com admin logado (em aberto Autosystem e Webposto, importação dos 12 meses, abas) | `supabase/migrations/259_cartoes_liquidados.sql`, `supabase/functions/cartoes-sync-liquidados`, `supabase/functions/autosystem-cartoes-abertos`, `src/components/cartoes/PainelCartoes.jsx`, `src/services/cartoesPainelService.js`, `src/utils/cartoesPainel.js` (+ `.test.js`), `src/pages/ConsultoriaAnaliseCartoes.jsx` |
| 1.42.1 | **Sincronização Webposto estável** (diagnóstico de 09/12/2026: 8 das 13 empresas falhavam quase toda noite com 546 `WORKER_RESOURCE_LIMIT`; vendas gravadas sem itens em vários dias de nov/dez — até 55% em 26/11–01/12 — e os relatórios leem do cache tudo com mais de 2 dias). Worker processa **um dia por vez** (vendas → itens → dia `ok` em `cci_webposto_sync_dia`), retoma de `cursor_data`, devolve à fila após 90s ou erro (3 tentativas), trava no sweep de canceladas; fila no **servidor** (`cci_webposto_sync_tick`, pg_cron 1/min, máx. 3 simultâneos, órfãos reenfileirados); verificação de dias incompletos (90 dias) cria jobs `reparo`; status da rede corrigido (gravava `'rodando'`, recusado pela check); tela sem cancelamento pelo navegador, com bloco "dias incompletos" e "Limpar erros" mantendo 7 dias. Migration **258** (encerra os 203 jobs órfãos; 1ª verificação com 120 dias). Sintaxe TS (esbuild), `npm test` 118/118, build ok, lint sem erro novo. ✅ Funções publicadas e migration 258 aplicada em 09/12/2026. Conferido em produção: 203 órfãos encerrados; 1ª verificação (120 dias, <1s) achou 57 dias (41 com venda sem item + 16 sem registro) e criou 28 reparos — todos ok, sem retentativa; rodada das 13 empresas × 8 dias em 4 min 19 s, máx. 3 simultâneas, todas ok (7421: 7.182 vendas em 28 s), 41/41 chamadas HTTP 200, nenhum 546; vendas sem item nos últimos 90 dias: 0; 1.573 dias ok, 0 incompletos. ⏳ Falta ver a 1ª noite pelo cron (01:00) e a tela nova no navegador | `supabase/migrations/258_webposto_sync_fila_dia.sql`, `supabase/functions/webposto-sync-vendas`, `supabase/functions/webposto-sync-vendas-batch`, `src/services/webpostoSyncService.js`, `src/pages/AdminWebpostoSync.jsx` |
| 1.42.0 | **Fluxo de Caixa › Detalhar até + impressão**: mesmo seletor de nível da DRE (fluxo e aba Por Empresa) e mesmo padrão visual nas linhas impressas (cor teal da marca), detalhe no cabeçalho do PDF; nome com "=" não duplica o marcador. `utils/dreNiveis` virou `utils/niveisMascara` e o seletor foi para `components/relatorios/SeletorNivelMascara.jsx` (usado pelos dois). Testado no navegador (Dona Rosa II, Nov/26: níveis 1/2/3/Contas e prévia de impressão simulada; essa empresa não tem contas mapeadas na máscara Padrão, então as contas não foram vistas no papel) | `src/pages/RelatorioFluxoCaixa.jsx`, `src/pages/RelatorioDRE.jsx`, `src/utils/niveisMascara.js`, `src/components/relatorios/SeletorNivelMascara.jsx` |
| 1.41.0 | **DRE › Detalhar até + impressão**: seletor de nível (1…N, Contas) na DRE e na aba Por Empresa; impressão WYSIWYG (contas/lançamentos abertos saem no papel) com novo visual (cor da CCI, espaçamento, peso por tipo de linha, resultado final em destaque). Testado no navegador (Dona Rosa II, Nov/26: níveis 1/3/Contas e prévia de impressão simulada). `utils/dreNiveis` 3/3 | `src/pages/RelatorioDRE.jsx`, `src/utils/dreNiveis.js` (+ `.test.js`) |
| 1.40.0 | **Pendências › anexos**: print (Ctrl+V), imagem ou arquivo ao enviar/editar a pendência; cliente vê em "Anexos da CCI". Migration **257** (`cci_pendencia_anexo` + bucket `pendencias-anexos`). `comprimirImagem` saiu do tarefasService para `utils/`. `npm test` 115/115, lint dos arquivos e build ok; ⏳ não testado no navegador; anexo nas respostas ainda não (a tabela já tem `resposta_id`) | `supabase/migrations/257_pendencia_anexos.sql`, `src/services/pendenciasService.js`, `src/components/pendencias/AnexosPendencia.jsx`, `src/pages/AdminPendencias.jsx`, `src/pages/cliente/webposto/ClientePendencias.jsx` |
| 1.39.0 | **Caixa Administrativo › Conciliações por depósito**: seletor Extrato / Conciliações por depósito; relatório por conta caixa com cada depósito no dia dele e as entradas que o compõem abaixo (soma, diferença, totais do dia e do período). Seletor **Sangrias: por sangria / agrupadas por turno** no Extrato e no relatório; conciliar no modo turno grava o turno como um item (`m:<movimento>`). Sem migration (usa as conciliações da 252). `npm test` (caixaAdministrativo 11/11), lint do arquivo e build ok; ⏳ não testado no navegador | `src/pages/BpoCaixaAdministrativo.jsx`, `src/utils/caixaAdministrativo.js` (+ `.test.js`) |
| 1.38.0 | **Contas a pagar › Contas recorrentes** (só CCI): cadastro de contas que se repetem (dias do mês/semana, datas no ano, antecedência), ocorrências a marcar como "Lançado no sistema"/"Não haverá", aba Recorrentes, bloco fixo no topo do painel e contador no cabeçalho do admin (ficam até marcar), marcador na Agenda e aviso no sino (pg_cron). ✅ publicado em 07/12/2026; migration 256 aplicada em 07/12/2026 e testada na tela (cadastro, contador do cabeçalho, bloco do topo, marcação, exclusão) | `supabase/migrations/256_bpo_cp_recorrentes.sql`, `src/components/bpo/ContasRecorrentesBpo.jsx`, `src/hooks/useContasRecorrentes.js`, `src/services/bpoContasRecorrentesService.js`, `src/utils/contasRecorrentes.js` (+ `.test.js`), `src/components/bpo/PainelContasPagarBpo.jsx`, `src/components/layout/LembreteRecorrentes.jsx`, `src/hooks/useRecorrentesPendentes.js`, `src/pages/BpoContasPagar.jsx` |
| — | **Outras contas a pagar (cliente):** escolha "Sem nota fiscal / Com nota fiscal" no formulário (coluna `tem_nota_fiscal`, migration 255, padrão sem nota) com selo "Com NF" nas listas do cliente e da CCI e campo no detalhe do admin; beneficiário marcado como "(opcional)" (já não era validado). ✅ Migration 255 aplicada em 07/12/2026 (coluna conferida via REST) antes do front. Build ok, `npm test` 103/103, lint sem erro novo; não testado no navegador | `supabase/migrations/255_outra_conta_tem_nota_fiscal.sql`, `src/services/outraContaService.js`, `src/pages/cliente/webposto/ClienteOutrasContas.jsx`, `src/pages/AdminOutrasContas.jsx` |
| — | **Prioridade 3 da análise de 04/12/2026** (performance/manutenção): (1) code splitting — 90 páginas/layouts de `App.jsx` via `lazyComRetry` (recarrega 1x se o chunk sumiu após deploy) + `Suspense` no `App` e em volta do `<Outlet>` dos dois layouts; chunk inicial 5,97 MB → 420 KB (gzip 1,52 MB → 127 KB); (2) `npm audit fix`: 14 → 1 vulnerabilidade (resta `xlsx`, sem correção); (3) 14 arquivos mortos removidos; (4) `motor.test.mjs` no `npm test`; (5) `ia-proxy` só manda `thinking: adaptive` a modelos 4.6+ (Haiku 4.5 dava 400); lista de modelos do admin com Opus/Sonnet/Haiku 5.5 (mantém os antigos; o modelo em uso não mudou). ✅ `ia-proxy` publicado em 05/12/2026 (anon → 401 conferido). `npm test` 103/103, build ok, lint 366 → 347 problemas; front não testado no navegador | `src/App.jsx`, `src/lib/lazyComRetry.js`, `src/components/ui/CarregandoPagina.jsx`, `src/components/layout/AppLayout.jsx`, `…/cliente/ClienteLayout.jsx`, `package-lock.json`, `src/lib/contratos/motor.test.js`, `supabase/functions/ia-proxy`, `src/pages/AdminConfiguracoes.jsx` |
| — | **Prioridade 2 da análise de 04/12/2026** (segurança/robustez): (1) Edge Functions conferem a **assinatura** do JWT (`claimsVerificados` em `_shared/auth-jwt.ts`) em `autosystem-*`, `ia-proxy`, `inter-api`, `push-enviar` — antes só faziam `atob` e dependiam do `verify_jwt`; (2) `supabase/config.toml` com `verify_jwt` por função; (3) `empresas_permitidas` nas 16 `autosystem-*` que recebem empresa (lista vazia recusada para usuário restrito); (4) ERP Autosystem: timeout de conexão 15 s, `statement_timeout` 110 s, HTTPS 120 s, erro do proxy sem URL; (5) `auth-refresh` com rotação condicional (`revoked_at is null`); `auth-reset` consome o token antes, checa o erro de `cci_definir_senha` e revoga as sessões; (6) migration 254: gerente cliente não gere outro gerente nem quem tem mais empresas, `cci_admin_definir_senha` revoga sessões; (7) front: `renovar()` não ressuscita sessão nem mistura token de outro usuário; B2; corrida da carga em Vendas Autosystem; DRE Webposto avisa (aviso amarelo) quando a Quality falha em vez de mostrar zerado. ✅ Migration 254 aplicada e 31 funções publicadas em 05/12/2026 (26 `autosystem-*` + `ia-proxy`, `inter-api`, `push-enviar`, `auth-refresh`, `auth-reset`); front no commit `9fedc48`. Conferido em produção: anon sem EXECUTE nas 2 RPCs da 254; anon key → "Rede não autorizada"/401/403; JWT forjado → 401; só as 4 `auth-*` sem `verify_jwt`. ⏳ Falta conferir com usuário real logado (admin e cliente) que relatórios Autosystem e IA continuam abrindo. Lint sem erro novo, `npm test` 102/102, build ok, sintaxe TS das funções conferida com esbuild (sem `deno check`) | `supabase/functions/_shared/*`, `supabase/functions/autosystem-*`, `supabase/functions/{ia-proxy,inter-api,push-enviar,auth-refresh,auth-reset}`, `supabase/config.toml`, `supabase/migrations/254_seguranca_gerente_e_sessoes.sql`, `src/lib/authToken.js`, `src/components/AnaliseLancamentosResult.jsx`, `src/pages/cliente/autosystem/ClienteComercialVendas.jsx`, `src/pages/RelatorioDRE.jsx` |
| — | **Prioridade 1 da análise de 04/12/2026** (segurança + bugs): (1) cache v3 do Webposto com chave por empresas + período (`chaveEscopo`) em Operação, Vendas e contas a pagar/receber do Dashboard — antes trocar a empresa mostrava dados da anterior por até 24 h; (2) logout/login/modo demo limpam cache v3 (IndexedDB+RAM) e cache da Quality — antes o próximo usuário do aparelho via os dados do anterior; (3) migration 256 fecha `ofx_correlacoes_listar` (anon lia extratos conciliados); (4) B1 corrigido; (5) `auth-reset`: `ilike` sem curingas (`%`/`*` recusados, `_` escapado), resposta igual exista ou não o e-mail, no máx. 1 link/2 min e 5/h por usuário; (6) `ia-proxy`: modelo do body só para admin, `max_tokens` com teto (config ou 32k), thinking só pode ser desligado pelo body. ✅ Migration 253 aplicada e `auth-reset` (`--no-verify-jwt`, v13) / `ia-proxy` (v11) publicados em 05/12/2026 — conferido em produção: anon recebe `permission denied` em `ofx_correlacoes_listar`; `auth-reset` responde `{ok:true,enviado:true}` para `%`, `a%` e e-mail inexistente; `ia-proxy` com anon key → 401. Front publicado no commit `cee2abc`. Lint sem erro novo, `npm test` 102/102, build ok; front não testado no navegador | `src/services/webpostoCacheV3.js`, `src/lib/auth.js`, `src/pages/cliente/webposto/ClienteComercialOperacao.jsx`, `…/ClienteComercialVendas.jsx`, `…/ClienteDashboard.jsx`, `src/pages/Parametrizacoes.jsx`, `supabase/migrations/253_seguranca_ofx_correlacoes_listar.sql`, `supabase/functions/auth-reset`, `supabase/functions/ia-proxy` |
| 1.36.0 | **Caixa Administrativo**: transferência de sangria do turno aberta sangria por sangria (hora, funcionário, COO), filtro de contas caixa, barra de filtros fixa com vidro líquido e **conciliação entradas × saídas** (coluna Conciliado, saldo conciliado, entradas de cada saída). ✅ publicado em 04/12/2026 (commit `59a0587`; migration 252 aplicada; "Carregar" busca só as contas escolhidas; filtros fixos onde nascem; destaque amarelo + ícone de relatório nas saídas) | `src/pages/BpoCaixaAdministrativo.jsx`, `src/utils/caixaAdministrativo.js` (+ `.test.js`), `src/services/caixaAdmConciliacaoService.js`, `supabase/migrations/252_caixa_adm_conciliacao.sql` |
| 1.35.0 | **Diagnosticar › API Boa Vista (e-extrato)**: busca as vendas de cartão pela API da Boa Vista (retorno/v9/venda) em vez de planilhas, no mesmo formato dos arquivos. Credenciais por rede (só escrita, ficam no servidor), código de loja por empresa, teste de conexão e consulta livre dos outros serviços. ⏳ Em teste — migration 251 aplicada e função publicada em 03/12/2026; front publicado em 03/12/2026 (PR #1, commit `7e158ef`), aguardando credenciais reais | `supabase/migrations/251_boavista_eextrato.sql`, `supabase/functions/boavista-eextrato`, `src/components/conciliacao/FonteBoaVista.jsx`, `src/services/boaVistaEextratoService.js`, `src/utils/boaVistaEextrato.js`, `src/pages/BpoDiagnosticarCartoes.jsx` |
| 1.34.1 | **Caixa Administrativo** como extrato por conta caixa (saldo anterior, lançamentos por dia na ordem de lançamento, totais diários, saldo composto) e item movido de Consultoria para o menu **BPO** (permissão `caixa_administrativo` no grupo BPO). ✅ publicado em 03/12/2026 (PR #2, commit `3c642ca`) | `src/pages/BpoCaixaAdministrativo.jsx`, `src/components/layout/adminNavegacao.js`, `src/services/usuariosSistemaService.js` |
| 1.34.0 | Rotina por **escala de trabalho** (trabalha N × folga M, posição no ciclo na data de início, prévia dos dias) — igual ao Visor360 (cci_v360_as 0153). ✅ migration 250 aplicada e publicado em 03/12/2026 (commit `787ad6a`) | `supabase/migrations/250_rotina_escala.sql`, `src/utils/tarefas.js`, `src/components/tarefas/FormulariosTarefas.jsx`, `src/utils/tarefasEscala.test.js` |
| 1.33.6 | Primeiro acesso por link no e-mail (48 h) em vez de definir a senha direto; `auth-reset` não devolve mais o token na resposta | `auth-reset`, `auth-primeiro-acesso`, `ClienteCriarSenha.jsx`, `authResetService.js`, `userImportService.js` |
| 1.33.5 | Segurança (pendências médias): reset de senha gera senha temporária aleatória; chave Anthropic só no servidor (tela de Configurações mostra "Chave configurada"); auth nas Edge Functions de sync/NF; token de reset em hash; migration 249 (storage por empresa, mix/OFX/máscaras, `senha_hash` e `api_key` fora do SELECT) | migration 249, `functions/_shared/autorizar-servidor.ts`, `auth-reset`, `configuracoesIaService.js`, `iaSharedHelpers.js`, `insightsService.js`, `CciUsuarios.jsx` |
| — | Segurança (críticas): migration 248 fecha funções SECURITY DEFINER expostas a anon e filtra `v_cci_webposto_vendas_validas` por rede | migration 248 |
| 1.33.1 | Pendências: aviso ao abrir o app virou um modal único que leva à página (a resposta saiu do aviso); página aberta a destinatários sem a permissão (veem só as destinadas a eles); pendência agendada passa a notificar quando a hora chega | `src/components/layout/cliente/ModalPendenciasLogin.jsx`, `src/services/pendenciasService.js`, `src/App.jsx`, migration 247 |
| 1.33.0 | Pendências do BPO: escolher as pessoas que recebem, notificação (sino/push) para o cliente e de volta para a CCI, aviso ao abrir o app com resposta ali mesmo, rede Autosystem, item no menu BPO | `src/pages/AdminPendencias.jsx`, `src/components/layout/cliente/ModalPendenciasLogin.jsx`, `src/pages/cliente/webposto/ClientePendencias.jsx`, `src/components/pendencias/ConversaPendencia.jsx`, `src/services/pendenciasService.js`, migration 246 |
| 1.32.0 | Contas a pagar: conta bancária por pagamento (contas do cadastro), contas fora do sistema (DDA não pagar / incluída pelo proprietário), relatório do dia WhatsApp + PDF | `src/components/bpo/PainelContasPagarBpo.jsx`, `src/services/bpoContasPagarService.js`, migrations 244–245 |
| 1.31.1 | Botão "Atualizar rascunho" (contrato ← proposta + catálogo de serviços) | `src/pages/contratos/AbaRascunhos.jsx`, `contratosService.atualizarRascunho` |
| 1.31.0 | Contrato no padrão de mercado (corpo + Anexo I serviços + Anexo II preços, testemunhas) | `src/lib/contratos/motor.js`, `src/data/clausulasSeed.js`, migration 243 |
| 1.30.1 | Sessão expirada: renova o token e repete; mensagem clara | `src/lib/supabase.js`, `src/lib/authToken.js` |

**Pendências 1.33.0 (02/12/2026) — pronto, falta commit e deploy.** Migration 246 **aplicada em produção** pelo SQL Editor do painel (a CLI desta máquina está logada numa conta sem acesso ao projeto e não há `SUPABASE_DB_PASSWORD`; a versão `246` foi registrada à mão em `supabase_migrations.schema_migrations`). Verificado: (a) estado do banco após a migration (colunas, constraint, policies, triggers, publicação realtime); (b) gatilhos e RLS no banco real, numa transação desfeita no final — notificação ao destinatário, autoria carimbada, colega da mesma rede não vê, resposta notifica o admin que criou e vice-versa; (c) telas no navegador (`npm run dev`): lista e formulário do admin com redes e pessoas reais, conversa, menu BPO; aviso e página do cliente com respostas do servidor **simuladas** na aba. **Não foi feito** um envio real ponta a ponta (não há rede/usuário de teste — criaria notificação para um cliente de verdade); o primeiro envio real vale como teste final, inclusive do push. Lint dos arquivos alterados limpo, `npm test` 86/86, `npm run build` ok.

Fora isso, nenhuma funcionalidade está pela metade (`supabase/.temp/cli-latest` **não deve ser commitado**).

Pendência operacional conhecida: no contrato da rede **Posto Capixaba**, os serviços "Escrituração de Notas Fiscais…" e "Validação de Fechamento de Caixa" estão com categoria **consultoria** no catálogo, o que faz aparecer a cláusula de DRE/Fluxo. Correção: mudar a categoria para BPO em Contratos › Serviços e clicar "Atualizar rascunho".

### 2.2 Bugs confirmados

| # | Problema | Onde | Efeito |
|---|---|---|---|
| B1 | ✅ **Corrigido (05/12/2026)** — `setMapeamentos` não existia | [src/pages/Parametrizacoes.jsx:100](../src/pages/Parametrizacoes.jsx#L100) | excluir a máscara selecionada mostrava erro (ReferenceError) **depois** de já ter excluído no banco |
| B7 | ✅ **Corrigido (05/12/2026)** — cache v3 do Webposto com chave só `pagina:chaveApiId` e não limpo no logout | `webpostoCacheV3.js`, `auth.js`, páginas Webposto | trocar empresa/período mostrava dados da seleção anterior (até 24 h); próximo usuário do aparelho via dados do anterior |
| B2 | ✅ **Corrigido (05/12/2026)** — `useEffect` depois de `return` antecipado (linha 253) | [src/components/AnaliseLancamentosResult.jsx:287](../src/components/AnaliseLancamentosResult.jsx#L287) | viola rules-of-hooks; pode quebrar ao alternar entre resultado vazio e não vazio |
| B3 | Aba **Insights** da DRE chama `api.anthropic.com` direto do navegador, sem chave e com modelo fixo `claude-sonnet-4-5-20250929` | `src/services/insightsService.js` (`gerarInsightsIA`), `src/components/dre/InsightsView.jsx` | provavelmente sempre falha (401); contraria a regra "IA só via `ia-proxy`" |
| B4 | Possível loop de redirecionamento do cliente | `src/utils/clientePrimeiraPagina.js` não conhece `/bpo/contas-pagar`, `/lmc`, `/pendencias`, `/compras`, `/documentos` | usuário sem `dashboard` e só com essas permissões cai em `/dashboard`, que redireciona para si mesmo (🔎 inferido) |
| B5 | `cci_plano_contas`: defaults violam os CHECKs | migrations do plano de contas CCI | insert sem informar `classificacao`/`natureza` falha |
| B6 | Rotas `/admin/financeiro/banco-inter` e boletos guardadas por `contas_pagar`; a Edge exige `banco_inter`/`contas_receber` | `src/App.jsx`, `supabase/functions/inter-api` | usuário com só `contas_pagar` vê a tela e recebe 403; a permissão admin `contas_receber` não é checada em nenhum guard |

### 2.3 Inconsistências de regra (detalhes em [BUSINESS_RULES.md §11](BUSINESS_RULES.md#11-regras-não-verificadas-contradições-e-observações-consolidado))

- DRE/Fluxo: campos `sinal` e `formula` dos grupos são editáveis mas não usados no cálculo; subtotal/resultado calculados de formas diferentes na DRE (cumulativo por posição) e no Fluxo (soma das raízes).
- Produtividade Webposto atribui por `VENDA_ITEM.funcionarioCodigo`; os demais módulos usam `VENDA.funcionarioCodigo`.
- Fechamento de caixa do cliente e conferência de recebimentos usam `Σ CAIXA.diferenca` (não leem `VALE_FUNCIONARIO`) — caixa consolidado aparece sem diferença.
- Contratos/propostas: desconto calculado diferente no admin e na página pública; "Converter em contrato" não exige proposta aceita e pode duplicar; proposta pode ser aceita pelo link sem ter sido enviada; reajuste é só texto.
- Dias úteis: contas a pagar considera feriados nacionais; a tarefa de depósito das sangrias só pula fim de semana.
- Chaves de permissão `conferencia_recebimentos*` usadas na RLS (206/208) não existem mais no catálogo.
- Excluir a **última empresa** de uma rede (`clientesService.excluirCliente`) não exclui a rede (`chaves_api`/`as_rede`): a rede fica ativa e vazia e continua nos dropdowns (que listam redes), mas some da tela Clientes (que lista empresas). Caso real em 03/12/2026: "Rede Capixaba" duplicada — a órfã foi removida com `cci_excluir_rede`. **Corrigido na 1.33.3:** ao excluir a última empresa, a tela Clientes oferece excluir a rede (`oferecerExcluirRedeVazia` em `src/pages/Clientes.jsx` + `clientesService.contarEmpresasDaRede`). Redes já vazias de antes continuam invisíveis na tela Clientes (não listadas).
- LMC: tolerância ANP 0,6% só destaca visualmente; `%` do resumo e do dia usam denominadores diferentes.

### 2.4 Dívida técnica

- Lint com 380 problemas (rodar `npm run lint` antes de grandes refactors).
- Chamadas a `supabase` fora de `services/`: `AdminPortalDemo.jsx`, `cliente/webposto/ClienteComercialVendas.jsx`, `hooks/useChaveApi.js`, `hooks/useAtualizacaoAutomatica.js`, `utils/vendasArvoreWebposto.js`.
- ✅ **Removidos (05/12/2026):** `extratosBancariosService`, `ofxCorrelacaoService`, `nfseAgendamentosService`, `webpostoCacheV2`, `layout/TopBar.jsx`, `ui/EmptyState.jsx`, `vendas/ModalCarregando*.jsx`, `useIsDark`, `utils/cacheClienteWebposto`, `utils/chartTheme`, `utils/pdfHistoricoUsuarios`, os dois `ClienteFinanceiro.jsx` (ficam no histórico do git). Ainda morto: `cascataRevogarPermissoes` (chama RPC já fechada); RPCs sem chamador `cci_webposto_resumo_3periodos`, `_dia_produto`, `_lucro_bruto_categoria_mensal`, `_vendas_resumo_periodo`.
- Tabela legada `nfse_agendamentos` (substituída por `agendamentos_nf`).
- `scripts/run-migration.mjs` obsoleto (mantém `pg` nas dependências); `scripts/fix-acentos.mjs` depende de `@babel/parser` não declarado.
- ✅ `motor.test.mjs` entra no `npm test` pelo wrapper `src/lib/contratos/motor.test.js` (05/12/2026).
- Bundle: com `lazyComRetry` por rota (05/12/2026) o chunk inicial caiu de ~6 MB para ~420 KB; página nova → adicionar em `App.jsx` como `lazyComRetry(() => import(...))`.
- `package.json` com `version: 0.0.0` (a versão real é a do `novidades.json`).
- ✅ `supabase/config.toml` versiona o `verify_jwt` de cada função (05/12/2026) — **função nova precisa de um bloco lá**.
- Arquivos `v*.json`/`vfp*.json` na raiz: dumps da Quality com dados reais (CPF/CNPJ) — ignorados pelo git, mas convém apagar localmente (LGPD).

### 2.5 Documentação desatualizada encontrada

| Documento | Afirmação | Realidade |
|---|---|---|
| `CLAUDE.md` | "there are no tests / no test runner" | Vitest + 10 arquivos de teste |
| `CLAUDE.md` (Two portals) | login "compares the password directly" | login via Edge `auth-login` com bcrypt |
| `CLAUDE.md` (AI features) | Anthropic chamada direto do navegador | `ia-proxy` (exceto o resíduo B3); `carregarConfiguracaoIa()` ainda copia a chave para `localStorage` em navegadores admin |
| `CLAUDE.md` (residuais) | coluna `senha` em texto ainda existe | removida na migration 131 |
| `CLAUDE.md` regra 3 | chaves Quality/Asaas ficam no servidor | Quality: navegador do cliente lê `chaves_api.chave` da própria rede (decisão "Opção A"); Asaas: navegador do admin lê `configuracoes_asaas.api_key` |
| `CLAUDE.md` | proxies só no Vite dev | em produção são rewrites do `vercel.json` |
| `CLAUDE.md` | `convert_to LATIN1` só funciona em TCP | `decodeBytea` trata os dois modos |
| `CLAUDE.md` / `FASE3_RLS.md` | todos os buckets allow-all | `tarefas-evidencias` e `sangrias-retiradas` já têm policy por tenant; 3 continuam allow-all |
| `docs/seguranca/MAPA_TENANT.md` | "7 tabelas sem RLS" | todas as 110 têm RLS |
| `docs/seguranca/PLANO_OPCAO2.md` | 20 funções `autosystem-*`; sync só por cron/service_role | 26 funções; o navegador também dispara o sync |
| `MAINTENANCE.md` | regex do catch-all `/((?!api/).*)` | `vercel.json` usa `/((?!api/|assets/).*)` |
| `README.md` | template do Vite | não descreve o projeto (use `docs/README.md`) |

---

## 3. Próximas tarefas (sugeridas pela análise)

> Nenhuma destas tarefas foi pedida explicitamente; são as pendências encontradas, priorizadas. Confirmar com o responsável antes de executar.

| # | Tarefa | Prioridade | Depende de | Critério de conclusão |
|---|---|---|---|---|
| T1 | ✅ **Feita em 03/12/2026** — **Confirmar ACL real** das funções `SECURITY DEFINER` citadas em 5.1 (`has_function_privilege`) e do `senha_hash` | 🔴 crítica | — | tabela com `anon`/`authenticated` × EXECUTE para cada função |
| T2 | ✅ **Feita (248, 03/12/2026)** — Fechar `as_rede_set_credenciais` / `as_rede_create_full` (admin-only) | 🔴 crítica | — | anon/cliente recebe erro; admin continua cadastrando rede |
| T3 | ✅ **Feita (248, 03/12/2026)** — View `v_cci_webposto_vendas_validas` filtrando pela rede do JWT, anon revogado | 🔴 crítica | — | cliente de uma rede não vê vendas de outra; dashboards continuam funcionando |
| T4 | ✅ **Feita (248, 03/12/2026)** — Revogado de `anon, authenticated`: `cci_definir_senha`, `cci_verificar_senha`, `as_rede_crypto_key/encrypt/decrypt`, `cci_webposto_dispara_worker`, `cci_notificar`, `cci_usuarios_da_empresa`, `cci_admins_com_permissao` | 🔴 crítica | — | `has_function_privilege('anon',…)` = false (conferido) |
| T5 | ✅ **Feita (1.33.5)** — autorização em `webposto-sync-vendas(-batch)` e `agendamentos-nf-emitir` | 🟠 alta | — | anon key → 403 (conferido); chave do cron passa |
| T6 | ✅ **Feita (249)** — checagem em `*_produto_mix_*` e `ofx_correlacao_*` | 🟠 alta | — | RPC rejeita rede de outro tenant |
| T7 | ✅ **Feita (249)** — policies de `mascara_dre_rede`/`mascara_fluxo_rede` | 🟠 alta | — | sem `using(true)` nessas tabelas |
| T8 | ✅ **Feita (249)** — policies por empresa nos buckets `extratos-bancarios`, `nfs-manifestacao`, `outras-contas` | 🟠 alta | — | anon não lista/baixa arquivos (conferido) |
| T9 | Corrigir B1, B2, B3 (InsightsView via `ia-proxy` ou remover a aba), B4, B6 | 🟡 média | — | lint sem `no-undef`/`rules-of-hooks`; telas funcionam |
| T10 | Aplicar `empresas_permitidas` nas tabelas tenant por rede e o escopo de admin N1 fora das 4 tabelas de catálogo. **Parcial (05/12/2026):** as 16 `autosystem-*` que recebem empresa agora checam `empresas_permitidas` (`autorizarAcesso` + `exigirEmpresas`); faltam RLS por empresa nas tabelas de cache Webposto, permissão por feature nas `autosystem-*`, e o escopo N1 | 🟡 média | decisão de produto | usuário restrito não lê dados de empresa não liberada via PostgREST |
| T11 | Rotação de chaves (Quality, Asaas, Anthropic, senhas ERP) — [ROTACAO_CHAVES.md](seguranca/ROTACAO_CHAVES.md) | 🟡 média | — | checklist preenchido |
| T12 | CORS restrito às origens conhecidas; TLS no TCP do Autosystem por rede | 🟡 média | testes por rede | |
| T13 | Atualizar `CLAUDE.md` com as divergências de 2.5 | 🟢 baixa | — | sem afirmações desatualizadas |
| T14 | Limpar código morto e reduzir o lint | 🟢 baixa | — | `npm run lint` com poucos erros |
| T15 | Decidir o destino das telas mock/placeholder (Colaboradores, Documentos, Estoques WP, Contratos › Ativos, `/admin/relatorios`) | 🟢 baixa | decisão de produto | implementar ou remover rota/menu |

---

## 4. Como verificar o estado

```bash
npm test          # Vitest — deve passar 86/86
node src/lib/contratos/motor.test.mjs   # motor de contratos
npm run lint      # hoje ~380 problemas
npm run build
```

---

## 5. Segurança — pendências verificadas

Levantamento pelas migrations (ver [DATABASE.md, Parte C](DATABASE.md#parte-c--funções-triggers-e-infraestrutura)). **Confirmado no banco em 03/12/2026** (`has_function_privilege` + leitura do corpo das funções, T1 concluída): todas as funções abaixo têm EXECUTE para `anon` e `authenticated` (as default privileges do Supabase concedem; `revoke ... from public` sozinho não remove) e nenhuma tem checagem interna de chamador. Os itens que estavam ❓ passam a confirmados.

> **Corrigido na migration 248 (aplicada em 03/12/2026):** todo o quadro 5.1 e, de 5.2, `as_rede_get_credenciais`, `cci_notificar`/afins e `verificar_status_cron_nf`. Conferido depois do push: `has_function_privilege` = false para anon em todas; teste em transação desfeita — cliente vê só a própria rede na view, admin vê todas, anon nada; `as_rede_get_credenciais` devolve 0 linhas para cliente e continua entregando a senha ao service_role. **Falta validar no app** (login, reset, edição de rede AS, relatórios AS, painel de combustíveis WP, notificação de pendência).

### 5.1 Críticos

| Item | Situação |
|---|---|
| `as_rede_set_credenciais`, `as_rede_create_full` | ✅ **corrigido (248)** — exigem admin ou service_role; anon sem EXECUTE. (Antes: qualquer chamador trocava IP/URL do ERP de uma rede.) |
| View `v_cci_webposto_vendas_validas` | ✅ **corrigido (248)** — `WHERE` filtra pela rede do JWT (admin/service_role veem tudo), anon sem SELECT. (Antes: ignorava a RLS de `cci_webposto_venda*`.) |
| `cci_definir_senha` | ✅ **corrigido (248)** — só service_role. (Antes: anon trocava a senha de qualquer usuário.) |
| `cci_verificar_senha` | ✅ **corrigido (248)** — só service_role. (Antes: oráculo de senha para anon.) |
| `as_rede_crypto_key` / `_encrypt` / `_decrypt` | ✅ **corrigido (248)** — só service_role. (Antes: anon decifrava credenciais ERP.) |
| `cci_webposto_dispara_worker` | ✅ **corrigido (248)** — só service_role. (Antes: anon fazia o banco postar em URL arbitrária — SSRF.) |

### 5.2 Altos / médios

> **Corrigido na 249 + 1.33.5 (aplicado/publicado em 03/12/2026, commit `066c6a5`):** mix de produtos e correlação OFX (rede/admin), máscaras por rede (escrita admin), buckets `extratos-bancarios`/`nfs-manifestacao`/`outras-contas` (por empresa na pasta, via `cci_storage_empresa_visivel`), `senha_hash` e `configuracoes_ia.api_key` fora do SELECT de `authenticated`, auth em `webposto-sync-vendas(-batch)`/`agendamentos-nf-emitir` (`_shared/autorizar-servidor.ts`), chave Anthropic fora do localStorage, reset com senha aleatória, token de reset em SHA-256. **Conferido:** teste em transação desfeita (cliente vê 3 dos 27 anexos de NF — os da própria rede —, admin 27, anon 0; mix de outra rede = 0 linhas; senha_hash/api_key sem SELECT) e chamadas HTTP (anon → 403 nas 3 funções; chave do cron passa). **Fica fora:** chave Asaas no navegador, `empresas_permitidas`/escopo N1, CORS/TLS/rotação, primeiro acesso (abaixo).

- ✅ `as_rede_get_credenciais` — corrigido (248): só admin ou service_role recebem linha.
- ✅ `ofx_correlacao_*`, `chave_api_produto_mix_*`, `as_rede_produto_mix_*` — corrigido (249).
- ✅ `cci_notificar`, `cci_usuarios_da_empresa`, `cci_admins_com_permissao` — corrigido (248): só service_role.
- ✅ `senha_hash`: `authenticated` lê a coluna (confirmado; anon não) — o `revoke select (senha_hash)` não tem efeito; quem estiver logado lê o hash das linhas que a RLS deixa ver.
- ✅ `senha_hash` — corrigido (249): SELECT por coluna em `cci_usuarios_sistema` sem `senha_hash`. ⚠ coluna nova nessa tabela precisa de `grant select (col) ... to authenticated`.
- ✅ `mascara_dre_rede` / `mascara_fluxo_rede` — corrigido (249): leitura p/ logado, escrita admin.
- `empresas_permitidas` ignorado em tabelas por rede; escopo de admin N1 só nas tabelas de catálogo; 23 das 26 `autosystem-*` não checam permissão por feature.
- `ia-proxy` não exige a permissão `analise_ia`. **Reavaliado em 03/12/2026: não é falha.** `analise_ia` é permissão do catálogo **admin** (tela Consultoria › Análise de IA); o proxy também atende features do cliente e outras telas admin (Contratos, chats de DRE/Fluxo) que têm suas próprias permissões. Exigir `analise_ia` quebraria essas telas. O proxy já exige login (`cci_tipo`).
- ✅ `verificar_status_cron_nf` — anon revogado (248).
- ✅ Buckets `extratos-bancarios`, `nfs-manifestacao`, `outras-contas` — corrigido (249).
- ✅ Edge Functions `webposto-sync-vendas`, `-batch`, `agendamentos-nf-emitir` — só service_role ou admin (1.33.5).
- ✅ Chave Anthropic — só no servidor (249 + 1.33.5). ⏳ Chave Asaas ainda lida no navegador admin (precisa de proxy server-side).
- ✅ Reset de senha — senha temporária aleatória; tokens de reset guardados como SHA-256 (1.33.5).
- ✅ **Primeiro acesso / reset (1.33.6, publicado em 03/12/2026, commit `cea292c`):** (a) `auth-primeiro-acesso` `definir` deixava qualquer pessoa que soubesse o e-mail de um cliente sem senha definir a senha dele → desativado (410); o primeiro acesso agora pede um link por e-mail (`auth-reset` `solicitar` com `primeiroAcesso: true`, validade 48 h) e a senha é criada em `/redefinir-senha`. (b) `auth-reset` devolvia o token na resposta quando o e-mail falhava (fallback para a CCI repassar o link) — quem pedisse reset do e-mail de outra pessoa (admin inclusive) recebia o link → removido: o token nunca volta na resposta.
- Chave Quality (Webposto) é lida no navegador do cliente (`chaves_api.chave`) para chamar a API pelo proxy — é a arquitetura atual do portal Webposto; tirar exigiria um proxy server-side.
- Residuais já conhecidos: CORS `*`, TLS desligado no TCP do Autosystem, rotação de chaves pendente.
