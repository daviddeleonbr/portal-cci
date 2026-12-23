# CLAUDE.md

Este arquivo orienta o Claude Code (claude.ai/code) ao trabalhar com o código deste repositório.

## Sincronize com o GitHub PRIMEIRO — antes de qualquer coisa

Mais de uma pessoa/máquina faz push para o `origin` (`github.com/daviddeleonbr/portal-cci`), direto na `main`. **No início de toda sessão e antes de qualquer tarefa** (ler código para uma análise, editar, fazer commit), sincronize:

```bash
git fetch --all --prune
git status -sb                # atrás do remoto? alterações locais?
git pull --ff-only            # traz a origin/main
```

- Se o pull não for fast-forward (commits locais ou alterações não commitadas em conflito), **pare e avise o usuário** — nunca faça `reset --hard`, `stash` ou force-push por conta própria.
- Faça `git pull --ff-only` de novo logo **antes de todo commit/push**, para nunca fazer push em cima de uma `main` desatualizada.
- Depois de sincronizar, conte brevemente ao usuário o que chegou (commits e qualquer migration nova em `supabase/migrations/` que talvez ainda precise de `db push`).

## Pedidos de outro projeto — avise e NÃO altere

O escopo desta sessão é **só** este repositório (`c:\Projetos\cci\cci_web`). Se o pedido for sobre uma tela, recurso ou código de **outro projeto** (ex.: Visor360 em `c:\Projetos\cci\cci_v360_as`, ou qualquer outra pasta fora deste repositório):

- **Avise o usuário** que o pedido é de outro projeto (diga qual e onde está) e **pare**.
- **Não crie, edite, apague nem rode comandos que alterem arquivos** em pastas de outros projetos — nem "só um ajuste", nem para testar. Outras pessoas ou outras sessões do Claude podem estar trabalhando nelas ao mesmo tempo.
- Ler para identificar onde fica o pedido é permitido; qualquer mudança só se o usuário pedir explicitamente para trabalhar naquele projeto nesta sessão.

## Documentação do projeto — leia no início de toda sessão

Antes de qualquer desenvolvimento, leia nesta ordem: [docs/README.md](docs/README.md), [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md), [docs/DATABASE.md](docs/DATABASE.md) (Parte A; Partes B/C só para as tabelas envolvidas), [docs/BUSINESS_RULES.md](docs/BUSINESS_RULES.md) (a seção do módulo), [docs/DEVELOPMENT_STATUS.md](docs/DEVELOPMENT_STATUS.md), [docs/DECISIONS.md](docs/DECISIONS.md). Se docs e código divergirem, o **código é a referência** — sinalize a divergência e corrija o doc.

Mantenha-os atualizados sem que peçam: DEVELOPMENT_STATUS ao iniciar/concluir features ou encontrar bugs; DATABASE a cada migration; BUSINESS_RULES em mudanças de regra/cálculo/permissão; ARCHITECTURE em mudanças arquiteturais; DECISIONS (entrada nova no topo, nunca apague as antigas) em decisões técnicas relevantes. Não mexa nos docs sem necessidade; nunca escreva valores de segredos neles. Algumas afirmações mais abaixo neste arquivo estão desatualizadas (existem testes — `npm test`; a IA passa pelo `ia-proxy`; a coluna `senha` em texto puro foi removida na migration 131) — veja DEVELOPMENT_STATUS §2.5.

## Idioma e convenções

Todo o código está em **português do Brasil** — identificadores, comentários, textos da UI, nomes de tabelas/colunas e segmentos de rota. Siga isso ao escrever código novo (ex.: `listarClientes`, `salvarMapeamento`, `chaveApiId`). Os comentários são escritos de forma informal e densa; siga o estilo ao redor. É `.jsx`/JavaScript com ESM (`"type": "module"`) — **não há TypeScript** no frontend (só as Edge Functions em Deno são `.ts`), e **não há testes**.

## Comandos

```bash
npm run dev        # Servidor de dev do Vite (HMR). Faz proxy de /api/quality, /api/asaas[-sandbox] — veja vite.config.js
npm run build      # Build de produção (vite build)
npm run preview    # Serve o build de produção localmente
npm run lint       # ESLint no repositório inteiro (eslint.config.js, flat config)
```

