// Stone Conciliação (API de parceiros conciliadores) — peças comuns às funções
// `stone-conciliacao` (admin N3) e `stone-webhook` (público, recebe consentimento).
// Doc: https://conciliacao.stone.com.br/reference/overview-da-api-parceiros-conciliadores
//
// Fluxo: POST consents (CNPJ) → lojista aprova no e-mail → webhook "accepted"
// traz username + password cifrada (AES-128-CBC, key=MD5(clientId), iv=MD5(username))
// → token (OAuth password grant, JWT 24h) → GET extrato do dia (XML, gzip).
import { createDecipheriv, createHash } from "node:crypto";
import { Buffer } from "node:buffer";
import { XMLParser } from "npm:fast-xml-parser@4.5.0";
import { gunzipSync, unzipSync } from "npm:fflate@0.8.2";
import type { SupabaseClient } from "https://esm.sh/@supabase/supabase-js@2";

export const STONE_API = "https://conciliation.stone.com.br";
export const STONE_AUTH = "https://payments.stone.com.br/auth/realms/payments/oauth/token";

export class ErroStone extends Error {
  constructor(msg: string, public status = 502, public httpStatus?: number) { super(msg); }
}

// ─── Tabelas de códigos (anexos da doc) ──────────────────────────
export const BANDEIRAS: Record<number, string> = {
  1: "Visa", 2: "Mastercard", 3: "Amex", 4: "Cabal", 5: "UnionPay", 9: "Hipercard", 171: "Elo",
};
// Boleto: BrandId = 1 + nº do banco (ex.: 1033 Santander).
export const bandeiraNome = (id: number | null) =>
  id == null ? null : BANDEIRAS[id] || (id > 1000 ? "Boleto" : `Bandeira ${id}`);

export const TIPOS_CONTA: Record<number, string> = {
  1: "Débito", 2: "Crédito", 3: "Pré-pago débito", 4: "Pré-pago crédito", 5: "Voucher (benefício)", 10: "Boleto",
};
export const TIPOS_PARCELAMENTO: Record<number, string> = {
  1: "À vista", 2: "Parcelado lojista", 3: "Parcelado emissor",
};
export const TIPOS_EVENTO: Record<number, string> = {
  2: "Transferência interna", 5: "Ajuste financeiro", 8: "Split", 10: "Cobrança", 11: "Cross balance",
  12: "Retenção de empréstimo", 13: "Transferência entre StoneCodes", 14: "Garantia", 15: "Cessão",
  17: "Antecipação (desembolso)", 18: "Antecipação (retirada)", 19: "Antecipação (depósito)", 20: "Taxa de antecipação",
};
export const WALLETS: Record<number, string> = {
  1: "Movimentos não transacionais", 2: "Visa Débito", 3: "Visa Crédito", 4: "Visa Antecipação",
  5: "Mastercard Débito", 6: "Mastercard Crédito", 7: "Mastercard Antecipação", 8: "Hiper Débito",
  9: "Hiper Crédito", 10: "Hiper Antecipação", 11: "Elo Débito", 12: "Elo Crédito", 13: "Elo Antecipação",
  14: "Amex Débito", 15: "Amex Crédito", 16: "Amex Antecipação", 17: "Boleto", 20: "Cabal Débito",
  21: "Cabal Crédito", 22: "Cabal Antecipação", 23: "UnionPay Débito", 24: "UnionPay Crédito",
  25: "UnionPay Antecipação", 26: "Visa Débito Antecipação", 27: "Master Débito Antecipação",
  28: "Elo Débito Antecipação", 29: "Cabal Débito Antecipação", 30: "UnionPay Débito Antecipação",
  31: "Elo Voucher Crédito", 32: "Elo Voucher Antecipação", 33: "Master Voucher Crédito",
  34: "Master Voucher Antecipação", 35: "Visa Voucher Crédito", 36: "Visa Voucher Antecipação",
};
export const POI_TYPES = ["POS", "MicroPOS", "TEF", "Link", "TapOnPhone", "WhatsAppPay", "Ecommerce", "ManualEntry"];

// ─── Senha do consentimento ──────────────────────────────────────
// AES-128-CBC/PKCS7; key = MD5(clientId), iv = MD5(username); senha em Base64.
export function decriptarSenha(senhaBase64: string, clientId: string, username: string): string {
  const key = createHash("md5").update(clientId, "utf8").digest();
  const iv = createHash("md5").update(username, "utf8").digest();
  const d = createDecipheriv("aes-128-cbc", key, iv);
  d.setAutoPadding(true);
  const out = Buffer.concat([d.update(Buffer.from(senhaBase64, "base64")), d.final()]);
  return out.toString("utf8");
}

