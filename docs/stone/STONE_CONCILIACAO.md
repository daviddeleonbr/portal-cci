# Stone Conciliação (parceiro conciliador) — em preparação, só admin N3

Doc da Stone: https://conciliacao.stone.com.br/reference/overview-da-api-parceiros-conciliadores

## Fluxo

1. **Parceria**: a Stone envia `clientId` + `clientSecret` → Ferramentas › Stone Conciliação › Configuração.
   O secret vai para o Vault (`stone_client_secret`); a URL do webhook é gerada com um token secreto (`?t=`).
2. **Consentimento** (`POST /v2/merchant/consents`, por CNPJ; `affiliationCode` = StoneCode, obrigatório p/ lojista com StoneCode).
   A Stone manda e-mail ao lojista (no_reply@stone.com.br). Vale para todos os StoneCodes do CNPJ.
3. **Webhook** (`stone-webhook`, público): `pending` → `accepted` (username + password cifrada) → `active`; ou `denied`/`revoked`.
   A senha fica **cifrada** no Vault (`stone_senha:<id>`), aberta só na hora do token
   (AES-128-CBC, key = MD5(clientId), iv = MD5(username)).
4. **Token**: `POST https://payments.stone.com.br/auth/realms/payments/oauth/token` (password grant), JWT 24h, cache em `stone_tokens`.
5. **Extrato do dia**: `GET /v2/merchant/{stoneCode}/conciliation-file/{AAAAMMDD}?layout=2.2` (XML gzip).
   Credenciais novas (set/2026+), sem StoneCode: `GET /v2/merchant/conciliation-file?referenceDate&paymentProfileId&poiType`.
   Disponível a partir das 05:00 de D+1. Limite: 7 pedidos/hora por StoneCode+dia (o portal pula dias já baixados).
6. O conteúdo vai para `stone_transacoes` / `stone_liquidacoes` / `stone_eventos` / `stone_pagamentos` (regravado por arquivo).
7. **Uso**: BPO › Conciliação de caixas › Diagnosticar → “Puxar vendas da Stone” (N3, empresa vinculada) adiciona as
   vendas como um arquivo do layout `stone` (autorização + valor bruto + bandeira + modalidade).

Também dá para **importar o XML** baixado do portal Stone (mesmo layout) — serve para testar antes da parceria.

## Segurança

- Tabelas `stone_*`: RLS com leitura só `cci_is_admin_n3()`; nenhuma policy de escrita (só a Edge Function, service_role).
- `stone_tokens`: RLS sem policy (só service_role). Segredos: `stone_set_segredo`/`stone_get_segredo`, só service_role.
- `stone-conciliacao` confere `cci_tipo = admin` e `cci_nivel_admin = 3`.
- `stone-webhook` não tem JWT (a Stone não manda) e a Stone não assina o webhook → token secreto na URL, comparado em tempo constante.

## Ativar (quando aprovado)

```bash
npx supabase db push                                         # migration 241
npx supabase functions deploy stone-conciliacao
npx supabase functions deploy stone-webhook --no-verify-jwt
```

## Confirmar com a Stone

- URL de sandbox/homologação (a doc não traz) e se há etapa de homologação do parceiro.
- Se o webhook tem assinatura/IP fixo (hoje: token na URL) e a política de reenvio.
- Tabela numérica de `PoiType` (a doc só mostra 4 = e-commerce).
- Status do pedido de consentimento: a doc diz 201 na tabela e 200 no OpenAPI (o código aceita os dois).
- Pix (CSV, `POST /v2/merchant/{documento}/conciliation-file/pix/{AAAA-MM-DD}`, assíncrono via webhook): **não implementado**.
