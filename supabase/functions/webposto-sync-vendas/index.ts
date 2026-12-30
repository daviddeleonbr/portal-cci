// ============================================================
// Edge Function: webposto-sync-vendas
//
// Worker que sincroniza vendas da Quality API pro cache local
// (cci_webposto_venda + cci_webposto_venda_item) pra UMA empresa
// num intervalo [data_de, data_ate] — UM DIA POR VEZ (migration 258).
//
// Por dia: marca o dia 'incompleto' em cci_webposto_sync_dia → baixa VENDA e
// VENDA_ITEM só daquele dia → grava vendas → marca canceladas → grava itens →
// marca o dia 'ok'. Se o worker morrer no meio, o dia fica 'incompleto' e é
// refeito (verificação/reparo). Antes baixava 7 dias de uma vez e estourava a
// memória nas empresas grandes (546 WORKER_RESOURCE_LIMIT), deixando venda sem item.
//
// Retomada: o job guarda cursor_data (próximo dia). Passou do orçamento de tempo,
// o worker devolve o job para a fila e o tick (cci_webposto_sync_tick, pg_cron a
// cada minuto) o despacha de novo de onde parou. Erro da Quality: volta para a
// fila até 3 tentativas.
//
// Idempotente: UPSERT na PK composta. Captura cancelamentos: venda que estava no
// cache e sumiu da Quality no dia → cancelada='S' (com trava contra resposta vazia).
//
// Body esperado:
//   {
//     chave_api_id: uuid,
//     empresa_codigo: int,
//     data_de: 'YYYY-MM-DD',
//     data_ate: 'YYYY-MM-DD',
//     tipo: 'backfill_mensal' | 'cron_diario' | 'manual' | 'ad_hoc' | 'reparo',
//     job_id?: uuid,            // normal: o tick despacha o job já criado
//     disparado_por?: uuid
//   }
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ehServidorOuAdmin } from '../_shared/autorizar-servidor.ts';
import { fetchQuality, origemQuality, COLUNAS_QUALITY, type RedeQuality } from '../_shared/quality.ts';