// ─── Segredos (Vault via RPC service_role) ───────────────────────
export async function getSegredo(sb: SupabaseClient, nome: string): Promise<string | null> {
  const { data, error } = await sb.rpc("stone_get_segredo", { p_nome: nome });
  if (error) throw new Error("Falha ao ler segredo da Stone.");
  return (data as string) || null;
}
export async function setSegredo(sb: SupabaseClient, nome: string, valor: string | null) {
  const { error } = await sb.rpc("stone_set_segredo", { p_nome: nome, p_valor: valor });
  if (error) throw new Error("Falha ao gravar segredo da Stone: " + error.message);
}

// ─── Token (JWT 24h, cacheado em stone_tokens) ───────────────────
type Estab = { id: string; username: string | null; tem_senha: boolean; status: string };

export async function obterToken(sb: SupabaseClient, estab: Estab, forcarNovo = false): Promise<string> {
  if (!forcarNovo) {
    const { data } = await sb.from("stone_tokens").select("token, expira_em")
      .eq("estabelecimento_id", estab.id).maybeSingle();
    // Margem de 10 min p/ não usar token prestes a vencer.
    if (data?.token && new Date(data.expira_em).getTime() - Date.now() > 10 * 60_000) return data.token;
  }
  if (!estab.username || !estab.tem_senha) {
    throw new ErroStone("Este estabelecimento ainda não aprovou o consentimento (sem usuário/senha da Stone).", 400);
  }
  const { data: cfg } = await sb.from("stone_config").select("client_id").eq("id", 1).maybeSingle();
  const clientId = cfg?.client_id;
  const clientSecret = await getSegredo(sb, "client_secret");
  if (!clientId || !clientSecret) throw new ErroStone("Configure o Client ID e o Client Secret da parceria Stone.", 400);
  const cifrada = await getSegredo(sb, `senha:${estab.id}`);
  if (!cifrada) throw new ErroStone("Senha do consentimento não encontrada. Peça um novo consentimento.", 400);

  let senha: string;
  try { senha = decriptarSenha(cifrada, clientId, estab.username); }
  catch { throw new ErroStone("Não foi possível decriptar a senha da Stone — confira se o Client ID é o mesmo usado no pedido de consentimento.", 400); }

  const form = new URLSearchParams({
    username: estab.username, password: senha, grant_type: "password",
    client_id: clientId, client_secret: clientSecret,
  });
  const r = await fetch(STONE_AUTH, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: form.toString(),
  });
  const txt = await r.text();
  let body: Record<string, unknown> = {};
  try { body = JSON.parse(txt); } catch { /* corpo não-JSON */ }
  const token = (body.id_token || body.access_token) as string | undefined;
  if (!r.ok || !token) {
    const msg = (body.message as string) || (body.error_description as string) || txt.slice(0, 200) || `HTTP ${r.status}`;
    throw new ErroStone(`Stone recusou o token: ${msg}`, 502, r.status);
  }
  const expiraEm = new Date(Date.now() + (Number(body.expires_in) || 86400) * 1000).toISOString();
  await sb.from("stone_tokens").upsert({ estabelecimento_id: estab.id, token, expira_em: expiraEm });
  return token;
}

// ─── Download do extrato do dia ──────────────────────────────────
// Unidade: StoneCode (endpoint clássico) ou paymentProfileId + poiType (endpoint
// novo, credenciais a partir de set/2026). `data` em YYYY-MM-DD.
export type Unidade = { identificador: string; stoneCode?: string; paymentProfileId?: string; poiType?: string };

export function urlExtrato(u: Unidade, data: string, layout: string): string {
  const ref = data.replaceAll("-", "");
  if (u.stoneCode) {
    return `${STONE_API}/v2/merchant/${encodeURIComponent(u.stoneCode)}/conciliation-file/${ref}?layout=${layout}`;
  }
  const q = new URLSearchParams({ referenceDate: ref, paymentProfileId: u.paymentProfileId!, poiType: u.poiType!, layout });
  return `${STONE_API}/v2/merchant/conciliation-file?${q}`;
}

const MSG_HTTP: Record<number, string> = {
  400: "Requisição inválida (confira StoneCode e data).",
  401: "Token inválido ou expirado.",
  403: "O token não pertence ao documento deste StoneCode.",
  404: "StoneCode/rota inválida.",
  429: "Limite da Stone atingido (7 pedidos por hora para o mesmo StoneCode e dia). Tente mais tarde.",
  503: "Arquivo do dia ainda indisponível (a Stone libera a partir das 05:00 do dia seguinte).",
  504: "Tempo esgotado na Stone. Tente de novo.",
};