Não há test runner. A verificação é manual via `npm run dev`.

A Supabase CLI (`supabase` é dependência de dev) gerencia o backend:
```bash
npx supabase db push                       # aplica as migrations em supabase/migrations/ (numeradas NNN_*.sql)
npx supabase functions deploy <name>       # faz deploy de uma Edge Function de supabase/functions/<name>
```

### Ambiente

O frontend precisa de um `.env` com `VITE_SUPABASE_URL` e `VITE_SUPABASE_ANON_KEY` (veja `.env.example`). As Edge Functions leem `SUPABASE_URL` e `SUPABASE_SERVICE_ROLE_KEY` do env do Deno. A chave da API da Anthropic para os recursos de IA **não** é variável de ambiente — ela fica armazenada do lado admin na tabela `configuracoes_ia` (veja a seção de IA).

## Arquitetura

Uma SPA React (React 19, React Router 7, Tailwind 4, Vite 8, PWA via `vite-plugin-pwa`) com backend inteiramente no **Supabase** (Postgres + Edge Functions). Não há servidor de backend próprio — o navegador fala direto com o Supabase, além de algumas APIs externas via o proxy de dev do Vite / Edge Functions.

### Dois portais, auth própria

O app é dividido em um **Portal Admin** (`/admin/*`, as ferramentas internas da consultoria CCI) e um **Portal do Cliente** (`/cliente/*`, para donos de redes de postos de combustível). Todo o roteamento fica em [src/App.jsx](src/App.jsx).

A auth é **própria, não Supabase Auth** — veja [src/lib/auth.js](src/lib/auth.js). O login consulta a tabela `cci_usuarios_sistema` e compara a senha diretamente. As sessões são objetos simples no `localStorage` sob duas chaves independentes (`cci_session_admin`, `cci_session_cliente`), então uma pessoa pode estar logada nos dois portais ao mesmo tempo. [src/hooks/useAuth.js](src/hooks/useAuth.js) expõe a sessão de forma reativa via `useSyncExternalStore` (ouvindo `storage` e um evento customizado `cci:session-change`). Os guards de rota ficam em [src/components/auth/RequireAuth.jsx](src/components/auth/RequireAuth.jsx): `RequireAdmin`, `RequireCliente`, `RequirePermissaoCliente` (bloqueio por feature) e `RequireDashboardCliente`.

Permissões são chaves string verificadas contra `usuario.permissoes`. Os catálogos canônicos (`PERMISSOES_ADMIN`, `PERMISSOES_CLIENTE`) ficam em [src/services/usuariosSistemaService.js](src/services/usuariosSistemaService.js) — mantenha os guards de rota, a visibilidade na sidebar e esses catálogos sincronizados ao adicionar uma feature.

### Portal do Cliente: dois "tipos" de backend (webposto vs autosystem)

Um usuário cliente fica vinculado a exatamente uma fonte de ERP — ou **Webposto** (linha em `chaves_api` → `tipoCliente: 'webposto'`) ou **Autosystem** (linha em `as_rede` → `tipoCliente: 'autosystem'`); uma constraint XOR no schema garante a exclusividade. `loginCliente` detecta qual é e grava `tipoCliente` na sessão; isso define o prefixo da URL (`/cliente/webposto/*` vs `/cliente/autosystem/*`) e quais implementações de página são renderizadas. Os componentes de página são duplicados em [src/pages/cliente/webposto/](src/pages/cliente/webposto/) e [src/pages/cliente/autosystem/](src/pages/cliente/autosystem/), com partes compartilhadas em [src/components/vendas/](src/components/vendas/). A sessão também carrega `clientesRede` (todas as empresas que o usuário pode ver) e um `cliente` ativo; o header permite trocar a empresa ativa via `trocarEmpresaAtiva`.

### Fontes de dados e a camada de Edge Functions

Duas integrações externas de ERP alimentam o Portal do Cliente, e funcionam de formas bem diferentes:

- **Webposto → API Quality** (REST). O navegador chama via o proxy do Vite (`/api/quality` em dev) através de [src/services/qualityApiService.js](src/services/qualityApiService.js), que tem seu próprio cache em memória + semáforo (multiplexação HTTP/2, em blocos por intervalo de datas). Os dados de vendas **também são sincronizados em tabelas de cache no Supabase** (`cci_webposto_venda*`) por workers em Edge Functions ([webposto-sync-vendas](supabase/functions/webposto-sync-vendas), `*-batch`); os syncs são UPSERTs idempotentes e o cliente lê os agregados de volta via RPCs do Postgres (veja as migrations `070`–`081`).
- **Autosystem → Postgres remoto** (consulta ao vivo). Cada `as_rede` guarda credenciais de banco **criptografadas** (colunas `*_enc`, chave no `supabase_vault`); o frontend nunca as lê — passa por RPCs (`as_rede_get_credenciais`, `as_rede_set_credenciais`, `as_rede_create_full`). As Edge Functions `autosystem-*` rodam SQL ao vivo contra o Postgres do cliente via [supabase/functions/_shared/autosystem-query.ts](supabase/functions/_shared/autosystem-query.ts), que abstrai o transporte (TCP direto ou HTTPS via túnel Cloudflare). Atenção à ressalva de encoding documentada (`convert_to(..., 'LATIN1')` só funciona no modo TCP).

### Camada de serviços

`src/services/*.js` é a camada de acesso a dados — um módulo por domínio, cada um um wrapper fino sobre chamadas `supabase.from(...)` (ou chamadas a Edge Functions / APIs externas). O client compartilhado é o singleton em [src/lib/supabase.js](src/lib/supabase.js). Páginas e componentes importam serviços; **eles não chamam o `supabase` diretamente**. Siga esse padrão: uma feature nova ganha um `xxxService.js` exportando funções no estilo `listar/buscar/criar/atualizar/excluir` que fazem `throw` em caso de erro.

### Cache client-side do Webposto (v3)

[src/services/webpostoCacheV3.js](src/services/webpostoCacheV3.js) é um cache em dois níveis (`Map` em RAM para leituras síncronas + IndexedDB para persistência, TTL de 24h) porque os datasets do Webposto estouram a cota do localStorage. [src/main.jsx](src/main.jsx) **hidrata a RAM a partir do IndexedDB antes de renderizar** (em corrida com um timeout de 500ms). As chaves são `pagina:chaveApiId`, e o nome da página **tem que embutir o escopo do dado** (empresas + período) via `chaveEscopo(...)` — senão trocar a empresa devolve o cache da anterior. Logout, login e modo demo limpam o cache v3 (RAM + IndexedDB) e o da Quality (`limparCachesCliente` em `auth.js`). (A v2 em localStorage foi removida; a v3 só limpa as chaves que sobraram dela.)

### Recursos de IA (Claude)

Vários relatórios oferecem uma visão "Análise com IA". [src/services/iaSharedHelpers.js](src/services/iaSharedHelpers.js) chama a API da Anthropic **direto do navegador** (`anthropic-dangerous-direct-browser-access`). A chave da API, o modelo e os parâmetros são gerenciados pelo admin na tabela `configuracoes_ia` do Supabase (com fallback/hidratação em localStorage para o código de sync legado). Os montadores de prompt específicos de cada domínio ficam em `vendasInsightsService.js`, `dreInsightsService.js`, `fluxoInsightsService.js`, `diagnosticoGeralService.js`. Ao mexer em IDs de modelo ou parâmetros da API aqui, consulte a skill `claude-api` em vez de confiar na memória.

### Conceitos de domínio

Este é um produto de **BPO contábil** (terceirização contábil) para redes de postos de combustível. Conceitos recorrentes:
- **DRE** (demonstração de resultado) e **Fluxo de Caixa**: montados a partir de **máscaras** configuráveis (templates de `grupos_dre`) mais regras de **mapeamento** que mapeiam contas de origem/categorias de venda nesses grupos. Veja `mascaraDreService`, `mascaraFluxoCaixaService`, `mapeamento*Service` e as páginas de `/admin/parametros`.
- **Rede** = uma rede cliente (uma `chaves_api` para Webposto ou uma `as_rede` para Autosystem); os relatórios existem em variantes por empresa e consolidadas por **rede** (`Relatorio*Rede`, `Relatorio*AsRede`).
- Ferramentas admin de **BPO**: conciliação bancária/caixas, manifestação de NF, caixa administrativo (páginas `Bpo*`, `bpoConciliacaoService`).
- Integração com o **Asaas** para boletos (via o proxy `/api/asaas` e `asaasApiService` / `asaasConfigService`).

