// ============================================================
// Edge Function: nfse-sync
//
// NFS-e de serviços (Contas a pagar › aba "Serviços", migration 266).
//
//   acao 'sincronizar' (padrão)  { chave_api_id | as_rede_id }
//     Para cada empresa ativa da rede com CNPJ: pega o certificado A1 da raiz
//     (nf_certificado / Vault), lê a Distribuição do ADN a partir do último NSU
//     (cnpjConsulta = CNPJ da empresa), grava as notas em nfse_documento e os
//     eventos em nfse_evento (cancelamento/substituição mudam a situação) e
//     guarda o NSU em nfse_sync_empresa. Trava por empresa.
//     Abrir o .pfx gasta quase toda a CPU de uma execução (com 4 certificados a
//     Edge caía em WORKER_RESOURCE_LIMIT, sempre no mesmo ponto). Por isso, rede
//     com mais de um certificado é DIVIDIDA: esta função chama a si mesma uma vez
//     por raiz de CNPJ ({ raiz }), com a mesma sessão de quem pediu.
//   acao 'pdf'  { id }  → { pdf_b64 } DANFSe da nota pela NFS-e Nacional.
//
// Quem chama: pg_cron (service_role), admin, ou usuário cliente DA REDE com a
// permissão 'bpo_contas_pagar' (no PDF, também com acesso à empresa da nota).
//
// Cada uso do certificado vai para nf_certificado_uso (migration 267): um
// registro por empresa sincronizada, por PDF e por diagnóstico.
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ehServidorOuAdmin } from '../_shared/autorizar-servidor.ts';
import { claimsVerificados } from '../_shared/auth-jwt.ts';
import {
  ErroSefaz, credencialDoCnpj, soDigitos, registrarUsoCertificado, quemDaSessao, type Credencial, type QuemUsa,
} from '../_shared/sefaz.ts';
import { distribuicao, danfse, getAdnCru, type DocAdn } from '../_shared/nfse.ts';
import { lerNfse, lerEvento, papelDaEmpresa } from '../_shared/nfseXml.js';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), { status, headers: { ...corsHeaders, 'Content-Type': 'application/json' } });
}

class ErroHttp extends Error {
  constructor(public status: number, msg: string) { super(msg); }
}

const ORCAMENTO_MS = 110_000;     // tempo total da execução (a Edge corta em ~150s)
const MAX_CHAMADAS_EMPRESA = 60;   // passos de distribuição por empresa por execução
const PAUSA_MS = 1000;             // entre chamadas ao ADN (derruba a conexão se apertar)
const TRAVA_MIN = 10;
const RAIZES_AO_MESMO_TEMPO = 3;   // execuções paralelas quando a rede tem vários certificados
const SOBRA_MIN_MS = 15_000;       // não começa outra raiz com menos tempo que isso
const PERMISSAO = 'bpo_contas_pagar';

const dormir = (ms: number) => new Promise((r) => setTimeout(r, ms));
const dataISO = (v: unknown) => { const s = String(v || ''); return /^\d{4}-\d{2}-\d{2}/.test(s) ? s.slice(0, 10) : null; };
const dataHora = (v: unknown) => { const d = v ? new Date(String(v)) : null; return d && !isNaN(d.getTime()) ? d.toISOString() : null; };

// ─── Autorização ────────────────────────────────────────────────────────────
async function autorizarRede(req: Request, chaveApiId: string | null, asRedeId: string | null, clienteId: string | null = null) {
  if (await ehServidorOuAdmin(req)) return;
  const c = await claimsVerificados(req);
  if (c?.cci_tipo !== 'cliente') throw new ErroHttp(401, 'Sessão inválida. Entre de novo.');
  const perms: string[] = Array.isArray(c.cci_permissoes) ? c.cci_permissoes : [];
  if (!perms.includes(PERMISSAO)) throw new ErroHttp(403, 'Sem permissão para Contas a pagar.');
  const daRede = chaveApiId ? String(c.chave_api_id || '') === chaveApiId : !!asRedeId && String(c.as_rede_id || '') === asRedeId;
  if (!daRede) throw new ErroHttp(403, 'Rede não autorizada para este usuário.');
  if (clienteId && Array.isArray(c.empresas_permitidas) && c.empresas_permitidas.length && !c.empresas_permitidas.includes(clienteId)) {
    throw new ErroHttp(403, 'Empresa não autorizada para este usuário.');
  }
}