// Bytes → texto do XML (aceita gzip/zip, caso a resposta não venha já descomprimida).
function bytesParaTexto(buf: Uint8Array): string {
  let b = buf;
  if (b[0] === 0x1f && b[1] === 0x8b) b = gunzipSync(b);
  else if (b[0] === 0x50 && b[1] === 0x4b) {
    const arquivos = unzipSync(b);
    const nome = Object.keys(arquivos).find(n => /\.(xml|json)$/i.test(n)) || Object.keys(arquivos)[0];
    if (!nome) throw new ErroStone("Arquivo zip da Stone vazio.");
    b = arquivos[nome];
  }
  return new TextDecoder("utf-8").decode(b);
}

export async function baixarExtrato(token: string, u: Unidade, data: string, layout: string): Promise<string> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 115_000); // Stone: timeout de 2 min
  try {
    const r = await fetch(urlExtrato(u, data, layout), {
      headers: {
        Authorization: `Bearer ${token}`,
        "Accept-Encoding": "gzip",
        Accept: "application/xml",
        "X-Accept-Redirect": "true", // 307 → Location com o arquivo em cache (fetch segue)
      },
      signal: ctrl.signal,
    });
    const buf = new Uint8Array(await r.arrayBuffer());
    if (!r.ok) {
      let detalhe = "";
      try { detalhe = new TextDecoder().decode(buf).match(/<message>([^<]*)<\/message>/i)?.[1] || ""; } catch { /* */ }
      throw new ErroStone(MSG_HTTP[r.status] || detalhe || `Erro HTTP ${r.status} da Stone.`, 502, r.status);
    }
    return bytesParaTexto(buf);
  } catch (e) {
    if ((e as Error).name === "AbortError") throw new ErroStone(MSG_HTTP[504], 504, 504);
    throw e;
  } finally { clearTimeout(timer); }
}

// ─── Parser do arquivo (layouts 2.2 / 2.4 / 2.5, XML ou JSON) ────
const LISTAS = new Set(["Transaction", "Installment", "Cancellation", "Event", "Payment", "Wallet", "Chargeback", "ChargebackRefund", "Billing"]);
const parser = new XMLParser({
  ignoreAttributes: true,
  parseTagValue: false, // mantém tudo texto (NSU/autorização com zeros à esquerda)
  trimValues: true,
  isArray: (nome) => LISTAS.has(nome),
});

const lista = <T = Record<string, unknown>>(x: unknown, filho: string): T[] => {
  if (!x || typeof x !== "object") return [];
  const v = (x as Record<string, unknown>)[filho];
  return (Array.isArray(v) ? v : v ? [v] : []) as T[];
};
const num = (v: unknown): number | null => {
  if (v == null || v === "") return null;
  const n = Number(String(v).replace(",", "."));
  return Number.isFinite(n) ? n : null;
};
const int = (v: unknown) => { const n = num(v); return n == null ? null : Math.trunc(n); };
const txt = (v: unknown) => (v == null || v === "" ? null : String(v));
const bool = (v: unknown) => (v == null || v === "" ? null : /^true$/i.test(String(v)));
// yyyyMMdd → YYYY-MM-DD
const dia = (v: unknown) => { const s = String(v ?? "").replace(/\D/g, ""); return s.length >= 8 ? `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)}` : null; };
// yyyyMMddHHmmss → "YYYY-MM-DD HH:MM:SS"
const dataHora = (v: unknown) => {
  const s = String(v ?? "").replace(/\D/g, "");
  if (s.length < 14) return dia(s);
  return `${s.slice(0, 4)}-${s.slice(4, 6)}-${s.slice(6, 8)} ${s.slice(8, 10)}:${s.slice(10, 12)}:${s.slice(12, 14)}`;
};

// Normaliza chaves camelCase (JSON) p/ PascalCase (XML) — o parser trabalha num formato só.
function pascal(o: unknown): unknown {
  if (Array.isArray(o)) return o.map(pascal);
  if (!o || typeof o !== "object") return o;
  const r: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(o as Record<string, unknown>)) {
    const P = k.charAt(0).toUpperCase() + k.slice(1);
    r[P] = LISTAS.has(P) && !Array.isArray(v) && v != null ? [pascal(v)] : pascal(v);
  }
  return r;
}

