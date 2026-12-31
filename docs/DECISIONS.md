# Decisões técnicas — Portal CCI

> Registro das decisões identificadas no código, nas migrations, nos docs e no histórico git (análise de 02/12/2026, commit `598f41c`).
> Cada decisão informa a **evidência**. Quando o motivo não está escrito em lugar nenhum, aparece **"motivo não documentado"** — não foi inventado.
> Formato: Contexto · Decisão · Motivo · Consequências. Decisões novas entram **no topo da seção 2** com data.

---

## 1. Índice

| # | Decisão | Área | Data/origem |
|---|---|---|---|
| D01 | Supabase como backend único, sem servidor próprio | Arquitetura | desde o início (abr/2026) |
| D02 | SPA React + Vite em JavaScript (sem TypeScript), deploy na Vercel | Tecnologia | desde o início |
| D03 | Código, banco e rotas em português | Padrão | desde o início |
| D04 | Dois portais com sessões independentes no `localStorage` | Arquitetura | desde o início |
| D05 | JWT próprio emitido por Edge Function, em vez de Supabase Auth | Segurança | 04/07/2026 |
| D06 | Autorização por RLS com helpers que leem claims do JWT | Segurança | 04/07/2026 |
| D07 | Escrita de usuários só por RPCs `SECURITY DEFINER`; senhas bcrypt no servidor | Segurança | jul–nov/2026 |
| D08 | Hierarquia de admin N1/N2/N3 e escopo de redes por admin | Segurança/produto | nov/2026 |
| D09 | Um cliente pertence a exatamente um ERP (Webposto XOR Autosystem); páginas duplicadas por ERP | Arquitetura | mai–jun/2026 |
| D10 | Webposto: navegador chama a Quality com a chave da própria rede ("Opção A") | Integração/segurança | 04/07/2026 |
| D11 | Webposto: cache de vendas sincronizado no Postgres + RPCs de agregação | Integração | 2026 (migr. 068–081) |
| D12 | Webposto: cache no navegador em RAM + IndexedDB (v3) | Performance | 08/06/2026 |
| D13 | Autosystem: consulta ao vivo no Postgres do cliente via Edge Function, TCP ou HTTPS/Cloudflare Tunnel | Integração | mai/jun 2026 |
| D14 | Credenciais do Autosystem cifradas com chave no Vault | Segurança | migr. 030–031 |
| D15 | IA (Claude) via Edge Function `ia-proxy` com streaming SSE | Integração/segurança | 04/07/2026 |
| D16 | Proxies `/api/quality` e `/api/asaas` (Vite em dev, rewrites Vercel em prod). Asaas substituído pela D47 | Infra | abr/2026 |
| D17 | Service layer obrigatório entre páginas e Supabase | Padrão | desde o início |
| D18 | Motores de cálculo puros e testados, compartilhados entre tela e IA | Padrão | out–nov/2026 |
| D19 | Travas e carimbos no servidor (triggers) | Padrão | 2026 |
| D20 | PWA com atualização por aviso (`registerType: 'prompt'`) e release notes em `novidades.json` | Produto/infra | jul/nov 2026 |
| D21 | Tracking (Google Tag/Meta Pixel) só nas landings | LGPD | 2026 |
| D22 | Contrato no padrão de mercado: corpo + Anexo I (serviços) + Anexo II (preços) | Produto | 01/12/2026 |
| D23 | Contas a pagar BPO: conta do pagamento escolhida entre as contas do cadastro do cliente | Produto | 02/12/2026 |
| D24 | Remoções de funcionalidades (conciliação bancária, conciliação de caixas antiga, solicitar orçamento) | Produto | 2026 |
| D25 | Sessão expirada: renovar e repetir a requisição, mensagem amigável | UX/infra | 01/12/2026 |
| D26 | Pendências do BPO: estender o módulo existente, com destinatários em `uuid[]` e notificação por trigger | Produto/dados | 02/12/2026 |
| D27 | Boa Vista e-extrato: credenciais só no servidor (função admin), vendas convertidas para o formato dos arquivos | Integração/segurança | 03/12/2026 |
| D28 | Sync Webposto: o dia é a unidade de controle e a fila é do servidor (pg_cron), com no máx. 3 workers | Integração/infra | 09/12/2026 |
| D29 | Painel de cartões: liquidados importados por dia no banco, em aberto ao vivo; taxa ÷ bruto; tipo aplicado na leitura | Produto/dados | 09/12/2026 |
| D43 | Combustível na nota: litros por tanque informados pelo recebedor, com os tanques lidos do ERP; guardados em JSON no item e somados pelo banco | Produto/dados/integração | 28/12/2026 |
| D51 | Fila da CCI: "Minhas redes" fica no navegador e o prazo de manifestação é calculado na tela, sem migration | Produto | 31/12/2026 |
| D50 | Excel com a marca da CCI por um gravador próprio (`utils/planilhaXlsx.js` + `fflate`), sem biblioteca nova pesada | Padrão | 31/12/2026 |
| D49 | Uso da API Quality registrado em contadores por minuto, sem chave nem parâmetros; nas telas em modo direto o IP vem de amostras | Infra/observabilidade | 30/12/2026 |
| D48 | API Quality por repassadores de IP fixo, com o caminho escolhido rede a rede no admin; o automático não volta ao direto | Infra/integração | 30/12/2026 |
| D47 | Asaas só pelo servidor: Edge `asaas-proxy` com rotas em lista fechada; a chave não volta ao navegador | Segurança/integração | 29/12/2026 |
| D44 | Certificados A1 em Cadastros, dentro de cada rede; a rede sai do CNPJ das empresas, sem coluna nova | Produto/segurança | 28/12/2026 |
| D46 | **Revertida no mesmo dia (281).** Nota pendente só aparece na lista com permissão dada pela CCI; sem ela, a leitura da chave do DANFE libera a nota para quem leu | Produto/segurança | 29/12/2026 |
| D45 | Webposto: `compraCodigo` 0 não é compra; a nota só é "lançada pelo ERP" com compra de verdade | Integração/dados | 29/12/2026 |
| D42 | Empresa com certificado A1: o recebedor dá a Ciência e confere item a item: produto do ERP, quantidade e valor unitário pela nota | Produto/integração | 28/12/2026 |
| D41 | Cobrança do BPO: contas bancárias pelo mês civil da competência; o dia de fim do período vale só para notas e títulos | Produto/financeiro | 22/12/2026 |
| D40 | Cobrança do BPO: títulos lançados pela CCI sem nota de entrada, lidos da auditoria do Webposto e escolhidos um a um | Produto/financeiro/dados | 22/12/2026 |
| D39 | Cobrança do BPO só conta nota lançada por usuário da CCI: quem lançou vem do ERP sob demanda; lista de usuários da CCI por rede | Produto/financeiro/dados | 22/12/2026 |
| D38 | Cobrança do BPO: termos e contas por empresa em tabelas próprias; notas pela data de entrada no ERP, com exclusão manual; demonstrativo emitido é fotografia | Produto/financeiro | 22/12/2026 |
| D37 | Prazo de combustível (20/35 dias) reconhecido pelo fornecedor marcado pela CCI por rede, e não pelo NCM | Produto/dados | 21/12/2026 |
| D36 | Alerta do prazo de manifestação: job diário no banco, 90 dias da emissão, aviso 5 dias antes ao cliente e à CCI | Produto/contratual | 21/12/2026 |
| D35 | Registro de uso do certificado A1 em tabela só de inclusão, gravado pelas Edge Functions no momento do uso | Segurança/contratual | 21/12/2026 |
| D34 | NFS-e de serviços pela Distribuição Nacional (ADN) com o A1 da raiz, na aba "Serviços" do Contas a pagar | Integração/produto | 21/12/2026 |
| D33 | Manifestação fase 4: certificado A1 no Vault por raiz de CNPJ, SEFAZ via ponte Node na Vercel, Ciência pela CCI | Integração/segurança | 10/12/2026 |
| D32 | Manifestação fase 3: XML lido no navegador sem DOMParser, vínculos por rede, conferência cega pelo XML como regra | Produto/dados | 10/12/2026 |
| D31 | Manifestação fase 2: fila única de todas as redes, "quem está lançando", regras por rede desligadas de início, câmera com ZXing/WebAssembly | Produto/UX | 10/12/2026 |
| D30 | Manifestação de Notas: trazer o NotaOK por fases, evoluindo `nf_manifestacao*`; status só por RPC; sincronização no servidor; o ERP manda no "lançada" | Produto/dados/segurança | 10/12/2026 |