// ─── Uma empresa ────────────────────────────────────────────────────────────
interface Empresa { id: string; nome: string; cnpj: string }

async function travar(supabase: any, clienteId: string) {
  await supabase.from('nfse_sync_empresa').upsert({ cliente_id: clienteId }, { onConflict: 'cliente_id', ignoreDuplicates: true });
  const agora = new Date();
  const { data } = await supabase.from('nfse_sync_empresa')
    .update({ em_andamento_desde: agora.toISOString() })
    .eq('cliente_id', clienteId)
    .or(`em_andamento_desde.is.null,em_andamento_desde.lt.${new Date(agora.getTime() - TRAVA_MIN * 60_000).toISOString()}`)
    .select('ultimo_nsu');
  return data?.length ? Number(data[0].ultimo_nsu) || 0 : null;
}

async function gravarDocs(supabase: any, emp: Empresa, docs: DocAdn[]) {
  const notas: any[] = [];
  const eventos: any[] = [];
  let ignorados = 0;
  for (const d of docs) {
    const ev = lerEvento(d.xml);
    if (ev) {
      eventos.push({ cliente_id: emp.id, chave: ev.chave, tipo_evento: ev.tipo, nsu: d.nsu || null, data_evento: dataHora(ev.data), xml: d.xml });
      continue;
    }
    const n = lerNfse(d.xml);
    const papel = n ? papelDaEmpresa(n, emp.cnpj) : null;
    const chave = n?.chave || d.chave;
    if (!n || !papel || !chave) { ignorados++; continue; }
    notas.push({
      cliente_id: emp.id, chave, nsu: d.nsu || null, papel,
      numero: n.numero, data_emissao: dataHora(n.dataEmissao), data_competencia: dataISO(n.dataCompetencia),
      prestador_cnpj: n.prestador.doc, prestador_nome: n.prestador.nome,
      tomador_doc: n.tomador.doc, tomador_nome: n.tomador.nome,
      municipio: n.municipio, codigo_servico: n.codigoServico, descricao_servico: n.descricaoServico,
      valor_servico: n.valorServico, valor_liquido: n.valorLiquido, valor_iss: n.valorIss,
      iss_retido: n.issRetido, valor_retencoes: n.valorRetencoes,
      xml: d.xml, atualizado_em: new Date().toISOString(),
    });
  }

  let novas = 0;
  if (notas.length) {
    const chaves = notas.map((x) => x.chave);
    const { data: existentes, error: e1 } = await supabase.from('nfse_documento').select('chave').eq('cliente_id', emp.id).in('chave', chaves);
    if (e1) throw new Error('Ler notas: ' + e1.message);
    const ja = new Set((existentes || []).map((x: any) => x.chave));
    novas = new Set(chaves.filter((k) => !ja.has(k))).size;
    // sem "situacao" no payload: reenviar a nota não desfaz um cancelamento
    const { error } = await supabase.from('nfse_documento').upsert(notas, { onConflict: 'cliente_id,chave' });
    if (error) throw new Error('Gravar notas: ' + error.message);
  }
  if (eventos.length) {
    const { error } = await supabase.from('nfse_evento').upsert(eventos, { onConflict: 'cliente_id,chave,tipo_evento' });
    if (error) throw new Error('Gravar eventos: ' + error.message);
  }

  // Situação pelos eventos (os de agora e os que chegaram antes da nota)
  const tocadas = [...new Set([...notas.map((x) => x.chave), ...eventos.map((x) => x.chave)])];
  if (tocadas.length) {
    const { data: evs, error } = await supabase.from('nfse_evento').select('chave, tipo_evento, data_evento')
      .eq('cliente_id', emp.id).in('chave', tocadas);
    if (error) throw new Error('Ler eventos: ' + error.message);
    for (const ev of evs || []) {
      const situacao = ({ '101101': 'cancelada', '305101': 'cancelada', '105102': 'substituida' } as Record<string, string>)[ev.tipo_evento];
      if (!situacao) continue;
      await supabase.from('nfse_documento').update({ situacao, situacao_em: ev.data_evento || new Date().toISOString() })
        .eq('cliente_id', emp.id).eq('chave', ev.chave);
    }
  }
  return { novas, notas: notas.length, eventos: eventos.length, ignorados };
}

