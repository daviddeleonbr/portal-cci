# Arquitetura — Portal CCI

> Estado analisado: commit `598f41c` (versão do app **1.32.0**), 02/12/2026.
> Legenda: ✅ confirmado no código · 🔎 inferido · ❓ não verificável a partir do repositório.
> Este documento descreve **como o sistema é montado**. Tabelas → [DATABASE.md](DATABASE.md); regras → [BUSINESS_RULES.md](BUSINESS_RULES.md); por que foi feito assim → [DECISIONS.md](DECISIONS.md).

---

## 1. Visão geral

SPA React servida estaticamente pela **Vercel**, sem servidor próprio. Todo o backend é **Supabase** (Postgres + PostgREST + Edge Functions Deno + pg_cron/pg_net + Vault + Storage + Realtime). Há dois ERPs de clientes integrados de formas diferentes (Webposto/Quality via REST e Autosystem via Postgres remoto) e alguns serviços externos (Anthropic, Asaas, Banco Inter, Resend, Web Push).

O produto é um **BPO contábil/financeiro para redes de postos de combustível** com dois portais:

| Portal | Prefixo | Público |
|---|---|---|
| Admin | `/admin/*` | equipe da CCI (consultoria) — níveis N1/N2/N3 |
| Cliente | `/cliente/*` (`/cliente/webposto/*` ou `/cliente/autosystem/*`) | donos/gestores/funcionários das redes de postos |
| Público | `/`, landings (`/bpo-postos`, `/bpo-financeiro`, …), `/proposta/:token`, telas de login/reset | visitantes e prospects |

```mermaid
flowchart LR
  subgraph Navegador
    SPA[React SPA / PWA]
  end
  subgraph Vercel
    STATIC[Arquivos estáticos]
    RW[Rewrites /api/quality]
  end
  subgraph Supabase
    PGRST[PostgREST + RLS]
    EF[Edge Functions Deno]
    PG[(Postgres)]
    CRON[pg_cron + pg_net]
    VAULT[Vault]
    RT[Realtime]
    ST[Storage]
  end
  QUALITY[Quality API - Webposto]
  ASDB[(Postgres do cliente - Autosystem)]
  ANTH[Anthropic API]
  ASAAS[Asaas]
  INTER[Banco Inter PJ]
  RESEND[Resend e-mail]
  PUSH[Web Push]

  SPA --> STATIC
  SPA -- JWT próprio --> PGRST --> PG
  SPA -- JWT próprio --> EF
  SPA --> RW --> QUALITY
  SPA <-- postgres_changes --> RT
  SPA --> ST
  EF -- TCP ou HTTPS/Cloudflare Tunnel --> ASDB
  EF --> ANTH
  EF --> INTER
  EF --> RESEND
  EF --> ASAAS
  EF --> QUALITY
  EF --> PUSH
  CRON --> EF
  PG --- VAULT
```

---

## 2. Tecnologias ✅