---

## 2. Decisões

### D51 — Fila da CCI por empresa, com prazo calculado na tela (31/12/2026)
- **Contexto:** o responsável da CCI cuida de empresas de redes diferentes e precisava ver o que falta lançar, onde, e até quando manifestar. A RPC `nf_prazos_manifestacao` (269) só cobre notas com o cliente, não as enviadas.
- **Decisão:** `AdminNfManifestacao.jsx` carrega todas as redes visíveis e filtra na tela; "Minhas redes" é preferência em `localStorage`, por usuário. O prazo sai de `utils/nfFilaCci.js`, com `nf_fornecedor_combustivel` e `clientes.estado`.
- **Motivo:** sem migration, e trocar de rede ou empresa é instantâneo. O acesso continua sendo só da RLS (238).
- **Consequências:** a regra 90/20/35 existe no banco e na tela: mudou uma, mude a outra. "Minhas redes" não acompanha a pessoa em outro computador.

### D50 — Excel com estilo por gravador próprio (31/12/2026)

- **Contexto:** a exportação dos Acessos precisava de Excel com cores, logo, filtro e links. A `xlsx` (SheetJS 0.18) não grava estilo.
- **Decisão:** `utils/planilhaXlsx.js` monta o pacote `.xlsx` direto, compactado com `fflate` (já vinha com o jsPDF; agora declarado no `package.json`).
- **Motivo:** evitar uma biblioteca grande no app (o PWA baixa todos os arquivos JS) para usar uma parte pequena dela.
- **Consequências:** todo texto é gravado como texto, então login com zero à esquerda e senha com "=" saem iguais ao cadastro. O gravador cobre só o que usamos; leitura de planilha e exportações simples seguem na `xlsx`. Ao mudar o gravador, abrir o resultado no Excel (ele é rígido com a ordem dos elementos).

### D49 — Relatório de uso da API Quality (30/12/2026)

- **Contexto:** o David pediu uma página com o uso da API e os IPs utilizados, para investigar o bloqueio da Trivela.
- **Decisão:** cada consulta soma num contador (`quality_uso`, 284) por minuto × rede × origem × caminho × IP, enviado em lote pela RPC `quality_uso_registrar`; relatório em `/admin/uso-quality` (permissão `parametros`). IP conhecido no repassador, medido nas Edge Functions (`/INTEGRACAO/_ip` do repassador) e lido do 403 da Quality. No modo direto das telas, a Vercel não informa o IP: colhem-se amostras pelo mesmo tipo de rewrite. **Medido em 30/12/2026:** 210 sondagens, 73 nós de saída e só **3 IPs**, então nó da Vercel não serve para contar IPs.
- **Consequências:** o número de IPs das telas em modo direto é **estimativa**: a janela conta os IPs que fizeram consulta e completa com amostras até o número de consultas sem IP conhecido (285; antes a amostra contava sempre). Só cobre o Portal CCI; NotaOK e Visor360 não aparecem, embora contem no limite. O detalhe com IP fica 30 dias; o total diário (`quality_uso_dia`, sem IP) fica sem prazo, para os gráficos de semana e mês. O registro é fire-and-forget: falha nele não afeta a consulta, e parte da contagem pode se perder.

### D48 — API Quality por repassadores de IP fixo, com modo por rede (30/12/2026)

- **Contexto:** a Quality informou que a mesma chave só é aceita em até 5 IPs diferentes a cada 5 minutos. O site (Vercel) e as Edge Functions saem por IPs variáveis, e a Rede Trivela ficou com 403 em 30/12/2026 (ligação provável com a regra, não confirmada pela Quality).
- **Decisão:** dois repassadores nginx com IP fixo, em provedores diferentes (`repassador1` na AWS Lightsail, `repassador2` na Hostinger), instalados por `infra/repassador/instalar.sh`. O caminho fica em `chaves_api.modo_quality` (283): `direto` (padrão), `repassador1`, `repassador2` ou `automatico`. A troca é feita em Admin → Configurações → API Quality e testa o repassador antes de salvar; se o teste falhar, só salva com confirmação ("Salvar mesmo assim"), porque a chave pode estar bloqueada pelos IPs variáveis do próprio portal. A regra de escolha é uma só (`_shared/qualityDestinos.js`) para portal e Edge Functions.
- **Alternativas descartadas:** trocar o rewrite de todas as redes de uma vez (sem teste nem volta rápida) e trocar `chaves_api.url_base` (não alcança as telas, que usam o rewrite).
- **Consequências:** o automático vai do 1 para o 2 e **não volta ao direto**, porque os IPs variáveis estourariam o limite; só fica disponível com dois repassadores ativos. O repassador só aceita GET com `x-api-key`, só fala com a Quality e não grava chave, parâmetros nem dados de clientes, mas **não restringe quem chama**: quem tiver uma chave válida consegue usá-lo. Edge nova que consulte a Quality deve usar `fetchQuality` (`_shared/quality.ts`). Outro sistema que use a mesma chave (Visor360) continua contando no limite.

### D47 — Asaas só pelo servidor (29/12/2026)

- **Contexto:** a tela de Notas Fiscais chamava o Asaas do navegador, por um rewrite da Vercel (D16), com a chave lida da configuração. Em 29/12/2026 o Asaas recusou a chave; ao testar uma nova, respondeu que chave usada a partir de navegador é **invalidada**. O cron, que roda no servidor, emitiu 23 notas no mesmo dia sem erro.
- **Decisão:** Edge `asaas-proxy` lê a chave com service_role e repassa só as rotas que a tela usa. A chave também dá acesso ao dinheiro da conta, por isso lista fechada em vez de repasse livre. `api_key` sai do SELECT de `authenticated` (282), no padrão da `configuracoes_ia`.
- **Consequências:** substitui a parte do Asaas na D16. Rota nova do Asaas precisa entrar em `_shared/asaasRotas.js`. Portal aberto em versão anterior mostra erro ao abrir Notas Fiscais até atualizar, o que também evita que ele queime a chave nova.

### D46 — Notas pendentes: ver sem escanear é permissão da CCI (29/12/2026) — REVERTIDA

- **Revertida em 29/12/2026, a pedido do David** (1.75.1, migration 281): todo usuário com `notas_fiscais` volta a ver as pendentes das suas empresas, e a permissão deixou de existir. O texto abaixo fica como histórico.
- **Contexto:** todo usuário do cliente com `notas_fiscais` via a lista completa das notas a manifestar. O David pediu que ver a lista sem escanear a nota fosse uma permissão, desligada por padrão e dada só pela CCI.
- **Decisão:** chave nova `notas_fiscais_ver_pendentes`, concedida por admin N2/N3 (o David confirmou manter o N1 sem gestão de usuários). A regra fica na RLS, e não na tela. Ler a chave do DANFE (RPC `nf_abrir_por_chave`) grava a leitura e libera a nota só para aquele usuário. O gerente do cliente não repassa a permissão, exceção à regra da 234 ("concede o que tem").
- **Consequências:** ao aplicar a migration 280, os usuários atuais (6 ativos em 5 redes em 29/12/2026) deixam de ver as pendentes até a CCI liberar. "Ler nota" passou a aceitar a chave digitada, porque sem câmera não haveria como abrir a nota. Migration e frontend precisam sair juntos.

### D45 — Webposto: compra 0 não é lançamento (29/12/2026)

- **Contexto:** o David perguntou por que notas da Rede Medeiros sem manifestação não estavam em "Para cobrar". A API devolve `compraCodigo = 0` na nota ainda sem compra, e a `nf-manifestacao-sync` tratava qualquer valor não nulo como compra: 1.415 notas chegaram a ser marcadas "lançada pelo ERP" com ref `0`. Em 842 a compra apareceu depois (só a ref ficou velha); **573 não tinham compra** e saíram da cobrança e do alerta de prazo.
- **Decisão:** 0 vira nulo na leitura, e a conferência só aceita `compra_codigo > 0` (além da busca em `COMPRA` pela chave). A migration 279 devolveu ao status anterior as **391 sem manifestação**, com evento `reaberta` do "Sistema" no histórico.
- **Consequências:** as **182 já manifestadas** e sem compra (`compra_codigo = 0`) continuam "lançadas", até a CCI decidir. Conferido depois da correção: a sincronização da Medeiros manteve as 143 pendentes. Continua valendo que **lançada ≠ manifestada**: nota lançada de verdade e sem manifestação só aparece em "Lançadas" com o filtro "0 · Sem manifestação" e não entra no alerta de prazo (aba própria sugerida, ainda não aprovada).