async function sincronizarEmpresa(supabase: any, emp: Empresa, cred: Credencial, prazo: number, quem: QuemUsa) {
  const inicial = await travar(supabase, emp.id);
  if (inicial === null) return { ok: false, novas: 0, mensagem: 'Já existe uma sincronização desta empresa em andamento.' };

  // NSU exclusive: pede sempre o último recebido (0 = desde o início)
  let ultimo = inicial;
  let novas = 0, notas = 0, eventos = 0, chamadas = 0;
  let ok = true, mensagem = '';
  try {
    while (chamadas < MAX_CHAMADAS_EMPRESA && Date.now() < prazo) {
      chamadas++;
      const r = await distribuicao(cred, ultimo, emp.cnpj);
      if (r.fim) break;
      const g = await gravarDocs(supabase, emp, r.docs);
      novas += g.novas; notas += g.notas; eventos += g.eventos;
      const maior = Math.max(...r.docs.map((d) => d.nsu || 0));
      if (maior <= ultimo) break; // sem avanço (não deveria acontecer)
      ultimo = maior;
      await supabase.from('nfse_sync_empresa').update({ ultimo_nsu: ultimo }).eq('cliente_id', emp.id);
      await dormir(PAUSA_MS);
    }
    mensagem = `${novas} nova(s)` + (notas - novas > 0 ? `, ${notas - novas} atualizada(s)` : '') + (eventos ? `, ${eventos} evento(s)` : '')
      + (chamadas >= MAX_CHAMADAS_EMPRESA || Date.now() >= prazo ? ' — continua na próxima sincronização' : '');
  } catch (e) {
    ok = false;
    mensagem = (e as Error).message || String(e);
    console.error(`[nfse-sync] ${emp.nome}:`, mensagem);
  }
  await registrarUsoCertificado(supabase, {
    cnpj: emp.cnpj, finalidade: 'nfse_distribuicao', resultado: ok ? 'ok' : 'erro', quem,
    automatico: quem.tipo === 'sistema', clienteId: emp.id,
    detalhe: `${chamadas} consulta(s) ao ADN · ${mensagem}`,
  });
  await supabase.from('nfse_sync_empresa').update({
    ultimo_nsu: ultimo, em_andamento_desde: null, ultimo_sync_em: new Date().toISOString(),
    ultimo_ok: ok, mensagem: mensagem.slice(0, 500), novas, atualizado_em: new Date().toISOString(),
  }).eq('cliente_id', emp.id);
  return { ok, novas, mensagem };
}

// ─── Rede com vários certificados: uma execução por raiz ────────────────────
const raizDe = (e: Empresa) => e.cnpj.slice(0, 8);

async function semCertificado(supabase: any, emp: Empresa) {
  const mensagem = `Sem certificado digital A1 da raiz ${raizDe(emp)}. Envie em Cadastros › Clientes › Editar rede › Certificados A1.`;
  const agora = new Date().toISOString();
  await supabase.from('nfse_sync_empresa').upsert({ cliente_id: emp.id, ultimo_ok: false, mensagem, ultimo_sync_em: agora, atualizado_em: agora }, { onConflict: 'cliente_id' });
  return { cliente_id: emp.id, nome: emp.nome, ok: false, novas: 0, mensagem };
}

async function sincronizarRaiz(supabase: any, req: Request, url: string, rede: Record<string, unknown>, raiz: string, empresas: Empresa[], prazo: number) {
  const falha = (mensagem: string) => empresas.map((e) => ({ cliente_id: e.id, nome: e.nome, ok: false, novas: 0, mensagem }));
  let motivo = '';
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Authorization: req.headers.get('Authorization') || '', apikey: req.headers.get('apikey') || '' },
      body: JSON.stringify({ ...rede, raiz, orcamento_ms: prazo - Date.now() }),
    });
    const corpo = await r.json().catch(() => null);
    if (r.ok && Array.isArray(corpo?.empresas)) return corpo.empresas;
    motivo = `HTTP ${r.status} ${corpo?.error || corpo?.code || ''}`.trim();
    console.error(`[nfse-sync] raiz ${raiz}:`, motivo);
    // 546 = a execução filha foi encerrada pela plataforma: já não roda, então solta
    // a trava dela. O NSU é gravado a cada lote; a próxima continua de onde parou.
    if (r.status === 546) {
      const mensagem = 'A busca foi interrompida no meio e continua na próxima sincronização.';
      const agora = new Date().toISOString();
      await supabase.from('nfse_sync_empresa').update({ em_andamento_desde: null, ultimo_ok: false, mensagem, ultimo_sync_em: agora, atualizado_em: agora })
        .in('cliente_id', empresas.map((e) => e.id)).not('em_andamento_desde', 'is', null);
      return falha(mensagem);
    }
  } catch (e) {
    motivo = (e as Error).message;
    console.error(`[nfse-sync] raiz ${raiz}:`, motivo);
  }
  return falha(`Falha na busca (${motivo}). Tente de novo.`);
}