| Camada | Tecnologia | Observação |
|---|---|---|
| UI | React 19, React Router 7 (`react-router-dom`), Tailwind CSS 4 (`@tailwindcss/vite`) | JavaScript `.jsx` com ESM; **sem TypeScript** no frontend |
| Build | Vite 8 + `@vitejs/plugin-react` + plugin próprio `escalaFonte()` | `vite.config.js` |
| PWA | `vite-plugin-pwa` (Workbox), `registerType: 'prompt'` | `src/pwaUpdate.js`, `public/push-sw.js` |
| Gráficos | Recharts 3 | |
| Animação | framer-motion | |
| Drag & drop | `@dnd-kit/*` | máscaras DRE/Fluxo, ordenação |
| PDF / planilha | jsPDF + jspdf-autotable, `xlsx` (SheetJS 0.18), `utils/planilhaXlsx.js` + `fflate` (Excel com estilo) | relatórios exportados no navegador |
| Ponte SEFAZ | `api/sefaz.js` (Vercel Function, Node, `gru1`, 30 s) | só aceita `Authorization: Bearer SEFAZ_PONTE_SEGREDO` (comparação em tempo constante) e só os hosts da SEFAZ; recebe da Edge, a cada chamada (HTTPS), uma cópia do certificado regravada em AES-256 com senha descartável (`pfxParaPonte` em `_shared/sefaz.ts`: o OpenSSL 3 do Node recusa os .pfx antigos em RC2/RC4) e não grava nada. Secrets: `SEFAZ_PONTE_URL` + `SEFAZ_PONTE_SEGREDO` no Supabase; `SEFAZ_PONTE_SEGREDO` na Vercel |
| Código de barras | `barcode-detector` (ponyfill com ZXing em WebAssembly) | `components/nf/LeitorCamera.jsx`: nativo quando o navegador lê EAN, senão ZXing (iPhone); `.wasm` carregado sob demanda |
| Ícones / fonte | lucide-react, Geist, Sora (Google Fonts) | |
| Backend | Supabase (`@supabase/supabase-js` 2) | Postgres, PostgREST, Edge Functions, Realtime, Storage, Vault |
| Edge Functions | Deno + TypeScript | `supabase/functions/*` |
| Testes | Vitest 3 (`npm test`) | 14 arquivos `src/**/*.test.js` (o `motor.test.mjs` roda dentro do `npm test` pelo wrapper `motor.test.js`) |
| Lint | ESLint 9 flat config (`eslint.config.js`) | |
| Deploy | Vercel (`vercel.json`) | ❓ configuração do projeto na Vercel não está no repo |

Dependência atípica: `pg` está em `dependencies` só por causa de `scripts/run-migration.mjs` (obsoleto).

---

## 3. Estrutura de diretórios

```
cci_web/
├── src/
│   ├── App.jsx              # todas as rotas (admin, cliente, públicas, redirects legados)
│   ├── main.jsx             # bootstrap: hidrata cache IndexedDB (≤500 ms) antes de renderizar
│   ├── pwaUpdate.js         # checagem de nova versão do service worker
│   ├── pages/               # 113 arquivos — páginas admin na raiz, cliente em pages/cliente/{webposto,autosystem}
│   ├── components/          # 128 arquivos em 21 pastas por domínio (bpo, dre, fluxo, contratos, layout, ui, …)
│   ├── services/            # 82 módulos — camada de acesso a dados (1 por domínio)
│   ├── utils/               # 50 arquivos — cálculos puros (motor DRE, fluxo, caixas, cartões, LMC, dias úteis…)
│   ├── lib/                 # auth, token, cliente supabase, motor de contratos, novidades, PWA, tracking
│   ├── hooks/               # useAuth, useChaveApi, useTheme, useAutoRefresh, …
│   ├── contexts/            # EmpresaAtivaContext
│   └── data/                # seeds/catálogos estáticos (cláusulas, NBS) e mocks legados
├── supabase/
│   ├── migrations/          # 246 arquivos NNN_*.sql (001 → 248; não existem 024 e 136)
│   └── functions/           # 35 Edge Functions + _shared/ (auth-jwt, autosystem-query, dataBR)
├── public/                  # manifest(s), ícones, push-sw.js, novidades.json, em-manutencao.html
├── docs/                    # esta documentação + docs/seguranca/ + guias específicos
├── scripts/                 # utilitários avulsos (run-migration.mjs legado, fix-acentos)
├── vite.config.js · vercel.json · eslint.config.js · vitest.config.js
└── CLAUDE.md · MAINTENANCE.md · README.md (template Vite, não descreve o projeto)
```

Não há `supabase/config.toml` versionado (o `verify_jwt` por função é decidido na flag do deploy).

---

## 4. Frontend

### 4.1 Camadas

```mermaid
flowchart TD
  P[pages/*] --> C[components/*]
  P --> S[services/*]
  C --> S
  P --> U[utils/* — cálculo puro]
  S --> SB[lib/supabase.js — cliente único]
  S --> EXT[fetch /api/quality, functions.invoke]
  SB --> TK[lib/authToken.js — escolhe JWT admin/cliente]
```