### D44 — Certificados A1 em Cadastros, por rede (28/12/2026)

- **Contexto:** os certificados ficavam numa lista única, num botão da fila de Manifestação. O David pediu para levá-los para Cadastros, organizados em cada rede.
- **Decisão:** aba "Certificados A1" no "Editar rede" (Webposto e Autosystem) e um resumo de todas as redes no topo de Clientes; o botão da fila saiu. O certificado continua **um por raiz de CNPJ e sem coluna de rede**: a rede é deduzida do CNPJ das empresas, então mudar uma empresa de rede não exige mexer no certificado. Sem migration e sem mudança na Edge.
- **Consequências:** a tela passa a exigir a permissão `clientes` (antes, `notas_fiscais`); em 28/12/2026 nenhum admin ativo perdeu acesso. Quem envia (N2/N3) e quem remove (N3) não mudou. O CNPJ do arquivo só é conhecido depois que o servidor o abre: arquivo trocado é guardado para o CNPJ dele e a tela avisa. Raiz com empresas em duas redes aparece nas duas (não havia nenhum caso).

### D43 — Combustível na nota: litros por tanque (28/12/2026)

- **Contexto:** o David pediu que, no combustível, a pessoa selecione o produto, o portal mostre os tanques daquele produto na unidade e ela informe quantos litros entraram em cada um. Até aqui o combustível era conferido como qualquer item (uma quantidade só).
- **Decisão:** os tanques vêm **do ERP, na hora**: Webposto pelo `TANQUE` da Quality (por empresa); Autosystem pelos `deposito` ativos com produto fixo, na Edge `autosystem-tanques`. O portal não mantém cadastro próprio. O item da nota guarda `tanques` em **JSON** com todos os tanques do combustível (litros 0 = não recebeu), porque é uma fotografia da descarga e nada consulta por tanque; assim dá para editar sem voltar ao ERP. A `quantidade` do item é **sempre a soma**, calculada por trigger. Como combustível não tem código de barras, a tela mostra a lista dos combustíveis da unidade no lugar da câmera (reconhecido pelo NCM; sem NCM, pelo nome).
- **Consequências:** diferença para a nota e litros acima da capacidade **avisam, não travam** (a descarga real pode diferir e a capacidade do ERP pode estar desatualizada). Se o ERP não responder ou não tiver tanque cadastrado, a tela avisa e aceita só o total: a nota não fica presa, e a CCI vê o item sem a divisão. GNV fica de fora (m³, por tubulação). No Autosystem a empresa é a do **cadastro** (`clientes.empresa_codigo` = `empresa.grid`), não o `empresa_codigo` da nota (`empresa.codigo`): eram diferentes em 18 das 19 empresas com nota em 28/12/2026. Nota faturada em m³: fator 1.000 no painel do XML.

### D42 — Envio da nota à CCI com certificado A1 (28/12/2026)

- **Contexto:** o David definiu o caminho do recebedor quando a empresa tem certificado: ler a chave, dar a Ciência, receber os itens na ordem da nota, conferir cada um, fotografar a nota e o boleto e enviar. No mesmo dia ajustou o passo dos itens: em vez de só confirmar a quantidade, tocar no item, achar o produto cadastrado pelo código de barras e digitar a quantidade. Até aqui a Ciência era só da CCI (D33) e a lista do XML só aparecia com a regra `conferencia_xml`, sem a quantidade (D32).
- **Decisão:** ter certificado válido liga esse caminho sozinho, sem regra por rede. A **Ciência** passa a ser permitida ao cliente da empresa (`notas_fiscais`) enquanto a nota está com ele; a **Confirmação da Operação** continua só da CCI. O item ligado a um produto fica marcado como **conferido** e pode ser editado (ou o produto trocado) até o envio. A quantidade começa **em branco**; a da nota aparece como referência, menos onde a regra `conferencia_xml` estiver ligada (conferência cega). O **valor unitário** é calculado no banco: valor do item no total da nota (produtos − desconto + frete, seguro, outras, IPI e ST) ÷ unidades recebidas. Com os itens carregados, o banco só aceita o envio com todos conferidos ou "Não veio".
- **Consequências:** se o recebedor contar menos do que veio na nota, o valor unitário sobe (o valor do item é dividido pelo que ele informou) e a CCI vê a falta no painel do XML. Bonificação, produto novo (2 fotos) e uso e consumo seguem as regras de antes. Sem certificado, ou se a SEFAZ não entregar o XML, vale o caminho manual.

### D41 — Cobrança do BPO: contas bancárias pelo mês civil (22/12/2026)

- **Contexto:** em D38 as contas eram proporcionais aos dias do **período de apuração** (ex.: 21 a 20). No teste, o David definiu que o dia de fim do período ("Período termina no dia") não vale para as contas bancárias.
- **Decisão:** a conta é cobrada pelo **mês civil da competência** (dia 1 ao último dia), proporcional aos dias em que esteve ativa no mês e dentro da vigência dos serviços — a mesma base da parcela fixa. O dia de fim continua valendo para notas e títulos. O campo passou a se chamar "Período das notas termina no dia".
- **Consequências:** conta aberta depois do dia de fim entra no mesmo mês; conta encerrada no fim do mês anterior não entra mais. Demonstrativos já emitidos (nenhum até agora) continuam como fotografia; a tela e o PDF leem `dias_mes` ou, nos antigos, `dias_periodo`.

### D40 — Cobrança do BPO: títulos sem nota de entrada (22/12/2026)

- **Contexto:** além das notas de revenda e consumo (cobradas pela nota, D39), a CCI lança no sistema do cliente títulos a pagar sem nota de entrada (energia, água, folha, serviços, impostos) e vai cobrar parte deles, inclusive o pagamento de notas de serviço. O título do Webposto não tem campo de vínculo com nota de serviço (`TITULO_PAGAR` só traz `notaEntradaCodigo`), nem o usuário que o lançou.
- **Decisão:** (1) ler os títulos na **auditoria do Webposto** (inclusão de "Título Pagar"), que traz quem incluiu e todos os dados do título; chave = "Referência" ou, nos títulos criados direto no contas a pagar (que não a trazem no texto), o item da auditoria; título com a linha "Nota de Entrada" fica de fora; exclusão posterior no ERP tira da lista; (2) guardar em `bpo_cobranca_titulo`, gravada só pelo servidor, sob demanda (botão), sem mexer na sincronização; (3) **a CCI escolhe um a um quais cobrar** (padrão: não cobrar), com preço próprio por título nos termos; (4) aparecem **todos** os títulos sem nota do período, de qualquer usuário (decidido no teste: o filtro pela lista de usuários da CCI escondia os títulos; a escolha um a um já resolve) — a tela lê `bpo_cobranca_titulo` direto, e a RPC `bpo_cobranca_titulos` (que filtra por usuário da CCI) ficou sem uso; (5) cada parcela é um título.
- **Motivo:** nem todo título lançado é serviço cobrável, e não há no ERP um dado que diga quais são; a escolha manual, com o título identificado pelo ERP, é o mínimo confiável.
- **Consequências:** só Webposto (Autosystem fica para depois). A leitura é dia a dia (cerca de 2 s por dia); período grande pode precisar de mais de uma chamada (a tela continua sozinha). Título alterado no ERP depois de lido mantém os dados da inclusão. Evidência: `supabase/migrations/275_bpo_cobranca_titulos.sql`, `supabase/functions/bpo-titulos-cci/index.ts`, `titulosDaAuditoria` em `supabase/functions/_shared/auditoriaNotaEntrada.js` (+ teste).

### D39 — Cobrança do BPO: só notas lançadas por usuário da CCI (22/12/2026)