export type ArquivoStone = {
  header: Record<string, unknown>;
  trailer: Record<string, unknown>;
  dataReferencia: string | null;
  transacoes: Record<string, unknown>[];
  liquidacoes: Record<string, unknown>[];
  eventos: Record<string, unknown>[];
  pagamentos: Record<string, unknown>[];
};

export function parsearExtrato(conteudo: string): ArquivoStone {
  const t = conteudo.replace(/^﻿/, "").trim();
  let raiz: Record<string, unknown>;
  if (t.startsWith("{")) {
    const j = JSON.parse(t);
    raiz = pascal(j.conciliation || j.Conciliation || j) as Record<string, unknown>;
  } else {
    const x = parser.parse(t);
    raiz = (x.Conciliation || x.conciliation) as Record<string, unknown>;
  }
  if (!raiz || typeof raiz !== "object") throw new ErroStone("Arquivo não parece um extrato de conciliação da Stone.", 400);
  const header = (raiz.Header || {}) as Record<string, unknown>;
  const trailer = (raiz.Trailer || {}) as Record<string, unknown>;

  const transacoes = lista(raiz.FinancialTransactions, "Transaction").map((tx) => {
    const ev = (tx.Events || {}) as Record<string, unknown>;
    const parcelas = lista(tx.Installments, "Installment").map(p => ({
      parcela: int(p.InstallmentNumber), bruto: num(p.GrossAmount), liquido: num(p.NetAmount),
      taxa: num(p.MdrAmount) ?? num(p.SaleFee), previsao: dia(p.PrevisionPaymentDate),
      suspensa_chargeback: bool(p.SuspendedByChargeback),
    }));
    const cancels = lista(tx.Cancellations, "Cancellation").map(c => ({
      operacao: txt(c.OperationKey), data: dataHora(c.CancellationDateTime), valor: num(c.ReturnedAmount),
      parcela: int(c.InstallmentNumber), payment_id: txt(c.PaymentId),
    }));
    const brand = int(tx.BrandId), conta = int(tx.AccountType), parc = int(tx.InstallmentType);
    const soma = (k: "liquido" | "taxa") => {
      const vs = parcelas.map(p => p[k]).filter((v): v is number => v != null);
      return vs.length ? vs.reduce((a, b) => a + b, 0) : null;
    };
    const authUtc = dataHora(tx.AuthorizationDateTime);
    return {
      acquirer_transaction_key: txt(tx.AcquirerTransactionKey) || "",
      initiator_transaction_key: txt(tx.InitiatorTransactionKey),
      autorizacao: txt(tx.IssuerAuthorizationCode),
      data_autorizacao: authUtc ? `${authUtc.replace(" ", "T")}Z` : null,
      data_captura: dataHora(tx.CaptureLocalDateTime),
      capturada: (int(ev.Captures) || 0) > 0,
      cancelada: (int(ev.Cancellations) || 0) > 0 || cancels.length > 0,
      bandeira_id: brand, bandeira: bandeiraNome(brand),
      tipo_conta: conta, modalidade: conta == null ? null : TIPOS_CONTA[conta] || `Tipo ${conta}`,
      tipo_parcelamento: parc, parcelamento: parc == null ? null : TIPOS_PARCELAMENTO[parc] || `Tipo ${parc}`,
      parcelas: int(tx.NumberOfInstallments),
      valor_autorizado: num(tx.AuthorizedAmount), valor_capturado: num(tx.CapturedAmount),
      valor_cancelado: num(tx.CanceledAmount),
      valor_liquido: soma("liquido"), valor_taxa: soma("taxa"),
      cartao: txt(tx.CardNumber), internacional: bool(tx.International),
      poi_type: txt((tx.Poi as Record<string, unknown> | undefined)?.PoiType),
      entry_mode: int(tx.EntryMode), fee_type: int(tx.FeeType),
      external_order_id: txt(tx.ExternalOrderId),
      eventos: ev, parcelas_det: parcelas, cancelamentos: cancels.length ? cancels : null,
    };
  }).filter(t => t.acquirer_transaction_key);

  const liquidacoes = lista(raiz.FinancialTransactionsAccounts, "Transaction").flatMap((tx) =>
    lista(tx.Installments, "Installment").map(p => ({
      acquirer_transaction_key: txt(tx.AcquirerTransactionKey) || "",
      data_captura: dataHora(tx.CaptureLocalDateTime),
      parcela: int(p.InstallmentNumber), valor_bruto: num(p.GrossAmount), valor_liquido: num(p.NetAmount),
      data_pagamento: dia(p.PaymentDate), data_pagamento_original: dia(p.OriginalPaymentDate),
      payment_id: txt(p.PaymentId), wallet_type_id: int(p.WalletTypeId), wallet_nature_id: int(p.WalletNatureId),
      chargeback: p.Chargebacks || p.Chargeback || null,
    }))).filter(l => l.acquirer_transaction_key);

  const evento = (secao: "previsto" | "liquidado") => (e: Record<string, unknown>) => {
    const tipo = int(e.Type);
    return {
      secao, event_id: txt(e.EventId), tipo, tipo_nome: tipo == null ? null : TIPOS_EVENTO[tipo] || `Tipo ${tipo}`,
      descricao: txt(e.Description), valor: num(e.Amount),
      data_prevista: dia(e.PrevisionPaymentDate), data_pagamento: dia(e.PaymentDate), payment_id: txt(e.PaymentId),
    };
  };
  const eventos = [
    ...lista(raiz.FinancialEvents, "Event").map(evento("previsto")),
    ...lista(raiz.FinancialEventAccounts, "Event").map(evento("liquidado")),
  ];

  const pagamentos = lista(raiz.Payments, "Payment").map((p) => {
    const w = int(p.WalletTypeId);
    const fb = (p.FavoredBankAccount || {}) as Record<string, unknown>;
    return {
      payment_id: txt(p.Id), wallet_type_id: w, wallet: w == null ? null : WALLETS[w] || `Carteira ${w}`,
      valor: num(p.TotalAmount), saldo_negativo: num(p.LastNegativeAmount),
      banco: txt(fb.BankCode), agencia: txt(fb.BankBranch), conta: txt(fb.BankAccountNumber),
    };
  });

  return { header, trailer, dataReferencia: dia(header.ReferenceDate), transacoes, liquidacoes, eventos, pagamentos };
}