- **Pages** importam **services**; a regra do projeto é que páginas/componentes **não** chamem `supabase` direto. Exceções existentes: `AdminPortalDemo.jsx`, `cliente/webposto/ClienteComercialVendas.jsx` (ver [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md)).
- **Services** (`src/services/*Service.js`) exportam funções `listar/buscar/criar/atualizar/excluir/salvar…` que fazem `throw` em erro.
- **Utils** concentram os motores de cálculo testáveis: `utils/dre/motorDre.js`, `utils/fluxoCaixa/motor.js` e `intercompany.js`, `utils/relatorioGeralCaixas.js`, `utils/analiseCartoes.js`, `utils/diasUteis.js`, `utils/lmc.js`, `lib/contratos/motor.js`.

### 4.2 Roteamento

Tudo em [src/App.jsx](../src/App.jsx). Padrões:
- Portal cliente duplicado por ERP: `/cliente/webposto/*` e `/cliente/autosystem/*`, com páginas em `src/pages/cliente/webposto/` e `src/pages/cliente/autosystem/` e peças comuns em `src/components/vendas/`, `src/components/cliente/`.
- Páginas "com abas" do admin (Cadastros, Financeiro, Parâmetros, …) atendem vários URLs; o URL escolhe a aba inicial.
- Muitos caminhos legados fazem `<Navigate>` para os atuais.
- Guardas (só UI): `RequireAdmin`, `RequireCliente`, `RequirePermissaoCliente`, `RequireDashboardCliente` em [src/components/auth/RequireAuth.jsx](../src/components/auth/RequireAuth.jsx).

### 4.3 Estado e cache

| Mecanismo | Onde | Uso |
|---|---|---|
| Sessão | `localStorage` `cci_session_admin` / `cci_session_cliente` | dois portais logados ao mesmo tempo |
| Reatividade da sessão | `useSyncExternalStore` em `src/hooks/useAuth.js` (eventos `storage` + `cci:session-change`) | |
| Empresa ativa | `src/contexts/EmpresaAtivaContext.jsx` + `trocarEmpresaAtiva` | cliente com várias empresas |
| Cache Webposto v3 | `src/services/webpostoCacheV3.js`: RAM `Map` + IndexedDB, TTL 24h, chave `pagina:chaveApiId` | hidratado em `main.jsx` antes do render; limpo no logout |
| Cache da Quality | `qualityApiService.js`: RAM (5 min transacional / 1h catálogo), dedupe de promises, semáforo de 48, chunks de 5 dias, retry em 502/503/504 | |
| Tempo real | `supabase.channel(...).on('postgres_changes')` em 18 tabelas | tarefas, contas a pagar, NF manifestação, notificações, pendências… |
| Preferências | `localStorage` (`cci_theme`, `cci_tamanho_texto`, modo de menu) | script anti-FOUC no `index.html` |

### 4.4 PWA e versão

- Manifesto do cliente gerado pelo plugin (`start_url /cliente/login`) + `public/manifest-admin.webmanifest` trocado em runtime (`src/lib/instalacaoPwa.js`).
- Workbox: `globPatterns` **sem `.json`** (para `/novidades.json` vir sempre da rede), `navigateFallback` com denylist de `/api/` e das landings, `NetworkFirst` para Supabase.
- Versão do app = primeira entrada de `public/novidades.json` (o `version` do `package.json` é `0.0.0`). Fluxo: [NovaVersaoToast](../src/components/ui/NovaVersaoToast.jsx) → [TelaNovidades](../src/components/ui/TelaNovidades.jsx), lógica em [src/lib/novidades.js](../src/lib/novidades.js).

---

## 5. Backend (Supabase)

### 5.1 Postgres

110 tabelas `public`, todas com RLS habilitada; 153 funções vivas (102 `SECURITY DEFINER`); 75 triggers; 1 view; 6 jobs pg_cron. Detalhes em [DATABASE.md](DATABASE.md). Migrations são aplicadas com `npx supabase db push`.

### 5.2 Edge Functions (36)