- **Contexto:** no primeiro teste do demonstrativo (D38) todas as notas com entrada no ERP eram cobradas, inclusive as lançadas pela equipe do próprio cliente; a regra de negócio é cobrar só as lançadas pela CCI. O portal não registrava quem lançou: `lancada_erp_usuario` existia desde a 261, mas estava vazio em todas as notas, porque o endpoint `COMPRA` da Quality não informa usuário e a consulta do Autosystem não o buscava. Os nomes de usuário do ERP não coincidem com os usuários do portal (ex.: os que lançaram as notas da empresa testada não existem em `cci_usuarios_sistema`).
- **Decisão:** (1) descobrir quem lançou **no ERP, sob demanda**, numa Edge própria (`nf-usuario-lancamento`), sem mexer na sincronização de hora em hora: Webposto pela auditoria da Quality (`V1/AUDITORIA`, inclusão de "Nota Entrada"), Autosystem pelo usuário do lançamento contábil da nota (`lancto.usuario` — presente em 100% das notas do banco modelo e igual ao usuário do histórico `nota_fiscal_flow` onde este existe); grava pela RPC que já existia (`nf_marcar_erp`), só em notas já lançadas e ainda sem usuário; (2) **lista explícita, por rede**, dos usuários do ERP que são da CCI (`bpo_cobranca_usuario_cci`), em vez de casar nomes com o cadastro do portal; a tela sugere quem já lançou notas da rede; (3) nota marcada à mão no portal por admin da CCI, sem usuário do ERP, conta como da CCI; (4) nota **sem usuário identificado não é cobrada** (fica listada, com aviso) — só se cobra o que está provado; (5) a regra fica no banco (`bpo_cobranca_notas` devolve `lancado_por` e `da_cci`) e a classificação em JS puro testado (`situacaoNota`); (6) o PDF e o CSV passam a mostrar "Lançada por".
- **Motivo:** cobrar só o serviço prestado pela CCI, com prova do ERP em cada nota, sem aumentar o custo nem o risco da sincronização automática (a auditoria é consultada dia a dia e não tem paginação).
- **Consequências:** antes de emitir é preciso clicar em "Identificar quem lançou" e ter marcado os usuários da CCI da rede; sem isso nenhuma nota é cobrada. A auditoria do Webposto exige usuário vinculado à chave da API (sem ele a Quality responde 403 e as notas ficam sem usuário). No Autosystem, a identificação também grava a data de entrada (`lancto.data`), o que tira do período as notas antigas marcadas na carga inicial. Um usuário compartilhado entre CCI e cliente não é distinguível. A lista é por rede: usuário novo da CCI precisa ser marcado em cada rede. Evidência: `supabase/migrations/274_bpo_cobranca_usuario_cci.sql`, `supabase/functions/nf-usuario-lancamento/index.ts`, `supabase/functions/_shared/auditoriaNotaEntrada.js` (+ teste), `src/utils/cobrancaBpo.js` (+ teste), `src/components/cobranca/UsuariosCciRede.jsx`.

### D38 — Demonstrativo de cobrança do BPO (22/12/2026)

- **Contexto:** os contratos de BPO negociados com a Rede Medeiros cobram parcela fixa + conta bancária conciliada + nota lançada, com período de apuração de 21 a 20, aplicação automática a metade do preço e pro rata de contas e da parcela fixa. A CCI se obrigou a enviar todo mês, até o dia 25, o demonstrativo com as contas e a relação das notas. O portal não tinha onde guardar os termos de um contrato ativo (o módulo de Contratos só vai até "enviado") nem um cadastro das contas cobradas.
- **Decisão:** (1) tabelas próprias por empresa para os termos e as contas (`bpo_cobranca_termo`, `bpo_cobranca_conta`), digitadas a partir do contrato assinado — sem acoplar ao motor de contratos; (2) dia de fim do período configurável por empresa (20 nos contratos novos; o modelo padrão usa 25); (3) nota entra pela **data de entrada no ERP** (ou, sem ela, o dia em que o portal viu o lançamento), incluindo as achadas no ERP, porque a CCI lança direto no ERP e o portal não registra quem lançou; a exceção é manual, com motivo (`bpo_cobranca_nota_excluida`); (4) o demonstrativo emitido é uma **fotografia** imutável (corrigir = excluir e emitir de novo), para o PDF enviado não mudar depois; (5) cálculo em JS puro, testado, com o exemplo do Anexo III; (6) acesso só da CCI, pela permissão `contratos` que já existe, no escopo de redes do admin.
- **Motivo:** cumprir a cláusula de cobrança com o que o portal já tem (notas lançadas) e o mínimo de cadastro novo.
- **Consequências:** no Autosystem não há data de entrada no ERP: vale o dia em que a sincronização viu o lançamento (de hora em hora; a carga inicial de 10/12/2026 marcou milhares de notas no mesmo dia — só afeta períodos anteriores ao início dos serviços). Notas lançadas pelo cliente no ERP entram até alguém tirá-las. O envio ao cliente e o boleto continuam fora do portal. Evidência: `supabase/migrations/272_bpo_cobranca.sql`, `src/utils/cobrancaBpo.js` (+ teste), `src/pages/AdminCobrancaBpo.jsx`.

### D37 — Prazo de manifestação das notas de combustível (21/12/2026)

- **Contexto:** o alerta da D36 usava os 90 dias gerais. Para os postos, a NF-e de combustível tem prazo próprio no Anexo II do Ajuste SINIEF 7/2005: Confirmação em 20 dias (operação interna) ou 35 (interestadual). Nem a Quality (`NOTA_MANIFESTACAO`) nem o Autosystem (`nfe_manifestacao`/`nfe_resumo`) mandam os itens da nota, e nenhuma nota tinha XML importado — não há NCM para reconhecer combustível.
- **Decisão:** (1) reconhecer a nota de combustível pelo **fornecedor**: lista por rede de distribuidoras (raiz de CNPJ), marcada pela CCI na fila, com sugestão pelos nomes; (2) interna × interestadual pela UF do emitente (2 primeiros dígitos da chave) contra `clientes.estado`, e UF desconhecida conta como interna (o prazo mais curto, alerta mais cedo); (3) uma só regra de prazo, no banco (`nf_prazo_manifestacao_dias`), usada pelo job e pelo selo (via `nf_prazos_manifestacao`).
- **Motivo:** distribuidoras são poucas por rede e a CCI as conhece; é confiável sem depender do XML.
- **Consequências:** distribuidora não marcada cai nos 90 dias (a lista precisa ser mantida). Um fornecedor marcado que também vende outra coisa (ex.: lubrificante) terá todas as notas no prazo curto — erro para o lado seguro. Área incentivada (70 dias) e Desconhecimento (10/15) não tratados. Evidência: `supabase/migrations/269_nf_prazo_combustivel.sql`, `src/components/nf/ModalFornecedoresCombustivel.jsx`, `src/utils/nfManifestacao.js`.

### D36 — Alerta do prazo de manifestação (21/12/2026)

- **Contexto:** no contrato de BPO (Rede Medeiros), a CCI aceitou alertar o cliente, pelo Portal CCI, sobre as notas pendentes de confirmação 5 dias antes do fim do prazo legal de manifestação. Desde 01/06/2026 o prazo geral é de 90 dias da autorização (Ajuste SINIEF 14/2026), e o silêncio passou a valer como Confirmação da Operação.
- **Decisão:** (1) job diário no banco (pg_cron, 08h10 de Brasília), sem Edge Function — a notificação in-app já vira push pela 219; (2) prazo contado da **data de emissão** (o portal não guarda a data de autorização; costumam coincidir); (3) **uma notificação por empresa** (e uma só para a CCI), não por nota, para não inundar; cada nota avisada uma vez por público (`nf_prazo_alerta`); (4) além do cliente, avisa a **CCI** das notas já enviadas e sem Confirmação — é a obrigação dela no contrato; (5) selo na lista do cliente com o mesmo critério, para o alerta continuar visível depois da notificação.
- **Motivo:** cumprir a cláusula com o que o portal já tem (notificações + push), sem nova integração.
- **Consequências:** os prazos menores do Anexo II (combustível para postos, 20/35 dias) **não** são tratados — para os contratos de posto será preciso identificar essas notas (NCM/CFOP do XML) e usar o prazo próprio. Notas sem `data_emissao` não são avisadas. Evidência: `supabase/migrations/268_nf_alerta_prazo_manifestacao.sql`, `src/utils/nfManifestacao.js`, `src/components/nf/SeloPrazoManifestacao.jsx`.

