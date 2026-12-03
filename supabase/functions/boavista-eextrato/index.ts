// boavista-eextrato
// ============================================================
// Proxy da API Boa Vista e-extrato (Manual de Integração Web Services v9.3.2)
// para o Diagnóstico de cartões (BPO › Conciliação de caixas › Diagnosticar ›
// API Boa Vista). As credenciais (chaveAcesso / chaveSecreta) ficam em
// `boavista_eextrato_config` e só são lidas aqui, via service_role — o
// navegador nunca as recebe.
//
// Autorização: só ADMIN (JWT do app com cci_tipo = 'admin', assinatura
// conferida com APP_JWT_SECRET).
//
// Body: { acao, rede: { tipo: 'webposto'|'autosystem', id }, ... }
//   acao = 'salvar'    → { chave_acesso?, chave_secreta?, url_base?, lojas?, ativo? }
//                        (chave em branco = mantém a atual)
//   acao = 'excluir'
//   acao = 'testar'    → { data? }  (consulta retorno/v9/venda de 1 dia, página 1)
//   acao = 'consultar' → { servico, data_de, data_ate, tipo_data?, codigo_loja?,
//                          status_conciliacao?, max_paginas? }
//        servico: venda | vendaDetalhada | pagamento | ajuste | recebivel
//        tipo_data: 'venda' (default) | 'pagamento'  (recebivel é sempre pagamento)
// ============================================================
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { verificarAccessToken, CORS, json } from "../_shared/auth-jwt.ts";

const URL_PADRAO = "https://integracao.eextrato.com.br/conciliador/rest";
const URL_OK = /^https:\/\/([a-z0-9-]+\.)*eextrato\.com\.br(\/|$)/;
const SERVICOS = new Set(["venda", "vendaDetalhada", "pagamento", "ajuste", "recebivel"]);
const DATA_OK = /^\d{4}-\d{2}-\d{2}$/;
const MAX_PAGINAS_TETO = 300;
const TIMEOUT_MS = 60_000;

function xmlEsc(v: unknown): string {
  return String(v ?? "")
    .replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;").replace(/'/g, "&apos;");
}
function tag(nome: string, v: unknown): string {
  return v == null || v === "" ? "" : `<${nome}>${xmlEsc(v)}</${nome}>`;
}