// Grava (substitui) o conteúdo de um arquivo. Idempotente por (identificador, dia).
export async function gravarArquivo(
  sb: SupabaseClient,
  args: { estabelecimentoId: string | null; identificador: string; data: string; layout: string; origem: "api" | "upload"; usuarioId: string | null; arq: ArquivoStone },
) {
  const { estabelecimentoId, identificador, data, layout, origem, usuarioId, arq } = args;
  const capt = arq.transacoes.filter(t => t.capturada);
  const r2 = (v: number) => Math.round(v * 100) / 100;
  const { data: linha, error } = await sb.from("stone_arquivos").upsert({
    estabelecimento_id: estabelecimentoId, identificador, data_referencia: data, layout, origem,
    status: arq.transacoes.length || arq.liquidacoes.length || arq.pagamentos.length || arq.eventos.length ? "ok" : "vazio",
    http_status: 200, erro: null,
    qtd_transacoes: arq.transacoes.length, qtd_capturas: capt.length,
    qtd_cancelamentos: arq.transacoes.filter(t => t.cancelada).length,
    total_capturado: r2(capt.reduce((a, t) => a + (Number(t.valor_capturado) || 0), 0)),
    total_liquido_previsto: r2(capt.reduce((a, t) => a + (Number(t.valor_liquido) || 0), 0)),
    total_pago: r2(arq.pagamentos.reduce((a, p) => a + (Number(p.valor) || 0), 0)),
    header: arq.header, trailer: arq.trailer, baixado_em: new Date().toISOString(), baixado_por: usuarioId,
  }, { onConflict: "identificador,data_referencia" }).select("id").single();
  if (error) throw new Error("Falha ao gravar o arquivo: " + error.message);
  const arquivoId = linha.id as string;

  const base = { arquivo_id: arquivoId, estabelecimento_id: estabelecimentoId, identificador, data_referencia: data };
  for (const tabela of ["stone_transacoes", "stone_liquidacoes", "stone_eventos", "stone_pagamentos"]) {
    const { error: e } = await sb.from(tabela).delete().eq("arquivo_id", arquivoId);
    if (e) throw new Error(`Falha ao limpar ${tabela}: ${e.message}`);
  }
  const inserir = async (tabela: string, linhas: Record<string, unknown>[]) => {
    for (let i = 0; i < linhas.length; i += 500) {
      const { error: e } = await sb.from(tabela).insert(linhas.slice(i, i + 500).map(l => ({ ...base, ...l })));
      if (e) throw new Error(`Falha ao gravar ${tabela}: ${e.message}`);
    }
  };
  await inserir("stone_transacoes", arq.transacoes);
  await inserir("stone_liquidacoes", arq.liquidacoes);
  await inserir("stone_eventos", arq.eventos);
  await inserir("stone_pagamentos", arq.pagamentos);
  return { arquivoId, transacoes: arq.transacoes.length, capturas: capt.length };
}