### D35 — Registro de uso do certificado A1 (21/12/2026)

- **Contexto:** na negociação do contrato de BPO com a Rede Medeiros, a CCI aceitou guardar o certificado A1 do cliente no portal e fornecer, quando pedido, o "registro de uso do certificado, com data, hora, usuário e finalidade". Até aqui o portal só guardava, por nota, a data/protocolo da Ciência e da Confirmação e a última consulta (`nf_sefaz_nota`), sem quem fez nem os usos da NFS-e (D34).
- **Decisão:** (1) tabela própria `nf_certificado_uso` (migration 267), **só de inclusão** — triggers recusam UPDATE/DELETE/TRUNCATE, sem FKs, para valer como prova; (2) o registro é gravado **no servidor, no ponto em que o certificado é usado** (`registrarUsoCertificado` em `_shared/sefaz.ts`), não pelo navegador — cobre manual, automático e cron; (3) só conta como uso o que chega a falar com a SEFAZ/ADN (verificações que barram antes não registram); NFS-e registra uma linha por empresa sincronizada (não por chamada ao ADN), para não inflar o registro com o cron; (4) falha ao gravar não derruba a operação; (5) leitura só admin, com exportação CSV/PDF na tela de certificados.
- **Motivo:** cumprir a cláusula contratual com um registro confiável e completo, sem depender de quem chama lembrar de registrar.
- **Consequências:** toda Edge que usar o certificado no futuro precisa chamar `registrarUsoCertificado` (o padrão fica em `_shared/sefaz.ts`). O registro cresce sem limpeza (não pode apagar) — volume baixo (usos manuais + 1 linha por empresa por sincronização, 3x/dia). Um uso cuja gravação falhar fica só no log da função. Evidência: `supabase/migrations/267_nf_certificado_uso.sql`, `supabase/functions/_shared/sefaz.ts`, `supabase/functions/nf-sefaz`, `supabase/functions/nf-xml`, `supabase/functions/nfse-sync`, `src/components/nf/RegistroUsoCertificado.jsx`.

### D34 — NFS-e de serviços pela Distribuição Nacional (21/12/2026)

- **Contexto:** a CCI queria ver, no Contas a pagar, as notas de serviço que os postos recebem (como no NotaOK). Desde 2026 os municípios têm de aderir ao padrão nacional / compartilhar com o ADN (LC 214/2025), então um só ponto traz as NFS-e de quase todo o país.
- **Decisão:** (1) fonte = **API de Distribuição do ADN para contribuintes** (`GET /contribuintes/DFe/{NSU}?cnpjConsulta=`), sem integração por prefeitura; (2) **mesmo certificado A1 por raiz** da Manifestação (D33), aproveitando a regra da v1.1 do manual (mesma raiz dispensa procuração); (3) **mesma ponte Node na Vercel**, com um modo GET restrito aos hosts do ADN — o ADN pede o certificado no início da conexão e usa Let's Encrypt "Root YR", que a ponte já carrega; (4) sincronização **no servidor por NSU**, por empresa, com trava, 3x/dia pelo pg_cron e botão na tela; (5) guarda o **XML completo no banco** (coluna, RLS por empresa) em vez de Storage — documentos pequenos e lidos um a um; PDF buscado na Receita sob demanda; (6) leitor do XML em JS puro (`_shared/nfseXml.js`) para rodar no Deno e no Vitest; (7) a aba lista só o papel **tomador**; prestador/intermediário ficam guardados para uso futuro.
- **Motivo:** cobertura nacional com uma integração, sem segredo novo; reaproveita o que a Manifestação já validou em produção.
- **Consequências:** empresa sem certificado A1 da raiz não sincroniza (aviso na tela); municípios fora do ADN ficam de fora; o .pfx trafega para a Vercel a cada chamada (ponto herdado de D33). O formato da resposta foi conferido no Swagger e numa consulta real em 21/12/2026 (ação `diagnostico`): `LoteDFe[{NSU, ChaveAcesso, TipoDocumento, ArquivoXml gzip+base64}]`, NSU exclusive, `cnpjConsulta` obrigatório na prática. A rota do DANFSe existe mas estava fora do ar (503). Evidência: `supabase/migrations/266_nfse_servicos.sql`, `supabase/functions/nfse-sync`, `supabase/functions/_shared/nfse.ts`, `supabase/functions/_shared/nfseXml.js`, `api/sefaz.js`, `src/components/bpo/AbaServicosBpo.jsx`.

### D33 — Manifestação de Notas: fase 4, SEFAZ com certificado A1 (10/12/2026)

- **Contexto:** a CCI terá o certificado A1 dos clientes (decisão do usuário). Sem ele, o XML do Webposto dependia do anexo do cliente e a manifestação na SEFAZ ficava fora do portal.
- **Decisão:** (1) certificado por **raiz de CNPJ**, arquivo e senha no **Vault** (padrão do Banco Inter, D27/186), não na tabela cifrada com chave própria do NotaOK — sem segredo novo de cifra; (2) envio/remoção só **admin N3**; (3) mesma **ponte Node na Vercel** do NotaOK (`api/sefaz.js`), porque a SEFAZ exige renegociação TLS e cifras CBC que o Deno não faz; (4) **Ciência/Confirmação só pela CCI** (o cliente pode buscar o XML, não manifestar) e Ciência automática como regra da rede desligada; (5) o que o portal faz na SEFAZ fica em `nf_sefaz_nota`, sem mexer em `situacao_manifestacao` (do ERP).
- **Motivo:** quem manifesta é o escritório; o segredo mais sensível do projeto fica no cofre que já existe.
- **Consequências:** o .pfx e a senha trafegam (HTTPS) do Supabase para a Vercel a cada chamada — ponto de atenção herdado do NotaOK. Depende de duas configurações manuais: `SEFAZ_PONTE_SEGREDO` na Vercel e `SEFAZ_PONTE_URL`/`SEFAZ_PONTE_SEGREDO` no Supabase. Só produção (sem homologação). Evidência: `supabase/migrations/264_nf_manifestacao_fase4_sefaz.sql`, `supabase/functions/_shared/sefaz.ts`, `supabase/functions/nf-sefaz`, `api/sefaz.js`.

### D32 — Manifestação de Notas: fase 3, XML da nota (10/12/2026)

- **Contexto:** a CCI conferia o lançamento só pelo que o cliente digitou; o XML anexado não era lido. O NotaOK já liga itens do XML aos conferidos, guarda o de-para fornecedor → ERP e compara preço com a última compra.
- **Decisão:** (1) XML lido **no navegador** por expressão regular (`utils/nfeXml.js`), não por DOMParser como no NotaOK — roda nos testes (node) e serviria no Deno; o XML não é guardado, só os itens (`nf_manifestacao_xml_item`); (2) vínculo fornecedor → ERP **por rede** (`nf_produto_vinculo`), gravado só quando a CCI liga à mão; (3) sugestões do Autosystem lidas de `produto_fornec` (só SELECT; o "Preparar no Autosystem" do NotaOK, que grava no ERP, segue fora); (4) conferência cega pelo XML como **regra da rede desligada**; (5) comparação de preço só Webposto e só CCI, cruzando a "Ref." (`codigo_interno`) com o código da API pelo cadastro `PRODUTO`.
- **Motivo:** dar à CCI a conferência item a item e aprender o de-para sem mexer no ERP do cliente.
- **Consequências:** no Webposto o XML depende do anexo do cliente até a fase 4 (SEFAZ). Reimportar o XML apaga as ligações e os "não veio" da nota (são refeitos pela ligação automática). "Comparar preços" baixa o cadastro de produtos e 180 dias de itens de compra da empresa a cada clique. Evidência: `supabase/migrations/263_nf_manifestacao_fase3_xml.sql`, `supabase/functions/nf-xml`, `src/components/nf/PainelXmlNota.jsx`.

### D31 — Manifestação de Notas: fase 2 do porte do NotaOK (10/12/2026)