### Notas de versão ("O que há de novo")

[public/novidades.json](public/novidades.json) é a fonte única das notas de versão; sua **primeira** entrada é a versão do app. A cada deploy com mudanças visíveis ao usuário, adicione uma entrada nova no topo (`versao`, `data`, `resumo`, `itens[]` com `tipo` novidade|melhoria|correcao e `publico` cliente|admin|todos), escrita em linguagem simples para o usuário final. Ele é embutido no bundle em tempo de build (`__NOVIDADES__` em vite.config.js) e também buscado ao vivo pelo bundle antigo quando o service worker encontra uma atualização, para que os usuários vejam as notas da nova versão antes de atualizar ([NovaVersaoToast](src/components/ui/NovaVersaoToast.jsx) → [TelaNovidades](src/components/ui/TelaNovidades.jsx), lógica em [src/lib/novidades.js](src/lib/novidades.js)). Mantenha `.json` fora dos `globPatterns` do workbox, senão a busca ao vivo receberia uma cópia desatualizada.

### Notas de roteamento

Muitos caminhos legados fazem redirect via `<Navigate>` para os atuais, e várias páginas admin com "abas" (Cadastros, Financeiro, Parâmetros) são acessadas por múltiplas URLs que renderizam um único componente — a URL só escolhe a aba inicial. Ao adicionar rotas, espelhe isso e mantenha o par `webposto`/`autosystem` sincronizado.

## Segurança (LEIA PRIMEIRO ao mexer em auth, RLS, segredos ou Edge Functions)

> O app foi endurecido nas Fases 1–5 de um plano faseado (veja [docs/seguranca/](docs/seguranca/) — `PLANO_OPCAO2.md` é o índice). A auth agora é um **JWT assinado próprio** (NÃO Supabase Auth), as senhas têm **hash bcrypt**, a RLS é **aplicada por tenant em toda tabela**, os segredos ficam **no servidor** e as Edge Functions **autorizam quem chama**. As regras abaixo descrevem como funciona hoje e precisam continuar valendo — não reintroduza os padrões antigos de `using(true)` / texto puro / chave no navegador. Histórico completo e mapa de policies por tabela em `docs/seguranca/`.

### O modelo de identidade (como a RLS realmente funciona)

O login passa pela **Edge Function `auth-login`** ([supabase/functions/auth-login](supabase/functions/auth-login)): ela verifica o hash da senha no servidor (RPC `cci_verificar_senha`) e emite um JWT **assinado com o JWT secret do projeto** (`APP_JWT_SECRET`), com as claims `cci_tipo`, `cci_usuario_id`, `chave_api_id`, `as_rede_id`, `empresas_permitidas`, `cci_permissoes`. O frontend o armazena e [src/lib/authToken.js](src/lib/authToken.js) o injeta em toda requisição ao Supabase via a opção `accessToken` do supabase-js (escolhendo o token admin vs cliente pela rota; refresh silencioso via `auth-refresh`). Assim o PostgREST/as RPCs enxergam uma **identidade real**, e as policies de RLS a leem por meio de funções auxiliares (migration `111`): `cci_is_admin()`, `cci_jwt_chave_api_id()`, `cci_jwt_as_rede_id()`, `cci_jwt_usuario_id()`, `cci_rede_bate(...)`, `cci_pode_ver_cliente(cliente_id)`. **Os guards de rota (`RequireAdmin` etc.) continuam sendo só de UI — quem garante no banco é a RLS.**

As migrations `107`–`129` trazem todo o rollout de RLS (canário → B/C/D/E/F/G → segredos/H). Toda tabela tem `enable row level security` com policies por tenant; as antigas policies `"Allow all"` não existem mais.

### Regras obrigatórias para código novo