origemQuality('webposto-sync-vendas');

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const LIMITE_PADRAO = 1500;
// Upsert em lotes pequenos: cada linha leva o `raw` jsonb inteiro; lotes de 500+
// já deram statement timeout.
const CHUNK = 200;
// Orçamento de tempo por execução: termina o dia corrente e, se passou disso,
// devolve o job à fila (o limite de parede da Edge Function é 150s).
const ORCAMENTO_MS = 90_000;
const MAX_TENTATIVAS = 3;
// Trava do sweep de canceladas: Quality devolver muito menos vendas do que o
// cache já tem no dia é suspeito (resposta parcial) — não marca nada.
const SWEEP_MIN_PROPORCAO = 0.5;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function proximoDia(iso: string): string {
  const d = new Date(iso + 'T00:00:00Z');
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

function diasEntre(de: string, ate: string): number {
  return Math.round((Date.parse(ate + 'T00:00:00Z') - Date.parse(de + 'T00:00:00Z')) / 86_400_000) + 1;
}

// Paginação da Quality (cursor `ultimoCodigo`), sequencial — um dia por vez já
// cabe em poucas páginas.
async function buscarDia(rede: RedeQuality, endpoint: string, dia: string, empresaCodigo: number): Promise<any[]> {
  let ultimoCodigo = 0;
  const all: any[] = [];
  while (true) {
    const qp = new URLSearchParams({
      limite: String(LIMITE_PADRAO), dataInicial: dia, dataFinal: dia, empresaCodigo: String(empresaCodigo),
    });
    if (ultimoCodigo > 0) qp.set('ultimoCodigo', String(ultimoCodigo));
    const res = await fetchQuality(rede, `${endpoint}?${qp}`);
    if (!res.ok) {
      const t = await res.text();
      throw new Error(`Quality ${endpoint} ${dia} ${res.status}: ${t.slice(0, 200)}`);
    }
    const data = await res.json();
    const resultados = (data?.resultados || []) as any[];
    for (const r of resultados) all.push(r);
    if (resultados.length < LIMITE_PADRAO || !data?.ultimoCodigo) break;
    ultimoCodigo = data.ultimoCodigo;
  }
  return all;
}

// Data do payload da Quality. O campo CANÔNICO para VENDA é `dataHora`; os
// outros são fallback caso a Quality mude o nome.
function extrairData(v: any): string | null {
  const raw = v?.dataHora || v?.dataVenda || v?.dataEmissao || v?.dataMovimento || v?.data;
  if (!raw) return null;
  return String(raw).slice(0, 10);
}

function num(v: any): number | null {
  if (v === undefined || v === null || v === '') return null;
  const n = Number(v);
  return Number.isFinite(n) ? n : null;
}

function linhaItem(chaveApiId: string, empresaCodigo: number, vc: number, it: any, idx: number, dataVenda: string | undefined, agora: string) {
  const seq = Number(it?.itemSequencia ?? it?.sequencia ?? (idx + 1));
  const dataIt = extrairData(it) || dataVenda;
  if (!seq || !dataIt) return null;
  return {
    chave_api_id: chaveApiId,
    empresa_codigo: empresaCodigo,
    venda_codigo: vc,
    item_sequencia: seq,
    produto_codigo: it?.produtoCodigo ?? null,
    data: dataIt,
    quantidade:      num(it?.quantidade),
    total_venda:     num(it?.totalVenda),
    total_custo:     num(it?.totalCusto),
    total_desconto:  num(it?.totalDesconto),
    total_acrescimo: num(it?.totalAcrescimo),
    icms_valor:      num(it?.icmsValor),
    valor_pis:       num(it?.valorPis),
    valor_cofins:    num(it?.valorCofins),
    valor_cbs:       num(it?.valorCbs),
    valor_ibs:       num(it?.valorIbs),
    raw: it,
    atualizada_em: agora,
  };
}

async function upsertLotes(supabase: any, tabela: string, linhas: any[], onConflict: string, rotulo: string) {
  for (let i = 0; i < linhas.length; i += CHUNK) {
    const { error } = await supabase.from(tabela).upsert(linhas.slice(i, i + CHUNK), { onConflict });
    if (error) throw new Error(`${rotulo} lote ${i}: ${error.message}`);
  }
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST')    return json({ error: 'Método não permitido' }, 405);
  // Só cron/servidor (service_role) ou admin logado.
  if (!(await ehServidorOuAdmin(req))) return json({ error: 'Não autorizado' }, 403);

  const inicio = Date.now();
  let body: any;
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }

  const chaveApiId    = body.chave_api_id;
  const empresaCodigo = Number(body.empresa_codigo);
  const dataDe        = body.data_de;
  const dataAte       = body.data_ate;
  const tipo          = body.tipo || 'ad_hoc';
  const disparadoPor  = body.disparado_por || null;
  let   jobId         = body.job_id || null;

  if (!chaveApiId || !empresaCodigo || !dataDe || !dataAte) {
    return json({ error: 'chave_api_id, empresa_codigo, data_de, data_ate são obrigatórios' }, 400);
  }

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  // ── 1) Config da chave_api (URL + chave)
  const { data: chave, error: errChave } = await supabase
    .from('chaves_api')
    .select(`${COLUNAS_QUALITY}, ativo`)
    .eq('id', chaveApiId)
    .single();
  if (errChave || !chave) return json({ error: 'chave_api não encontrada', detail: errChave?.message }, 404);

  // ── 2) Job: cria (chamada avulsa) ou retoma (despachado pelo tick)
  const agoraIso = () => new Date().toISOString();
  let job: any;
  if (!jobId) {
    const { data: novo, error: errJob } = await supabase
      .from('cci_webposto_sync_job')
      .insert({
        chave_api_id: chaveApiId, empresa_codigo: empresaCodigo,
        tipo, data_de: dataDe, data_ate: dataAte,
        status: 'rodando', iniciado_em: agoraIso(), ultimo_progresso_em: agoraIso(),
        disparado_por: disparadoPor,
      })
      .select('*').single();
    if (errJob) return json({ error: 'Falha ao criar job', detail: errJob.message }, 500);
    job = novo;
    jobId = novo.id;
  } else {
    const { data: existente, error: errJob } = await supabase
      .from('cci_webposto_sync_job').select('*').eq('id', jobId).single();
    if (errJob || !existente) return json({ error: 'Job não encontrado', detail: errJob?.message }, 404);
    // Cancelado/concluído enquanto estava na fila: não faz nada.
    if (existente.status === 'ok' || existente.status === 'erro') {
      return json({ ok: true, job_id: jobId, ignorado: `job já está em '${existente.status}'` });
    }
    job = existente;
  }

  const diaInicial = job.cursor_data || job.data_de || dataDe;
  const diaFinal   = job.data_ate || dataAte;
  const cont = {
    vendas: Number(job.vendas_inseridas) || 0,
    itens: Number(job.itens_inseridos) || 0,
    canceladas: Number(job.vendas_canceladas_marcadas) || 0,
    diasFeitos: Number(job.dias_feitos) || 0,
  };
  const avisos: string[] = [];
  let itensOrfaos = 0;

  await supabase.from('cci_webposto_sync_job').update({
    status: 'rodando',
    iniciado_em: job.iniciado_em || agoraIso(),
    ultimo_progresso_em: agoraIso(),
    dias_total: diasEntre(job.data_de || dataDe, diaFinal),
  }).eq('id', jobId);

  await supabase.from('cci_webposto_sync_config').upsert({
    chave_api_id: chaveApiId, empresa_codigo: empresaCodigo, status: 'em_progresso',
  }, { onConflict: 'chave_api_id,empresa_codigo' });

  let dia = diaInicial;
  // Itens cuja venda não veio no mesmo dia (a Quality às vezes devolve no dia
  // vizinho): ficam pendentes para o dia seguinte em vez de serem descartados.
  let pendentes: any[] = [];

  try {
    while (dia <= diaFinal) {
      const agora = agoraIso();

      // ── a) Dia em andamento: se o worker morrer daqui em diante, fica incompleto.
      {
        const { error } = await supabase.from('cci_webposto_sync_dia').upsert({
          chave_api_id: chaveApiId, empresa_codigo: empresaCodigo, data: dia,
          status: 'incompleto', job_id: jobId, atualizado_em: agora,
        }, { onConflict: 'chave_api_id,empresa_codigo,data' });
        if (error) throw new Error(`marcar dia ${dia}: ${error.message}`);
      }

      // ── b) Quality: só este dia
      const [vendasRaw, itensRaw] = await Promise.all([
        buscarDia(chave, 'VENDA',      dia, empresaCodigo),
        buscarDia(chave, 'VENDA_ITEM', dia, empresaCodigo),
      ]);

      // ── c) Vendas
      const rowsVenda: any[] = [];
      for (const v of vendasRaw) {
        const venda_codigo = Number(v?.vendaCodigo ?? v?.codigo);
        const data = extrairData(v);
        if (!venda_codigo || !data) continue;
        rowsVenda.push({
          chave_api_id: chaveApiId,
          empresa_codigo: empresaCodigo,
          venda_codigo,
          data,
          cancelada: String(v?.cancelada ?? 'N').toUpperCase().startsWith('S') ? 'S' : 'N',
          raw: v,
          atualizada_em: agora,
        });
      }
      await upsertLotes(supabase, 'cci_webposto_venda', rowsVenda,
        'chave_api_id,empresa_codigo,venda_codigo', `upsert venda ${dia}`);
      cont.vendas += rowsVenda.length;

      // ── d) Canceladas: vendas do cache neste dia que não vieram da Quality.
      const setQuality = new Set(rowsVenda.map(r => Number(r.venda_codigo)));
      const { data: locais, error: errLocal } = await supabase
        .from('cci_webposto_venda')
        .select('venda_codigo, cancelada')
        .eq('chave_api_id', chaveApiId)
        .eq('empresa_codigo', empresaCodigo)
        .eq('data', dia);
      if (errLocal) throw new Error(`select sweep ${dia}: ${errLocal.message}`);
      const sumiram = (locais || []).filter(v => !setQuality.has(Number(v.venda_codigo)) && v.cancelada !== 'S');
      const ativosLocais = (locais || []).filter(v => v.cancelada !== 'S').length;
      if (sumiram.length > 0) {
        if (setQuality.size === 0 || setQuality.size < ativosLocais * SWEEP_MIN_PROPORCAO) {
          avisos.push(`${dia}: Quality devolveu ${setQuality.size} vendas e o cache tem ${ativosLocais} — canceladas não marcadas`);
        } else {
          const codigos = sumiram.map(v => v.venda_codigo);
          for (let i = 0; i < codigos.length; i += CHUNK) {
            const { error } = await supabase.from('cci_webposto_venda')
              .update({ cancelada: 'S', atualizada_em: agora })
              .eq('chave_api_id', chaveApiId)
              .eq('empresa_codigo', empresaCodigo)
              .in('venda_codigo', codigos.slice(i, i + CHUNK));
            if (error) throw new Error(`sweep ${dia}: ${error.message}`);
          }
          cont.canceladas += codigos.length;
        }
      }

      // ── e) Itens: agrupa por venda. Órfão (venda não veio hoje) → procura a
      //    venda no cache; não achou → pendente para o dia seguinte.
      const dataVenda = new Map(rowsVenda.map(r => [Number(r.venda_codigo), r.data as string]));
      const porVenda = new Map<number, any[]>();
      const orfaosHoje: any[] = [];
      for (const it of [...pendentes, ...itensRaw]) {
        const vc = Number(it?.vendaCodigo);
        if (!vc) continue;
        if (dataVenda.has(vc)) {
          const arr = porVenda.get(vc) || [];
          arr.push(it);
          porVenda.set(vc, arr);
        } else {
          orfaosHoje.push(it);
        }
      }
      const pendentesAnteriores = new Set(pendentes);
      pendentes = [];
      if (orfaosHoje.length > 0) {
        const codigos = [...new Set(orfaosHoje.map(it => Number(it.vendaCodigo)))];
        for (let i = 0; i < codigos.length; i += CHUNK) {
          const { data: achadas, error } = await supabase.from('cci_webposto_venda')
            .select('venda_codigo, data')
            .eq('chave_api_id', chaveApiId)
            .eq('empresa_codigo', empresaCodigo)
            .in('venda_codigo', codigos.slice(i, i + CHUNK));
          if (error) throw new Error(`select órfãos ${dia}: ${error.message}`);
          (achadas || []).forEach(a => dataVenda.set(Number(a.venda_codigo), String(a.data)));
        }
        for (const it of orfaosHoje) {
          const vc = Number(it.vendaCodigo);
          if (dataVenda.has(vc)) {
            const arr = porVenda.get(vc) || [];
            arr.push(it);
            porVenda.set(vc, arr);
          } else if (pendentesAnteriores.has(it)) {
            itensOrfaos++; // já esperou um dia: descarta
          } else {
            pendentes.push(it);
          }
        }
      }
      const rowsItens: any[] = [];
      for (const [vc, arr] of porVenda) {
        arr.forEach((it, idx) => {
          const linha = linhaItem(chaveApiId, empresaCodigo, vc, it, idx, dataVenda.get(vc), agora);
          if (linha) rowsItens.push(linha);
        });
      }
      await upsertLotes(supabase, 'cci_webposto_venda_item', rowsItens,
        'chave_api_id,empresa_codigo,venda_codigo,item_sequencia', `upsert item ${dia}`);
      cont.itens += rowsItens.length;

      // ── f) Dia completo
      const vendasSemItens = rowsVenda.filter(r => r.cancelada === 'N' && !porVenda.has(Number(r.venda_codigo))).length;
      {
        const { error } = await supabase.from('cci_webposto_sync_dia').upsert({
          chave_api_id: chaveApiId, empresa_codigo: empresaCodigo, data: dia,
          status: 'ok', vendas: rowsVenda.length, itens: rowsItens.length,
          vendas_sem_itens: vendasSemItens, job_id: jobId,
          sincronizado_em: agoraIso(), atualizado_em: agoraIso(),
        }, { onConflict: 'chave_api_id,empresa_codigo,data' });
        if (error) throw new Error(`fechar dia ${dia}: ${error.message}`);
      }

      cont.diasFeitos++;
      dia = proximoDia(dia);
      await supabase.from('cci_webposto_sync_job').update({
        cursor_data: dia <= diaFinal ? dia : null,
        dias_feitos: cont.diasFeitos,
        ultimo_progresso_em: agoraIso(),
        vendas_inseridas: cont.vendas,
        itens_inseridos: cont.itens,
        vendas_canceladas_marcadas: cont.canceladas,
      }).eq('id', jobId);

      // ── g) Orçamento de tempo: devolve o restante para a fila.
      if (dia <= diaFinal && Date.now() - inicio > ORCAMENTO_MS) {
        await supabase.from('cci_webposto_sync_job').update({ status: 'aguardando' }).eq('id', jobId);
        return json({ ok: true, job_id: jobId, parcial: true, proximo_dia: dia, dias_feitos: cont.diasFeitos, avisos });
      }
    }

    // ── 3) Fecha job e config
    await supabase.from('cci_webposto_sync_job')
      .update({
        status: 'ok',
        concluido_em: agoraIso(),
        cursor_data: null,
        erro_mensagem: avisos.length ? `Avisos: ${avisos.join(' | ')}`.slice(0, 1000) : null,
      })
      .eq('id', jobId);

    // ultima_data_sync nunca volta para trás (um reparo antigo não "atrasa" a empresa).
    const { data: cfgAtual } = await supabase.from('cci_webposto_sync_config')
      .select('ultima_data_sync')
      .eq('chave_api_id', chaveApiId).eq('empresa_codigo', empresaCodigo)
      .maybeSingle();
    const ultima = cfgAtual?.ultima_data_sync && String(cfgAtual.ultima_data_sync) > diaFinal
      ? cfgAtual.ultima_data_sync : diaFinal;
    await supabase.from('cci_webposto_sync_config').upsert({
      chave_api_id: chaveApiId,
      empresa_codigo: empresaCodigo,
      ultima_sync_em: agoraIso(),
      ultima_data_sync: ultima,
      status: 'ok',
      erro_mensagem: null,
    }, { onConflict: 'chave_api_id,empresa_codigo' });

    return json({
      ok: true, job_id: jobId,
      dias: cont.diasFeitos,
      vendas_inseridas: cont.vendas,
      itens_inseridos: cont.itens,
      vendas_canceladas_marcadas: cont.canceladas,
      itens_orfaos_descartados: itensOrfaos + pendentes.length,
      avisos,
    });
  } catch (err) {
    // Falha "normal" (Quality fora, erro de banco): volta para a fila de onde
    // parou até MAX_TENTATIVAS; o dia em andamento continua 'incompleto'.
    const msg = err instanceof Error ? err.message : String(err);
    const tentativas = (Number(job.tentativas) || 0) + 1;
    const desiste = tentativas >= MAX_TENTATIVAS;
    await supabase.from('cci_webposto_sync_job')
      .update({
        status: desiste ? 'erro' : 'aguardando',
        concluido_em: desiste ? agoraIso() : null,
        tentativas,
        erro_mensagem: (desiste ? msg : `Tentativa ${tentativas} de ${MAX_TENTATIVAS} falhou: ${msg}`).slice(0, 1000),
        vendas_inseridas: cont.vendas,
        itens_inseridos: cont.itens,
        vendas_canceladas_marcadas: cont.canceladas,
      })
      .eq('id', jobId);
    if (desiste) {
      await supabase.from('cci_webposto_sync_config').upsert({
        chave_api_id: chaveApiId, empresa_codigo: empresaCodigo,
        status: 'erro', erro_mensagem: msg.slice(0, 500),
      }, { onConflict: 'chave_api_id,empresa_codigo' });
    }
    return json({ error: 'Falha ao sincronizar', detail: msg, job_id: jobId, vai_tentar_de_novo: !desiste }, 502);
  }
});