- **Contexto:** a CCI tinha de escolher uma rede por vez na fila e não sabia quem já estava lançando cada nota; a câmera não lia no iPhone (`BarcodeDetector` nativo); o cliente redigitava a embalagem a cada nota; não havia como exigir conferência completa.
- **Decisão:** (1) fila única de todas as redes (a rede vira filtro), notas em aberto de qualquer data, leitura paginada, exportação CSV/PDF; (2) "Começar/Assumir lançamento" gravado na nota (some quando ela sai de "aguardando"), e o lançamento pelo ERP vai em nome de quem começou; (3) regras por rede (`travar_itens_incompletos`, `exigir_produto_erp`) **começando desligadas** — no NotaOK `exigir_produto_erp` vem ligada, aqui não, para não mudar o fluxo dos clientes sem a CCI decidir —, com auditoria; (4) embalagem lembrada por **rede** (código de barras), não por empresa; (5) leitor de câmera do NotaOK (nativo ou ZXing em WebAssembly, `.wasm` servido pelo app, carregado só quando precisa). Não trazido: o campo `referencia` do NotaOK — aqui `codigo_interno` já guarda a "Ref." do Webposto.
- **Motivo:** a CCI é um escritório só; a fila tem de mostrar todo o trabalho dela de uma vez e evitar duas pessoas lançando a mesma nota.
- **Consequências:** +~950 kB (`zxing_reader.wasm`, fora do precache do PWA) baixados só por quem abre a câmera sem leitor nativo. Evidência: `supabase/migrations/262_nf_manifestacao_fase2.sql`, `src/pages/AdminNfManifestacao.jsx`, `src/components/nf/LeitorCamera.jsx`.

### D30 — Manifestação de Notas: porte do NotaOK, fase 1 (10/12/2026)

- **Contexto:** o NotaOK (projeto separado, multitenant, mesma equipe) evoluiu o mesmo fluxo da Manifestação (ERP → cliente confere → CCI lança) com sincronização no servidor, histórico, lançamento detectado no ERP, conferência pelo XML e SEFAZ com certificado A1. Aqui não é multitenant: a CCI é o único escritório e os clientes são as redes. No módulo atual o cliente podia mudar o status pela API (S9), o Webposto só sincronizava quando o cliente clicava, o Autosystem sincronizava no navegador ao abrir a fila, notas existentes nunca eram atualizadas e as notas sem empresa sumiam sem aviso.
- **Decisão:** trazer o NotaOK em 4 fases, **evoluindo as tabelas `nf_manifestacao*`** (não recriar; preservar as notas). Fase 1 (migration 261 + Edge `nf-manifestacao-sync`): (1) transições só por RPC `SECURITY DEFINER` + trigger de guarda (exceção: `pendente → em_preenchimento`); (2) histórico `nf_manifestacao_evento`; (3) sincronização da rede inteira no servidor, pg_cron de hora em hora só nas redes com "automática" ligada (ligada de início nas que já tinham nota); (4) **o ERP manda no "lançada"**: nota com entrada no ERP é lançada sozinha (`lancada_origem = erp`, sem aviso ao cliente), "Reabrir" volta ao status anterior e a sincronização não relança; (5) notas sem empresa ficam listadas. Fora do porte: organizações/landing/demo, Central CCI, metas/cobranças, setor loja×combustível, Visor360 (decisão do usuário) e "Preparar no Autosystem" (grava no ERP). Fases seguintes: 2 fila consolidada e controle de quem lança; 3 XML; 4 SEFAZ com A1 (decidido que entra).
- **Motivo:** fechar a falha de status pela API, não depender de alguém clicar para as notas chegarem e tirar da fila "Para cobrar" o que já foi lançado no ERP.
- **Consequências:** na 1ª sincronização de cada rede, notas antigas que já têm entrada no ERP viram "lançada pelo ERP" (sem notificação). No Autosystem a Confirmação da Operação conta como entrada (critério do NotaOK). Bundles antigos do PWA que ainda sincronizam pelo navegador ou mudam status por UPDATE passam a receber erro até atualizar. A Edge `autosystem-nfe-manifestacao` ficou sem uso. Evidência: `supabase/migrations/261_nf_manifestacao_fase1.sql`, `supabase/functions/nf-manifestacao-sync`.

### D29 — Painel de cartões: liquidados no banco, em aberto ao vivo (09/12/2026)

- **Contexto:** o painel (modelo do BI do cliente) precisa da taxa média de 12 meses, dos liquidados por mês e do em aberto, para Webposto e Autosystem. Buscar 12 meses de remessas na Quality ou de baixas no banco do cliente a cada abertura seria lento e pesaria no ERP (no Autosystem só fazemos SELECT).
- **Decisão:** (1) liquidados **resumidos por dia × cartão** em `cci_cartao_liquidado_dia`, importados sob demanda (o que falta dos 12 meses, na 1ª abertura) e reimportados à noite (45 dias, pega baixas/ajustes retroativos); (2) **em aberto ao vivo** (muda o dia todo; cópia mostraria atraso já pago), somado no servidor no Autosystem; (3) **taxa efetiva = taxa ÷ bruto** no painel; (4) o **tipo** (crédito/débito/PIX…) não é gravado — vem da modalidade cadastrada (ou do nome) na leitura.
- **Motivo:** painel abre na hora sem tocar o ERP para o histórico; reclassificar um cartão corrige o painel sem reimportar.
- **Consequências:** ajuste com data retroativa de mais de 45 dias só entra com "Reimportar mês"; "Em atraso" cobre os vencidos dos últimos 90 dias; a taxa do painel difere da aba Margem (taxa ÷ (taxa + líquido)) quando há ajuste. Evidência: migration 259, `supabase/functions/cartoes-sync-liquidados`, `utils/cartoesPainel.js`.

### D28 — Sync Webposto: dia como unidade e fila no servidor (09/12/2026)

- **Contexto:** o worker baixava 7 dias de VENDA + VENDA_ITEM (com o `raw` jsonb) de uma vez; nas empresas grandes (~7 mil vendas/semana) a Edge Function era derrubada por limite de recurso (546), sem passar pelo catch. Os 13 workers disparavam juntos à 01:00. Consequências medidas: ~9 de 13 empresas falhando por noite, 203 jobs presos em `rodando` e vendas no cache **sem itens** (a venda era gravada antes dos itens), com relatórios abaixo do real em dias que a janela de 7 dias não refaz mais.
- **Decisão:** (1) o worker processa **um dia por vez** e só marca o dia como `ok` em `cci_webposto_sync_dia` depois de gravar vendas e itens; (2) o job guarda `cursor_data` e volta para a fila após 90s ou erro (até 3 tentativas); (3) a fila é despachada pelo **tick do pg_cron** (máx. 3 simultâneos), que também devolve os órfãos; (4) uma verificação (90 dias) acha dias incompletos e cria jobs `reparo`. Não foi feita transação única por dia (lotes grandes já estouraram o statement timeout): a garantia vem do marcador de dia.
- **Motivo:** cortar o pico de memória por execução (~7×), nunca deixar falha silenciosa e corrigir sozinho os buracos, sem depender de alguém abrir a tela.
- **Consequências:** a rodada noturna leva ~5–10 min (antes ~1 min quando dava certo); disparo pela tela começa em até 1 min (ou na hora via `acordarFila`); a verificação varre vendas × itens e roda só no pg_cron (sem o timeout de 8s do PostgREST). O `raw` (≈22 GB nas duas tabelas) foi mantido — reduzir é decisão separada. Evidência: migration 258, `supabase/functions/webposto-sync-vendas`.

### D27 — Boa Vista e-extrato: credenciais só no servidor, conversão no navegador (03/12/2026)
- **Contexto:** o Diagnóstico de cartões dependia de planilhas da Equals/adquirentes anexadas à mão. A Boa Vista (e-extrato) expõe as vendas de todas as operadoras por Web Service (manual v9.3.2, POST XML com headers `chaveAcesso`/`chaveSecreta`).
- **Decisão:** nova fonte "API Boa Vista" dentro do Diagnosticar, entregando as vendas no **mesmo formato** dos arquivos (o motor de conciliação não muda). Credenciais por rede em `boavista_eextrato_config`, sem SELECT nas colunas secretas e sem escrita pelo navegador; a Edge Function `boavista-eextrato` (só admin) grava, testa e consulta (paginação até 300 páginas, Accept JSON). URL base presa ao domínio `eextrato.com.br` para não virar SSRF. A tradução dos códigos (Tabela I operadoras / II bandeiras) fica no front (`utils/boaVistaEextrato.js`), testada.
- **Pendente:** validar com credenciais reais (nomes de operadora/bandeira precisam casar com a parametrização das contas de cartão).