| Grupo | Funções | Autorização |
|---|---|---|
| Auth (pré-login, `--no-verify-jwt`) | `auth-login`, `auth-refresh`, `auth-reset`, `auth-primeiro-acesso` | próprias (senha/refresh/token de reset) |
| IA | `ia-proxy` (SSE da Anthropic) | exige claim `cci_tipo` |
| Banco | `inter-api` (mTLS + OAuth2) | admin N3 ou `banco_inter`/`contas_receber` |
| Push | `push-enviar` | só service_role |
| Jobs | `webposto-sync-vendas`, `webposto-sync-vendas-batch`, `agendamentos-nf-emitir` | ⚠ **nenhuma no código** (só `verify_jwt` do gateway) |
| Manifestação de Notas | `nf-manifestacao-sync` (261): sincroniza UMA rede no servidor — Quality `NOTA_MANIFESTACAO`/`COMPRA` ou SELECT no Autosystem, `nf_sync_upsert` + `nf_marcar_erp`, situação em `nf_manifestacao_sync_rede`; chamada pelo pg_cron `nf_manifestacao_sync` (de hora em hora), pela fila da CCI e pelo botão do cliente | service_role/admin (`ehServidorOuAdmin`) ou cliente da rede com `notas_fiscais` |
| NFS-e de serviços | `nfse-sync` (266): Distribuição da NFS-e Nacional (ADN) por NSU e por empresa com o A1 da raiz (`_shared/nfse.ts` + leitor puro `_shared/nfseXml.js`, testado no Vitest), grava `nfse_documento`/`nfse_evento`/`nfse_sync_empresa`; `acao: 'pdf'` traz o DANFSe. GET com mTLS pela mesma ponte `api/sefaz.js` (modo `metodo: 'GET'`, só `adn.nfse.gov.br`/`adn.producaorestrita.nfse.gov.br`); `NFSE_ADN_URL` opcional troca o ambiente. pg_cron `nfse_sync` 3x/dia | service_role/admin ou cliente da rede com `bpo_contas_pagar` (PDF: também acesso à empresa) |
| Manifestação · SEFAZ | `nf-sefaz` (264): certificado A1 (Vault), Ciência/Confirmação da Operação, XML pela chave (DistDFe). Módulo `_shared/sefaz.ts` (node-forge: PKCS#12, XMLDSig RSA-SHA1 montado já em C14N), usado também por `nf-xml` e `nf-manifestacao-sync`. A chamada SOAP passa pela **ponte Node na Vercel** `api/sefaz.js` (renegociação TLS + cifras CBC que o Deno não faz) | sessão conferida antes de tudo; certificados só admin N3; Confirmação admin `notas_fiscais`; Ciência e XML também cliente da empresa (Ciência só com a nota ainda com ele, D42) |
| Manifestação · XML | `nf-xml` (263; 264 cai para a SEFAZ): `xml_erp` (Autosystem `nfe_xml`), `vinculos_erp` (Autosystem `produto_fornec` → `nf_xml_sugestoes_erp`), `ultimas_compras` (Webposto `PRODUTO` + `COMPRA_ITEM`). Só SELECT no Autosystem | admin; cliente da empresa da nota com `notas_fiscais` (exceto `ultimas_compras`, só CCI) |
| Autosystem (27) | `autosystem-*` (vendas, lançamentos, fluxo, contas a pagar/receber, estoque, sangrias, NF-e, catálogos, …) | `autorizarRede` (posse da rede) em 23; `autorizarAcesso` (rede + permissão + empresa) em `vendas`, `nfe-manifestacao`, `produto-busca`, `tanques` (278: tanques de combustível de uma empresa). `autosystem-nfe-manifestacao` está **sem uso** desde a 261 (substituída por `nf-manifestacao-sync`; pode ser removida) |

Módulos compartilhados em `supabase/functions/_shared/`:
- `auth-jwt.ts` — assina/verifica o JWT HS256 (`APP_JWT_SECRET`), monta claims, TTL 1h (access) / 30 dias (refresh), `CORS` (`*`).
- `autosystem-query.ts` — autorização (`autorizarRede`, `autorizarAcesso`), leitura de credenciais (RPC `as_rede_get_credenciais`) e transporte: **TCP** direto (`deno postgres`, TLS desligado) ou **HTTPS** `POST /query` num proxy Node do cliente exposto por Cloudflare Tunnel ([docs/cloudflare-tunnel-autosystem.md](cloudflare-tunnel-autosystem.md)). `decodeBytea` trata LATIN1 nos dois modos.
- `dataBR.ts` — datas em `America/Sao_Paulo`.

### 5.3 Jobs agendados (pg_cron)

| Job | Agenda (UTC) | Ação |
|---|---|---|
| `webposto_sync_diario` | 04:00 | `pg_net` → `webposto-sync-vendas-batch`: **só enfileira** 1 job por empresa (últimos 7 dias) e pede a verificação de dias incompletos (258) |
| `cartoes_liquidados_noturno` | 04:30 | `cci_cartao_sync_noturno()`: `pg_net` → `cartoes-sync-liquidados` para cada rede com cartões já importados (últimos 45 dias) (259) |
| `nf_manifestacao_sync` | 06h–22h BRT, minuto 17 | `cci_nf_sync_disparar()`: `pg_net` → `nf-manifestacao-sync` para cada rede com a sincronização automática ligada (261) |
| `webposto_sync_tick` | a cada minuto | `cci_webposto_sync_tick()`: devolve à fila os jobs sem progresso há 5 min (3ª queda = erro), roda a verificação pedida (cria jobs `reparo`), despacha até **3** workers `webposto-sync-vendas` via `pg_net` e fecha o status da rede (258). O worker processa **um dia por vez** e marca `cci_webposto_sync_dia` |
| `agendamentos_nf_emitir_diario` | 07:00 | `pg_net` → `agendamentos-nf-emitir` (NFS-e no Asaas) |
| `cci-tarefas-gerar-diario` | 03:05 | `cci_tarefas_gerar()` |
| `cci-tarefas-avisos` | a cada 5 min | `cci_tarefas_avisos_enviar()` |
| `cci-purgar-redes-excluidas` | a cada minuto | `cci_purgar_redes_excluidas()` |
| `cci-pendencias-agendadas` | a cada 5 min | `cci_pendencias_notificar_agendadas()` — avisa pendências agendadas cuja hora chegou (247) |

Os jobs HTTP usam o segredo `service_role_key` do Vault (criado manualmente ❓) e têm a URL do projeto fixa nas migrations 069/089/219.

---

## 6. Integrações externas

| Integração | Caminho | Credencial (nome/local, nunca o valor) | Arquivos |
|---|---|---|---|
| **Quality API (Webposto)** | Navegador → `/api/quality/*` (proxy Vite em dev, rewrite Vercel em prod) com `x-api-key`, ou `/api/repassador1|2/*` conforme `chaves_api.modo_quality` (D48); Edge Functions por `fetchQuality` (`_shared/quality.ts`); e workers `webposto-sync-*` → cache `cci_webposto_venda*` | `chaves_api.chave` — lida pelo navegador do cliente da **própria rede** (decisão "Opção A") | `qualityApiService.js`, `qualityModoService.js`, `hooks/useChaveApi.js`, `webpostoSyncService.js`, `infra/repassador` |
| **Autosystem (Postgres do cliente)** | Navegador → `functions.invoke('autosystem-*')` → TCP ou HTTPS/Cloudflare Tunnel | `as_rede.*_enc` cifrado com `as_rede_encryption_key` do Vault | `_shared/autosystem-query.ts`, `autosystemService.js` |
| **Anthropic (Claude)** | `iaSharedHelpers.js` → `ia-proxy` (SSE) | `configuracoes_ia.api_key` (admin-only) | `iaSharedHelpers.js`, `*InsightsService.js`, `*ChatIa*.js`, `functions/ia-proxy` |
| **Asaas** (boletos/NFS-e) | Navegador admin → Edge `asaas-proxy`; cron `agendamentos-nf-emitir` | `configuracoes_asaas.api_key` (lida só pelas Edges, service_role) | `asaasApiService.js`, `asaasConfigService.js`, `agendamentosNfService.js` |
| **Banco Inter** (conta da CCI) | Navegador admin → `inter-api` | Vault (`inter_client_secret`, `inter_cert`, `inter_key`) | `bancoInterService.js` |
| **Web Push** | insert em `notificacoes` → trigger → `pg_net` → `push-enviar` | secrets `VAPID_*` da função | `pushService.js`, `public/push-sw.js` |
| **Resend** | `auth-reset` envia link de redefinição | secret `RESEND_API_KEY` | `functions/auth-reset` |
| **Google Tag / Meta Pixel** | carregados sob demanda **só** nas landings | IDs públicos | `lib/googleTag.js`, `lib/metaPixel.js` |
| Outros | ViaCEP, Power BI (embeds), Visor360 (links externos) | — | `CciRelatoriosBi.jsx` etc. |

---

## 7. Autenticação e autorização

```mermaid
sequenceDiagram
  participant U as Navegador
  participant L as auth-login (Edge)
  participant DB as Postgres
  U->>L: email, senha, portal
  L->>DB: rpc cci_verificar_senha (bcrypt)
  L->>DB: grava hash do refresh token
  L-->>U: access_token (JWT 1h) + refresh_token (30d) + usuario
  U->>U: localStorage cci_session_admin / cci_session_cliente
  U->>DB: PostgREST com Authorization: Bearer JWT (via accessToken do supabase-js)
  DB->>DB: RLS lê claims (cci_is_admin, cci_rede_bate, cci_pode_ver_cliente…)
  Note over U: falta ≤60s ou 401 "JWT expired" → auth-refresh (rotação) e repete 1×
```

- **Não é Supabase Auth**: JWT próprio assinado com `APP_JWT_SECRET`, `role=authenticated`, claims `cci_tipo`, `cci_usuario_id`, `cci_permissoes`, `chave_api_id`, `as_rede_id`, `empresas_permitidas`, `cci_nivel_admin`.
- Injeção do token: `createClient(..., { accessToken: getAccessTokenAtivo, global: { fetch: fetchComSessao } })` em [src/lib/supabase.js](../src/lib/supabase.js). O token (admin ou cliente) é escolhido **pela rota** em [src/lib/authToken.js](../src/lib/authToken.js); `/proposta/*` usa sempre a anon key.
- **Autorização real = RLS + checagens nas RPCs/Edge Functions.** Guardas de rota e menu são só UI.
- Permissões são chaves de texto nos catálogos `PERMISSOES_ADMIN` / `PERMISSOES_CLIENTE` ([src/services/usuariosSistemaService.js](../src/services/usuariosSistemaService.js)). Admin tem níveis N1/N2/N3 (N3 = acesso total; N1 pode ter escopo de redes `acesso_redes`).
- **Modo demo**: admin abre o portal cliente com nomes mascarados (`utils/demoMascarar.js`) usando o próprio token de admin.
- Fluxos pré-login: esqueci a senha (`auth-reset`, link de 1h só por e-mail — o token nunca volta na resposta) e primeiro acesso (link "crie sua senha" de 48h pelo mesmo `auth-reset`, `primeiroAcesso: true`; `auth-primeiro-acesso` só responde se o e-mail é de primeiro acesso).

Regras obrigatórias de segurança para código novo estão em [CLAUDE.md](../CLAUDE.md#security-read-first-when-touching-auth-rls-secrets-or-edge-functions) e o histórico em [docs/seguranca/](seguranca/PLANO_OPCAO2.md). Pendências reais estão em [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md#5-segurança--pendências-verificadas).

---

## 8. Padrões arquiteturais identificados

| Padrão | Onde |
|---|---|
| Service layer fino sobre `supabase.from/rpc/functions.invoke` | `src/services/*` |
| Motores de cálculo puros e testados, compartilhados entre tela e IA | `utils/dre/motorDre.js`, `utils/fluxoCaixa/motor.js`, `lib/contratos/motor.js` |
| Duplicação controlada por ERP (webposto × autosystem) | `pages/cliente/*`, services `dreWebposto*` × `autosystem*` |
| Multi-tenant por JWT + RLS com funções helper | migrations 111+ |
| Carimbo/travas no servidor via trigger (não confia no front) | `*_carimbo`, `lmc_real_trava`, `cci_tarefa_regras` |
| Operações sensíveis via RPC `SECURITY DEFINER` com checagem interna | usuários, LMC, tarefas, sangrias, propostas públicas |
| Segredos de terceiros no Vault ou em tabelas admin-only | `as_rede_*_enc`, Inter, `configuracoes_*` |
| Cache em camadas no cliente (RAM + IndexedDB) e cache de vendas no Postgres (sync idempotente) | Webposto |
| Release notes versionadas no repo e embutidas no bundle | `public/novidades.json` |
| Código e banco em português (identificadores, tabelas, rotas) | todo o projeto |