1. **Senhas: hash, só no servidor.** Verifique via `cci_verificar_senha` / defina via `cci_definir_senha` (ambas `SECURITY DEFINER`, só service_role) dentro de uma Edge Function. Nunca compare/armazene texto puro, nunca traga `select senha`/`senha_hash` para o navegador (um `REVOKE SELECT (senha, senha_hash)` em nível de coluna garante isso — mantenha as leituras da tabela com listas explícitas de colunas, nunca `select('*')` em `cci_usuarios_sistema`; veja a const `COLS` em `usuariosSistemaService.js`).
2. **RLS por tenant em toda tabela nova.** `enable row level security` + policies usando as funções auxiliares. **Nunca** `using (true) with check (true)`, nunca `grant ... to anon` em dados. Padrão: `using (cci_is_admin() or cci_rede_bate(chave_api_id, as_rede_id))` para tabelas de tenant, `cci_pode_ver_cliente(cliente_id)` para as por empresa, `cci_is_admin()` para as globais de admin. Tabelas escritas pelo cliente precisam do predicado de tenant também no `with check`. Ao restringir, remova a policy allow-all **pelo nome exato** (algumas são `"todos"`, `p_*_all` etc. — veja `docs/seguranca/FASE3_RLS.md`).
3. **Segredos nunca chegam ao navegador.** Chaves de fornecedores (Anthropic, Asaas, Quality) ficam em tabelas do banco lidas só pelo `service_role`, ou no Vault. Chame os fornecedores por uma Edge Function que injeta a chave e autoriza quem chama (ex.: `ia-proxy` para o Claude — note que ele faz **streaming** de SSE para driblar o idle timeout de 150s). As tabelas de segredos (`configuracoes_ia`, `configuracoes_asaas`, `chaves_api`, `as_rede`, `cci_usuarios_sistema`, `password_reset_tokens`) são só admin ou por tenant + com acesso revogado do anon.
4. **Edge Functions precisam autorizar quem chama.** Decodifique o JWT, verifique `cci_tipo === 'admin'` OU que o `rede_id`/`cliente_id` solicitado pertence a quem chama — nunca confie só num id de tenant vindo do body. Para as funções do Autosystem isso está centralizado em `obterRede(supabase, redeId, req)` → `autorizarRede(req, redeId)` em [supabase/functions/_shared/autosystem-query.ts](supabase/functions/_shared/autosystem-query.ts); passe o `req`. As funções públicas/pré-login (`auth-login`, `auth-refresh`, `auth-reset`, `auth-primeiro-acesso`) fazem deploy com `--no-verify-jwt`; todas as outras mantêm `verify_jwt` ligado.
5. **Funções `SECURITY DEFINER` continuam trancadas.** `REVOKE EXECUTE ... FROM public;` + grant só para o role pretendido (veja a migration `107` para as primitivas de criptografia `as_rede_*`). Nunca exponha uma primitiva de decrypt/chave criptográfica ao `anon`, nunca aceite URL/credencial fornecida por quem chama numa função definer (SSRF).
6. **Mantenha o SQL parametrizado** (`$1..$n`), sanitize nomes de arquivo (`sanitizarNomeArquivo`), nada de `dangerouslySetInnerHTML`/`eval` (não há nenhum — mantenha assim).

### Pendências conhecidas (ainda não feitas — Fases 6–7)

- **Rotação de chaves pendente** (`docs/seguranca/ROTACAO_CHAVES.md`): as chaves da Quality/Asaas/Anthropic e as senhas de ERP do Autosystem já foram legíveis pelo anon no passado — trate-as como comprometidas até serem rotacionadas.
- O TCP do Autosystem ainda está com `tls: { enabled: false }` (`_shared/autosystem-query.ts`) — habilite por rede depois de testar.
- A coluna `cci_usuarios_sistema.senha` em texto puro ainda existe (se autocorrige para hash no login) — remova-a quando todos os usuários tiverem feito login.
- Os buckets de Storage são restritos por tenant desde a migration 249 (pasta do path = `cliente_id`, verificado por `cci_storage_empresa_visivel`). Buckets novos devem seguir o mesmo padrão.
- `cci_usuarios_sistema` e `configuracoes_ia` usam **grants de SELECT em nível de coluna** (249) para que `senha_hash` / `api_key` nunca cheguem ao navegador. Uma coluna nova nessas tabelas precisa de `grant select (col) on <table> to authenticated`, senão as leituras dela via PostgREST falham.
- O CORS das Edge Functions ainda é `*` — restrinja às origens conhecidas.