### D26 — Pendências do BPO: estender o módulo existente (02/12/2026)
- **Contexto:** pedido do responsável — na conciliação bancária aparecem lançamentos que a CCI não identifica; precisa perguntar a uma pessoa específica do cliente (em geral o proprietário), que deve ser notificada, ver um aviso ao abrir o app e responder. Já existia o módulo Pendências (082/083) com escopo rede/empresa, conversa e modal de login, mas sem escolher pessoa, sem notificação, sem responder no modal e sem rede Autosystem.
- **Decisão:** não criar um segundo módulo; estender `cci_pendencias` (migration 246) e mover o item do menu admin de "Comunicações" para **BPO**.
  - **Destinatários em coluna `uuid[]`** (`destinatarios`; `NULL` = todos do escopo), e não em tabela filha: a pendência nasce numa única linha, então o trigger de notificação já conhece os destinatários no `INSERT` e a policy de leitura não precisa consultar outra tabela. Custo: sem FK — a integridade é do trigger `cci_pendencias_carimbo` (usuário cliente da mesma rede); usuário excluído vira "usuário excluído" na tela.
  - **Notificações por trigger no banco** (padrão da 219/221): pendência nova → cliente; resposta do cliente → admin que criou; resposta da CCI → cliente. O front não chama nada.
  - **Autoria da resposta carimbada pelo JWT** e `update/delete` de respostas só para admin (a conversa é o registro do que o cliente informou).
  - **`ultima_resposta_tipo` na pendência** (mantido por trigger) define "aguardando cliente" × "cliente respondeu": o aviso do cliente só insiste enquanto a bola está com ele; pendências com recorrência continuam seguindo a recorrência.
  - Destinatário **não precisa da permissão `pendencias`**: a rota do cliente ficou sem guarda e quem não tem a permissão vê só as destinadas a ele.
  - **Revisão no mesmo dia (1.33.1):** a 1.33.0 mostrava a pendência e deixava responder no próprio aviso; o responsável pediu "apenas um modal dizendo que a pessoa possui pendências que merecem atenção; ao clicar, ir para a página". O aviso virou um chamado único e a resposta ficou só na página.
- **Alternativa descartada:** módulo novo "pendências do BPO" separado — duplicaria tabela, tela e modal para o mesmo conceito.
- **Evidência:** `supabase/migrations/246_pendencias_destinatarios.sql`, `src/services/pendenciasService.js`, `src/pages/AdminPendencias.jsx`, `src/components/layout/cliente/ModalPendenciasLogin.jsx`.
- **Consequências:** `AdminPendencias.jsx` deixou de chamar `supabase` direto (D17); escopo "rede inteira" passa a existir para Autosystem (`as_rede_id`).

### D25 — Sessão expirada: renovar e repetir (01/12/2026)
- **Contexto:** usuários viam "JWT expired" cru na tela.
- **Decisão:** wrapper `fetchComSessao` no cliente Supabase: em 401 de JWT expirado/inválido chama `renovarTokenAtivo()` e repete **uma vez**; se falhar, devolve a mensagem "Sua sessão expirou. Saia e entre novamente para continuar."
- **Evidência:** `src/lib/supabase.js`, `src/lib/authToken.js`, commit `587f62f` (1.30.1).
- **Consequências:** erros de sessão nunca chegam crus à UI; toda requisição PostgREST passa pelo wrapper.

