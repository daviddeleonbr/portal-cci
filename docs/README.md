# Documentação do Portal CCI

O **Portal CCI** é o sistema da CCI para **BPO contábil/financeiro e consultoria de redes de postos de combustível**. Tem um portal **admin** (equipe da CCI) e um portal do **cliente** (donos e gestores das redes), integrados aos ERPs **Webposto** (API Quality) e **Autosystem** (Postgres do cliente). Stack: React 19 + Vite (SPA/PWA na Vercel) e Supabase (Postgres com RLS, Edge Functions, pg_cron, Vault).

Esta pasta é a **memória permanente do projeto**: deve permitir que qualquer pessoa (ou sessão do Claude Code) recupere rapidamente arquitetura, dados, regras, decisões e o andamento do desenvolvimento.

## Documentos principais

| Documento | Para que serve |
|---|---|
| [ARCHITECTURE.md](ARCHITECTURE.md) | Como o sistema é montado: tecnologias, diretórios, frontend, backend, integrações, autenticação e padrões |
| [DATABASE.md](DATABASE.md) | Banco: visão geral, tenancy, padrões de RLS, catálogo completo das 110 tabelas, funções, triggers, cron, storage |
| [BUSINESS_RULES.md](BUSINESS_RULES.md) | Regras de negócio por módulo: fluxos, validações, permissões, fórmulas; implementado × planejado |
| [DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md) | **Leia primeiro para continuar o desenvolvimento**: o que funciona, o que é parcial/mock, bugs, pendências de segurança, próximas tarefas |
| [DECISIONS.md](DECISIONS.md) | Decisões técnicas, com evidência, motivo (quando documentado) e consequências |

## Documentos complementares (já existentes)

| Documento | Assunto |
|---|---|
| [../CLAUDE.md](../CLAUDE.md) | Guia rápido para o Claude Code e **regras obrigatórias de segurança** (algumas afirmações estão desatualizadas — ver DEVELOPMENT_STATUS §2.5) |
| [seguranca/PLANO_OPCAO2.md](seguranca/PLANO_OPCAO2.md) | Plano de segurança (Fases 0–7) e índice dos docs de segurança |
| [seguranca/AUDITORIA_PERMISSOES.md](seguranca/AUDITORIA_PERMISSOES.md) | Como funcionam as permissões, níveis N1/N2/N3, falhas conhecidas |
| [seguranca/ROTACAO_CHAVES.md](seguranca/ROTACAO_CHAVES.md) | Checklist de rotação de chaves (pendente) |
| [seguranca/FASE3_RLS.md](seguranca/FASE3_RLS.md), [MAPA_TENANT.md](seguranca/MAPA_TENANT.md), [MATRIZ_FUMACA.md](seguranca/MATRIZ_FUMACA.md), [FASE2_BACKEND.md](seguranca/FASE2_BACKEND.md) | Histórico da implantação de RLS/JWT (partes desatualizadas) |
| [cloudflare-tunnel-autosystem.md](cloudflare-tunnel-autosystem.md) | Conexão Autosystem via HTTPS/Cloudflare Tunnel (contrato `POST /query`, proxy de referência) |
| [solicitar-orcamento-inativo.md](solicitar-orcamento-inativo.md) | Funcionalidade desativada e como reativar |
| [../MAINTENANCE.md](../MAINTENANCE.md) | Modo manutenção na Vercel |
| [../public/novidades.json](../public/novidades.json) | Notas de versão (a 1ª entrada é a versão do app) |

## Ordem de leitura ao iniciar uma sessão

1. `docs/README.md` (este arquivo)
2. `docs/ARCHITECTURE.md`
3. `docs/DATABASE.md` — Parte A; consulte a Parte B/C só para as tabelas envolvidas
4. `docs/BUSINESS_RULES.md` — a seção do módulo em que vai trabalhar
5. `docs/DEVELOPMENT_STATUS.md`
6. `docs/DECISIONS.md`

Se a documentação divergir do código, **o código atual é a referência** do que está implementado; registre a divergência e corrija o documento.

## Como manter atualizado

| Quando | Atualize |
|---|---|
| Iniciar, concluir ou abandonar uma funcionalidade; achar/corrigir bug | `DEVELOPMENT_STATUS.md` (e a data de "Última atualização") |
| Nova migration (tabela, coluna, policy, função, trigger, cron, bucket) | `DATABASE.md` (Parte A se mudar padrão; Parte B/C na tabela/função afetada) |
| Mudança de regra, cálculo, validação ou permissão | `BUSINESS_RULES.md` |
| Nova integração, Edge Function, mudança de fluxo de auth, cache ou deploy | `ARCHITECTURE.md` |
| Escolha técnica relevante (ou reversão de uma) | `DECISIONS.md` — nova entrada no topo, sem apagar as antigas (marque como "substituída por Dxx") |

Regras:
- Marque o grau de certeza: ✅ confirmado no código · 🔎 inferido · ❓ não verificado.
- Nunca registre valores de segredos (chaves, tokens, senhas, URLs com credenciais) — só nomes de variáveis/tabelas.
- Não descreva como pronta uma funcionalidade só porque a página existe.
- Mudanças visíveis ao usuário também exigem entrada em `public/novidades.json`.
- `DATABASE.md` (Partes B e C) foi gerado a partir das migrations; ao alterar muito o schema, pode ser mais simples regenerar a seção da tabela lendo as migrations em ordem.