// ─── Handler ────────────────────────────────────────────────────────────────
serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  try {
    // ── PDF de uma nota
    if (body?.acao === 'pdf') {
      const { data: nota, error }: { data: any; error: any } = await supabase.from('nfse_documento')
        .select('id, chave, cliente_id, cliente:clientes(cnpj, chave_api_id, as_rede_id)').eq('id', String(body.id || '')).maybeSingle();
      if (error) throw new Error(error.message);
      if (!nota) throw new ErroHttp(404, 'Nota não encontrada.');
      await autorizarRede(req, nota.cliente?.chave_api_id || null, nota.cliente?.as_rede_id || null, nota.cliente_id);
      const cnpj = soDigitos(nota.cliente?.cnpj);
      const cred = cnpj.length === 14 ? await credencialDoCnpj(supabase, cnpj) : null;
      if (!cred) throw new ErroHttp(412, 'A CCI não tem o certificado digital desta empresa.');
      const uso = { cnpj, finalidade: 'nfse_pdf' as const, quem: await quemDaSessao(supabase, req), clienteId: nota.cliente_id, nfseId: nota.id, chave: nota.chave };
      try {
        const pdf_b64 = await danfse(cred, nota.chave);
        await registrarUsoCertificado(supabase, { ...uso, resultado: 'ok', detalhe: 'DANFSe baixado' });
        return json({ pdf_b64 });
      } catch (e) {
        await registrarUsoCertificado(supabase, { ...uso, resultado: 'erro', detalhe: (e as Error).message });
        throw e;
      }
    }

    // ── Diagnóstico da API (só CCI): variações de endereço + Swagger, com o A1 da empresa
    if (body?.acao === 'diagnostico') {
      if (!(await ehServidorOuAdmin(req))) throw new ErroHttp(403, 'Só a CCI.');
      const { data: cli } = await supabase.from('clientes').select('cnpj').eq('id', String(body.cliente_id || '')).maybeSingle();
      const cnpj = soDigitos(cli?.cnpj);
      const cred = cnpj.length === 14 ? await credencialDoCnpj(supabase, cnpj) : null;
      if (!cred) throw new ErroHttp(412, 'Sem certificado desta empresa.');
      const caminhos: string[] = Array.isArray(body.caminhos) && body.caminhos.length ? body.caminhos.map(String) : [
        '/contribuintes/DFe/1', '/contribuintes/DFe/0', '/contribuintes/DFe/1?lote=true', '/contribuintes/DFe/0?lote=true',
        `/contribuintes/DFe/1?cnpjConsulta=${cnpj}&lote=true`,
        '/contribuintes/docs/index.html', '/contribuintes/docs/v1/swagger.json', '/contribuintes/swagger/v1/swagger.json',
      ];
      const saida: any[] = [];
      for (const c of caminhos.slice(0, 12)) {
        if (!c.startsWith('/')) continue;
        try { saida.push(await getAdnCru(cred, c, /swagger|docs/.test(c) ? 60000 : 1500)); }
        catch (e) { saida.push({ caminho: c, erro: (e as Error).message }); }
      }
      await registrarUsoCertificado(supabase, {
        cnpj, finalidade: 'nfse_diagnostico', resultado: 'ok', quem: await quemDaSessao(supabase, req),
        clienteId: /^[0-9a-f-]{36}$/i.test(String(body.cliente_id || '')) ? String(body.cliente_id) : null, detalhe: `${saida.length} chamada(s) de diagnóstico ao ADN`,
      });
      return json({ cnpj_certificado: cred.cnpj, cnpj_empresa: cnpj, resultados: saida });
    }

    // ── Sincronizar a rede
    const chaveApiId: string | null = body?.chave_api_id || null;
    const asRedeId: string | null = body?.as_rede_id || null;
    if (!chaveApiId === !asRedeId) return json({ error: 'Informe chave_api_id OU as_rede_id' }, 400);
    await autorizarRede(req, chaveApiId, asRedeId);

    const { data: lista, error } = await supabase.from('clientes').select('id, nome, cnpj')
      .eq(chaveApiId ? 'chave_api_id' : 'as_rede_id', chaveApiId || asRedeId).eq('status', 'ativo');
    if (error) throw new Error(error.message);
    const soRaiz = body?.raiz ? soDigitos(body.raiz) : '';
    const empresas: Empresa[] = (lista || []).map((e: any) => ({ id: e.id, nome: e.nome, cnpj: soDigitos(e.cnpj) }))
      .filter((e: Empresa) => e.cnpj.length === 14 && (!soRaiz || raizDe(e) === soRaiz));
    if (!empresas.length) throw new ErroHttp(412, 'Nenhuma empresa ativa com CNPJ nesta rede.');

    const pedido = Number(body?.orcamento_ms);
    const prazo = Date.now() + (pedido > 0 ? Math.min(pedido, ORCAMENTO_MS) : ORCAMENTO_MS);

    if (!soRaiz) {
      const { data: certs, error: eCert } = await supabase.from('nf_certificado').select('raiz').in('raiz', [...new Set(empresas.map(raizDe))]);
      if (eCert) throw new Error(eCert.message);
      const comCert = new Set<string>((certs || []).map((c: any) => String(c.raiz)));
      if (comCert.size > 1) {
        const { data: syncs } = await supabase.from('nfse_sync_empresa').select('cliente_id, ultimo_ok, ultimo_sync_em').in('cliente_id', empresas.map((e) => e.id));
        const boa = new Map<string, string>((syncs || []).map((x: any) => [x.cliente_id, x.ultimo_ok ? String(x.ultimo_sync_em || '') : '']));
        // Quem está há mais tempo sem busca boa vai primeiro: se o tempo acabar, ninguém fica sempre no fim da fila
        const grupos = [...comCert].map((raiz) => {
          const doGrupo = empresas.filter((e) => raizDe(e) === raiz);
          return { raiz, lista: doGrupo, desde: doGrupo.map((e) => boa.get(e.id) || '').sort()[0] };
        }).sort((a, b) => a.desde.localeCompare(b.desde));
        const saida: any[] = [];
        for (const e of empresas) if (!comCert.has(raizDe(e))) saida.push(await semCertificado(supabase, e));
        const trabalhar = async () => {
          for (let g = grupos.shift(); g; g = grupos.shift()) {
            if (prazo - Date.now() < SOBRA_MIN_MS) {
              saida.push(...g.lista.map((e) => ({ cliente_id: e.id, nome: e.nome, ok: true, novas: 0, mensagem: 'Fica para a próxima sincronização (tempo esgotado).' })));
              continue;
            }
            saida.push(...await sincronizarRaiz(supabase, req, `${supaUrl}/functions/v1/nfse-sync`, { chave_api_id: chaveApiId, as_rede_id: asRedeId }, g.raiz, g.lista, prazo));
          }
        };
        await Promise.all(Array.from({ length: RAIZES_AO_MESMO_TEMPO }, trabalhar));
        return json({ novas: saida.reduce((x, r) => x + (r.novas || 0), 0), empresas: saida });
      }
    }

    const quem = await quemDaSessao(supabase, req);
    const credPorRaiz = new Map<string, Credencial | null>();
    const resultado: any[] = [];
    for (const emp of empresas) {
      const raiz = emp.cnpj.slice(0, 8);
      let cred = credPorRaiz.get(raiz);
      if (cred === undefined) {
        try { cred = await credencialDoCnpj(supabase, emp.cnpj); }
        catch (e) { cred = null; resultado.push({ cliente_id: emp.id, nome: emp.nome, ok: false, novas: 0, mensagem: (e as Error).message }); credPorRaiz.set(raiz, null); continue; }
        credPorRaiz.set(raiz, cred);
      }
      if (!cred) {
        resultado.push(await semCertificado(supabase, emp));
        continue;
      }
      if (Date.now() >= prazo) { resultado.push({ cliente_id: emp.id, nome: emp.nome, ok: true, novas: 0, mensagem: 'Fica para a próxima sincronização (tempo esgotado).' }); continue; }
      resultado.push({ cliente_id: emp.id, nome: emp.nome, ...(await sincronizarEmpresa(supabase, emp, cred, prazo, quem)) });
    }
    return json({ novas: resultado.reduce((s, r) => s + (r.novas || 0), 0), empresas: resultado });
  } catch (e) {
    const status = e instanceof ErroHttp || e instanceof ErroSefaz ? (e as any).status : 500;
    return json({ error: (e as Error).message || String(e) }, status);
  }
});