### D24 — Remoções de funcionalidades
- **Conciliação bancária (OFX/extratos)** removida do BPO — commit `f4d4c23`. Motivo **não documentado** no commit. Serviços e tabelas (`extratos_bancarios`, `ofx_correlacao*`) continuam no repositório/banco.
- **Conciliação de caixas** (tabela `bpo_conciliacoes_caixas`) substituída pelo **Relatório geral** de caixas — versão 1.27.0, migration 240.
- **Análise de quedas** removida na 1.28.0 (`915b802`). Motivo não documentado.
- **Solicitar orçamento** desativado, código mantido — ver [solicitar-orcamento-inativo.md](solicitar-orcamento-inativo.md).
- **Suporte/mensagens/melhorias** (tabelas e buckets) removidos na migration 229.
- **Consequência:** há código e tabelas órfãos (ver [DEVELOPMENT_STATUS.md §2.4](DEVELOPMENT_STATUS.md#24-dívida-técnica)).

### D23 — Conta bancária do pagamento vem do cadastro do cliente (02/12/2026)
- **Contexto:** o mesmo dia de pagamento pode ter boletos pagos por contas bancárias diferentes; o proprietário precisa saber de qual conta sai cada pagamento.
- **Decisão:** coluna texto `conta_pagamento` em `bpo_contas_pagar_status` e `bpo_contas_pagar_avulsos`, escolhida num seletor alimentado pelas contas já cadastradas (`cliente_contas_bancarias` para Webposto, `as_rede_conta_caixa_banco` para Autosystem). Pedido explícito do responsável: "já tem conta bancária cadastrada no cadastro do cliente, quero usar elas".
- **Por que texto e não FK:** as duas origens de conta são tabelas diferentes por ERP; o texto guarda o rótulo exibido (🔎 inferido da implementação). Valores antigos fora do cadastro aparecem como "(fora do cadastro)".
- **Consequências:** só a CCI altera (trigger trava para não-admin); relatório do dia agrupa por conta. Junto veio a tabela de "contas fora do sistema" (`bpo_contas_pagar_avulsos`: DDA que não será pago, com motivo obrigatório; pagamento agendado pelo próprio proprietário).
- **Evidência:** migrations 244–245, commit `598f41c`.

### D22 — Contrato no padrão de mercado (01/12/2026)
- **Contexto:** o responsável avaliou que o contrato "parecia uma mistura de contrato com proposta" (descrição de cada serviço no corpo).
- **Decisão:** corpo com cláusulas gerais (objeto, execução e prazos, obrigações, preço, reajuste, vigência, suspensão, rescisão, responsabilidade, LGPD, não aliciamento, foro…), **Anexo I** com as condições de cada serviço contratado e **Anexo II** com o quadro de preços; testemunhas. Cláusulas de serviço vão para o anexo (`clausulaDeAnexo`).
- **Evidência:** `src/lib/contratos/motor.js`, `src/data/clausulasSeed.js`, migration 243, commit `fefcb8b`.
- **Consequências:** o catálogo `cci_clausulas` é espelhado do seed por migration; a categoria do serviço (BPO × consultoria) decide cláusulas como DRE/Fluxo — classificar errado o serviço gera cláusula indevida.

### D21 — Tracking só nas landings
- **Decisão:** Google Tag e Meta Pixel são carregados sob demanda apenas em `/bpo-postos` e `/bpo-financeiro`, fora do `index.html`.
- **Motivo (documentado em comentário):** não rodar scripts de terceiros onde há token e dados de clientes. `src/lib/googleTag.js`, `src/lib/metaPixel.js`.

### D20 — PWA com aviso de nova versão e release notes versionadas
- **Decisão:** `registerType: 'prompt'` — o service worker novo espera; o usuário vê um toast e decide recarregar. `public/novidades.json` é a fonte única das notas e da versão do app; fica fora do precache (`globPatterns` sem `.json`) para o bundle antigo buscar as notas da versão nova.
- **Motivo:** commit de 09/07/2026 "toast de nova versão **sem logout**" (a atualização anterior derrubava a sessão — 🔎 inferido do título). Notas: regra de manutenção em `CLAUDE.md`.
- **Consequências:** toda entrega visível precisa de entrada no `novidades.json`; `package.json` fica com `0.0.0`.

### D19 — Travas e carimbos no servidor
- **Decisão:** triggers definem autoria/datas a partir do JWT e impedem alterações indevidas mesmo que o front envie: `bpo_contas_pagar_status_carimbo` (cliente só muda o status), `lmc_real_trava` (dia fechado), `cci_tarefa_regras` (status só avança), bloqueio de exclusão de proposta aceita.
- **Motivo:** "servidor não confia no front" (comentários das migrations 192, 212, 215, 239).

### D18 — Motores de cálculo puros e testados
- **Decisão:** cálculo de DRE (`utils/dre/motorDre.js`), Fluxo (`utils/fluxoCaixa/motor.js`, `intercompany.js`), relatório geral de caixas, análise de cartões e contratos (`lib/contratos/motor.js`) ficam em funções puras, usadas pela tela **e** pelos prompts de IA, cobertas por Vitest.
- **Motivo:** não documentado explicitamente; os testes surgem junto com as features de IA e de caixas (🔎).
- **Consequência:** `CLAUDE.md` ficou desatualizado ao dizer que não há testes.

### D17 — Service layer
- **Decisão:** `src/services/*Service.js` concentra o acesso a dados; páginas não chamam `supabase` direto. Regra registrada em `CLAUDE.md`.
- **Consequência:** há 6 exceções hoje (ver status).

### D16 — Proxies para APIs externas
- **Decisão:** `/api/quality`, `/api/asaas`, `/api/asaas-sandbox` passam por proxy (Vite em dev, `rewrites` do `vercel.json` em produção) em vez de chamar o domínio do fornecedor no navegador.
- **Motivo:** não documentado (🔎 provavelmente CORS dos fornecedores).
- **Consequência:** a chave ainda trafega do navegador (header), só o domínio é mascarado.

### D15 — IA via `ia-proxy` com streaming (04/07/2026)
- **Contexto:** a chave Anthropic era lida pelo navegador (`anthropic-dangerous-direct-browser-access`).
- **Decisão:** Edge Function `ia-proxy` injeta a chave (tabela `configuracoes_ia`, só service_role) e repassa a resposta em **SSE**.
- **Motivo (documentado):** tirar o segredo do navegador (Fase 4a do plano de segurança); streaming para evitar o timeout de inatividade de 150 s das Edge Functions (`CLAUDE.md`).
- **Consequências:** resíduos — `insightsService.gerarInsightsIA` ainda chama direto e `carregarConfiguracaoIa()` ainda copia a chave para `localStorage` de admins.

### D14 — Credenciais do Autosystem cifradas
- **Decisão:** colunas `*_enc` em `as_rede` cifradas com `pgp_sym_encrypt` e chave `as_rede_encryption_key` no Vault; leitura só por RPC (`as_rede_get_credenciais`), senha/token só para service_role.
- **Evidência:** migrations 030, 031, 096, 098, 107.
- **Consequência:** as funções de cripto e as RPCs de credencial precisam de grants muito restritos — hoje há pendências (ver status §5).

### D13 — Autosystem ao vivo, TCP ou HTTPS via Cloudflare Tunnel
- **Decisão:** cada rede Autosystem é consultada em tempo real no Postgres do cliente pelas Edge Functions `autosystem-*`. Dois transportes: TCP direto (IP/DDNS) ou HTTPS `POST /query` num proxy Node do cliente publicado por Cloudflare Tunnel.
- **Motivo:** documentado em [cloudflare-tunnel-autosystem.md](cloudflare-tunnel-autosystem.md) (evitar abrir a porta do Postgres na internet). O motivo de não sincronizar o Autosystem para o Supabase (como no Webposto) **não está documentado**.
- **Consequências:** latência depende do servidor do cliente; TLS do modo TCP ainda desligado; encoding LATIN1 tratado por `decodeBytea`.

### D12 — Cache Webposto v3 (RAM + IndexedDB) (08/06/2026)
- **Decisão:** `webpostoCacheV3.js` com `Map` em RAM para leitura síncrona e IndexedDB para persistência (TTL 24h); `main.jsx` hidrata antes de renderizar (até 500 ms).
- **Motivo (documentado):** a v2 em `localStorage` estourava a cota com os volumes da Webposto.
- **Consequência:** caches limpos no logout para não vazar dados entre sessões.

### D11 — Cache de vendas Webposto no Postgres
- **Decisão:** workers (`webposto-sync-vendas`, `-batch`) copiam vendas da Quality para `cci_webposto_venda`/`_item` com UPSERT idempotente; cron diário dos últimos 7 dias; backfill manual em `/admin/webposto-sync`; dashboards leem agregados por RPC.
- **Motivo:** não documentado explicitamente (🔎 desempenho: agregar meses de vendas pela API seria lento).
- **Consequências:** dados com até 1 dia de atraso; as funções de sync hoje não autorizam o chamador.

### D10 — "Opção A" para a chave da Quality (04/07/2026)
- **Decisão:** em vez de esconder a chave atrás de um proxy, `chaves_api` ganhou RLS por tenant; o navegador do cliente lê a chave **da própria rede** e chama a Quality.
- **Evidência:** `docs/seguranca/PLANO_OPCAO2.md` (Fase 4c), migration 126, `src/hooks/useChaveApi.js`.
- **Motivo:** o plano registra a opção, mas **não detalha por que** não foi feito proxy (🔎 volume de chamadas e cache no cliente).
- **Consequência:** contradiz a regra 3 do `CLAUDE.md` ("segredos nunca chegam ao navegador") — um usuário cliente consegue ver a chave da sua rede.

### D09 — Um ERP por cliente; páginas duplicadas
- **Decisão:** `clientes` e usuários pertencem a Webposto **ou** Autosystem (constraint XOR); `tipoCliente` na sessão define o prefixo de rota e qual implementação renderiza.
- **Motivo:** não documentado (🔎 os ERPs têm modelos de dados muito diferentes).
- **Consequência:** toda tela do cliente existe em dois arquivos; mudanças precisam ser replicadas no par; algumas features existem só de um lado (LMC, Outras contas só Webposto; Exportação contábil, Compras só Autosystem).

### D08 — Níveis de admin N1/N2/N3
- **Decisão:** `nivel_admin` (N3 = acesso total; N2 gere N1; N1 com escopo `acesso_redes`), perfis de permissão reutilizáveis.
- **Evidência:** migrations 149, 234, 235, 238; `docs/seguranca/AUDITORIA_PERMISSOES.md`.
- **Consequência:** o escopo de N1 só é aplicado em 4 tabelas de catálogo e não nas Edge Functions (pendência registrada).

### D07 — Usuários e senhas só no servidor
- **Decisão:** senhas bcrypt verificadas/gravadas por RPCs `SECURITY DEFINER` chamadas por Edge Functions; escrita em `cci_usuarios_sistema` só via `cci_gerir_*`; coluna em texto puro removida (migration 131).
- **Motivo (documentado):** plano de segurança, Fases 2 e 7.

### D06 — RLS por tenant via claims
- **Decisão:** todas as tabelas com RLS; policies usam `cci_is_admin()`, `cci_rede_bate()`, `cci_pode_ver_cliente()`, `cci_tem_permissao()` (migration 111+). Guardas de rota são só UI.
- **Contexto (documentado):** antes, quase toda tabela tinha `"Allow all" using(true)` e a anon key era "um superusuário" (`PLANO_OPCAO2.md`).
- **Alternativa descartada:** nenhuma registrada além da escolha D05.

### D05 — JWT próprio em vez de Supabase Auth (04/07/2026)
- **Decisão:** Edge Function `auth-login` emite JWT HS256 assinado com o segredo do projeto, com claims de tenant/permissões; refresh token rotativo de 30 dias.
- **Motivo (documentado em `PLANO_OPCAO2.md`):** o app tem **duas sessões simultâneas** (admin + cliente) e **modo demo/impersonation**; o Supabase Auth assume uma sessão por cliente e "brigaria com esse design". Mantém `cci_usuarios_sistema` como fonte de verdade.
- **Alternativa descartada (documentada):** Supabase Auth nativo — "mais robusto em reset/refresh/MFA, refatoração bem maior" (Plano B).

### D04 — Dois portais com sessões independentes
- **Decisão:** `cci_session_admin` e `cci_session_cliente` no `localStorage`; o token usado em cada requisição é escolhido pela rota.
- **Motivo:** não documentado (🔎 permitir que a equipe CCI use os dois portais ao mesmo tempo e o modo demo).

### D03 — Português em todo o código
- Identificadores, tabelas, colunas, rotas e comentários em português brasileiro. Regra em `CLAUDE.md`. Motivo não documentado.

### D02 — React + Vite em JavaScript, Vercel
- Sem TypeScript no frontend (só as Edge Functions em TS). Bundle único sem code-splitting (Workbox com limite de 6 MiB por isso). Motivos não documentados.

### D01 — Supabase como backend único
- Sem servidor próprio; lógica sensível em Edge Functions, RPCs e triggers. Motivo não documentado.