// Monta o <Filtro> do retorno (seção 5 do manual).
function montarFiltro(f: Record<string, unknown>): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Filtro>${
    tag("dataVendaInicio", f.dataVendaInicio) +
    tag("dataVendaFim", f.dataVendaFim) +
    tag("dataPagamentoInicio", f.dataPagamentoInicio) +
    tag("dataPagamentoFim", f.dataPagamentoFim) +
    tag("pagina", f.pagina) +
    tag("statusConciliacao", f.statusConciliacao) +
    tag("codigoLoja", f.codigoLoja)
  }</Filtro>`;
}

// A resposta JSON embrulha a lista em { vendas: { vendasV9: [...] } },
// { pagamentos: { pagamentosV9 } }, { ajustes: { ajustesV9 } },
// { "recebiveis ": { recebivelV9 } } (sim, com espaço no manual). Pega a 1ª
// lista que achar, sem depender do nome exato.
function extrairLista(resp: Record<string, unknown>): unknown[] {
  for (const [k, v] of Object.entries(resp || {})) {
    if (["paginaAtual", "totalPaginas", "rejeitado", "erro"].includes(k)) continue;
    if (Array.isArray(v)) return v;
    if (v && typeof v === "object") {
      for (const vv of Object.values(v as Record<string, unknown>)) if (Array.isArray(vv)) return vv;
    }
  }
  return [];
}

type Cred = { chave_acesso: string; chave_secreta: string; url_base: string };

async function chamarRetorno(cred: Cred, servico: string, filtro: Record<string, unknown>) {
  const url = `${cred.url_base.replace(/\/+$/, "")}/retorno/v9/${servico}`;
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), TIMEOUT_MS);
  let res: Response;
  try {
    res = await fetch(url, {
      method: "POST",
      headers: {
        chaveAcesso: cred.chave_acesso,
        chaveSecreta: cred.chave_secreta,
        "Content-Type": "application/xml",
        Accept: "application/json",
      },
      body: montarFiltro(filtro),
      signal: ctrl.signal,
    });
  } catch (e) {
    throw new Error(ctrl.signal.aborted ? "Tempo esgotado ao chamar a Boa Vista." : `Falha de rede ao chamar a Boa Vista: ${(e as Error).message}`);
  } finally { clearTimeout(t); }

  const texto = await res.text();
  let corpo: Record<string, unknown> | null = null;
  try { corpo = JSON.parse(texto); } catch { /* não-JSON (XML de erro, HTML…) */ }
  if (!res.ok || !corpo) {
    const trecho = texto.replace(/\s+/g, " ").slice(0, 400);
    const msg = res.status === 401 || res.status === 403
      ? "Credenciais recusadas pela Boa Vista (chave de acesso/secreta)."
      : `Boa Vista respondeu HTTP ${res.status}.`;
    return { ok: false, status: res.status, erro: `${msg} ${trecho}`.trim(), itens: [], totalPaginas: 0 };
  }
  const erro = corpo.erro as Record<string, unknown> | undefined;
  if (corpo.rejeitado === true || erro?.status === "ERRO") {
    return { ok: false, status: res.status, erro: String(erro?.descricao || "Requisição rejeitada pela Boa Vista."), itens: [], totalPaginas: 0 };
  }
  return {
    ok: true, status: res.status, erro: null,
    itens: extrairLista(corpo),
    totalPaginas: Number(corpo.totalPaginas) || 0,
  };
}

function redeCols(rede: { tipo?: string; id?: string }) {
  if (!rede?.id || !/^[0-9a-f-]{36}$/i.test(rede.id)) return null;
  if (rede.tipo === "webposto") return { col: "chave_api_id", id: rede.id };
  if (rede.tipo === "autosystem") return { col: "as_rede_id", id: rede.id };
  return null;
}

function ontem(): string {
  const d = new Date(Date.now() - 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ error: "Método não permitido." }, 405);

  // Só admin.
  const token = (req.headers.get("Authorization") || "").replace(/^Bearer\s+/i, "").trim();
  let claims: Record<string, unknown> | null = null;
  try { claims = token ? await verificarAccessToken(token) : null; } catch { claims = null; }
  if (claims?.cci_tipo !== "admin") return json({ error: "Não autorizado." }, 403);

  const body = await req.json().catch(() => ({}));
  const { acao } = body || {};
  const rc = redeCols(body?.rede);
  if (!rc) return json({ error: "Rede inválida." }, 400);

  const supabase = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  const { data: atual, error: errSel } = await supabase
    .from("boavista_eextrato_config")
    .select("id, chave_acesso, chave_secreta, url_base, lojas, ativo")
    .eq(rc.col, rc.id)
    .maybeSingle();
  if (errSel) return json({ error: "Falha ao ler a configuração.", detail: errSel.message }, 500);

  try {
    // ── salvar ───────────────────────────────────────────────
    if (acao === "salvar") {
      const url = String(body.url_base || atual?.url_base || URL_PADRAO).trim();
      if (!URL_OK.test(url)) return json({ error: "URL base precisa ser do domínio eextrato.com.br (https)." }, 400);
      const lojas = body.lojas && typeof body.lojas === "object" && !Array.isArray(body.lojas)
        ? Object.fromEntries(Object.entries(body.lojas)
            .filter(([k, v]) => /^[0-9a-f-]{36}$/i.test(k) && String(v ?? "").trim() !== "")
            .map(([k, v]) => [k, String(v).trim().slice(0, 40)]))
        : (atual?.lojas ?? {});
      const reg: Record<string, unknown> = {
        [rc.col]: rc.id,
        url_base: url,
        lojas,
        ativo: body.ativo === undefined ? (atual?.ativo ?? true) : !!body.ativo,
        atualizado_em: new Date().toISOString(),
        atualizado_por: claims?.cci_usuario_id ?? null,
      };
      const ca = String(body.chave_acesso ?? "").trim();
      const cs = String(body.chave_secreta ?? "").trim();
      if (ca) reg.chave_acesso = ca;
      if (cs) reg.chave_secreta = cs;
      const q = atual
        ? supabase.from("boavista_eextrato_config").update(reg).eq("id", atual.id)
        : supabase.from("boavista_eextrato_config").insert(reg);
      const { error } = await q;
      if (error) return json({ error: "Falha ao salvar.", detail: error.message }, 500);
      return json({ ok: true });
    }

    // ── excluir ──────────────────────────────────────────────
    if (acao === "excluir") {
      if (atual) {
        const { error } = await supabase.from("boavista_eextrato_config").delete().eq("id", atual.id);
        if (error) return json({ error: "Falha ao excluir.", detail: error.message }, 500);
      }
      return json({ ok: true });
    }

    if (!atual?.chave_acesso || !atual?.chave_secreta) {
      return json({ error: "Credenciais da Boa Vista não configuradas para esta rede." }, 400);
    }
    const cred: Cred = { chave_acesso: atual.chave_acesso, chave_secreta: atual.chave_secreta, url_base: atual.url_base || URL_PADRAO };
    if (!URL_OK.test(cred.url_base)) return json({ error: "URL base inválida na configuração." }, 400);

    // ── testar ───────────────────────────────────────────────
    if (acao === "testar") {
      const data = DATA_OK.test(String(body.data || "")) ? String(body.data) : ontem();
      const r = await chamarRetorno(cred, "venda", { dataVendaInicio: data, dataVendaFim: data, pagina: 1 });
      const msg = r.ok
        ? `OK — ${r.itens.length} venda(s) na 1ª página de ${data} (${r.totalPaginas} página(s)).`
        : r.erro;
      await supabase.from("boavista_eextrato_config").update({
        ultimo_teste_em: new Date().toISOString(), ultimo_teste_ok: r.ok, ultimo_teste_msg: String(msg).slice(0, 500),
      }).eq("id", atual.id);
      return json({ ok: r.ok, mensagem: msg, data, totalPaginas: r.totalPaginas, amostra: r.itens.slice(0, 5) });
    }

    // ── consultar ────────────────────────────────────────────
    if (acao === "consultar") {
      const servico = String(body.servico || "venda");
      if (!SERVICOS.has(servico)) return json({ error: "Serviço inválido." }, 400);
      const de = String(body.data_de || ""), ate = String(body.data_ate || "");
      if (!DATA_OK.test(de) || !DATA_OK.test(ate) || de > ate) return json({ error: "Período inválido." }, 400);
      const porPagamento = servico === "recebivel" || body.tipo_data === "pagamento";
      const filtroBase: Record<string, unknown> = porPagamento
        ? { dataPagamentoInicio: de, dataPagamentoFim: ate }
        : { dataVendaInicio: de, dataVendaFim: ate };
      const loja = String(body.codigo_loja ?? "").trim();
      if (loja) filtroBase.codigoLoja = loja.slice(0, 40);
      if (body.status_conciliacao === 1 || body.status_conciliacao === 2) filtroBase.statusConciliacao = body.status_conciliacao;
      const maxPag = Math.min(Math.max(Number(body.max_paginas) || 100, 1), MAX_PAGINAS_TETO);

      const itens: unknown[] = [];
      let pagina = 1, totalPaginas = 1;
      while (pagina <= totalPaginas && pagina <= maxPag) {
        const r = await chamarRetorno(cred, servico, { ...filtroBase, pagina });
        if (!r.ok) {
          // "Nenhum registro" às vezes volta como rejeitado — trata como lista vazia na 1ª página.
          if (pagina === 1 && /nenhum|nao encontrad|não encontrad/i.test(String(r.erro))) break;
          return json({ error: r.erro, pagina }, 502);
        }
        itens.push(...r.itens);
        totalPaginas = r.totalPaginas || pagina;
        pagina++;
      }
      return json({ ok: true, servico, itens, totalPaginas, paginasLidas: pagina - 1, truncado: totalPaginas > maxPag });
    }

    return json({ error: "Ação inválida." }, 400);
  } catch (e) {
    return json({ error: (e as Error).message || "Erro inesperado." }, 500);
  }
});
