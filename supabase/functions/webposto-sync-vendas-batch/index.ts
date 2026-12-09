// ============================================================
// Edge Function: webposto-sync-vendas-batch
//
// Orquestrador do cron noturno. Para cada empresa das redes com
// cci_webposto_sync_config_rede.ativo = true, ENFILEIRA um job com a janela
// [hoje-7d ... hoje]; o tick do servidor (migration 258) despacha os workers
// (máx. 3 ao mesmo tempo). Também pede a verificação de dias incompletos, que
// cria jobs de reparo para dias antigos com venda sem item.
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { ehServidorOuAdmin } from '../_shared/autorizar-servidor.ts';
import { hojeBR } from '../_shared/dataBR.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

// Janela FIXA do cron noturno: SEMPRE últimos 7 dias. Não estendemos
// automaticamente pra cobrir gaps (mesmo se ultima_data_sync for antiga).
// Dias antigos que ficaram incompletos (até 90 dias) são refeitos pela
// verificação (jobs 'reparo', migration 258); histórico maior continua no
// backfill manual (/admin/webposto-sync). Mantendo a janela fixa, cada
// execução do cron é previsível em tempo e volume.
const OVERLAP_DIAS = 7;

function json(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

function isoDateOffset(deltaDias: number): string {
  return hojeBR(deltaDias); // fuso do Brasil
}

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST')    return json({ error: 'Método não permitido' }, 405);
  // Só cron/servidor (service_role) ou admin logado — antes qualquer chamador
  // com a anon key disparava a rotina pra todas as redes.
  if (!(await ehServidorOuAdmin(req))) return json({ error: 'Não autorizado' }, 403);

  const supaUrl = Deno.env.get('SUPABASE_URL');
  const supaKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supaUrl || !supaKey) return json({ error: 'SUPABASE_URL/SERVICE_ROLE_KEY não configurados' }, 500);
  const supabase = createClient(supaUrl, supaKey, { auth: { persistSession: false } });

  // 1) Pega as REDES ativas
  const { data: redes, error: errRedes } = await supabase
    .from('cci_webposto_sync_config_rede')
    .select('chave_api_id')
    .eq('ativo', true);
  if (errRedes) return json({ error: 'Falha ao listar redes ativas', detail: errRedes.message }, 500);
  const redeIds = (redes || []).map(r => r.chave_api_id);
  if (redeIds.length === 0) return json({ ok: true, total: 0, resultados: [] });

  // 2) Lista todas as empresas das redes ativas
  const { data: empresasAll, error: errEmp } = await supabase
    .from('empresas_api')
    .select('chave_api_id, empresa_codigo')
    .in('chave_api_id', redeIds);
  if (errEmp) return json({ error: 'Falha ao listar empresas das redes', detail: errEmp.message }, 500);
  const empresas = empresasAll || [];

  const dataAte = isoDateOffset(0);
  const dataDe = isoDateOffset(-OVERLAP_DIAS);

  // ESTRATÉGIA (migration 258): o orquestrador só ENFILEIRA. Cria 1 job
  // 'aguardando' por empresa e quem despacha é o tick do servidor
  // (cci_webposto_sync_tick, pg_cron a cada minuto), no máximo 3 workers ao
  // mesmo tempo. Antes disparava as 13 empresas juntas via pg_net e as grandes
  // morriam por limite de recurso (546).

  // Não duplica: empresa que já tem job do cron na fila/rodando fica de fora.
  const { data: ativos } = await supabase
    .from('cci_webposto_sync_job')
    .select('chave_api_id, empresa_codigo')
    .eq('tipo', 'cron_diario')
    .in('status', ['aguardando', 'rodando']);
  const jaNaFila = new Set((ativos || []).map(a => `${a.chave_api_id}|${a.empresa_codigo}`));

  const jobsParaCriar = empresas
    .filter(emp => !jaNaFila.has(`${emp.chave_api_id}|${emp.empresa_codigo}`))
    .map(emp => ({
      chave_api_id: emp.chave_api_id,
      empresa_codigo: emp.empresa_codigo,
      tipo: 'cron_diario',
      data_de: dataDe,
      data_ate: dataAte,
      status: 'aguardando',
    }));

  let jobsCriados = 0;
  if (jobsParaCriar.length > 0) {
    const { data, error: errCria } = await supabase
      .from('cci_webposto_sync_job')
      .insert(jobsParaCriar)
      .select('id');
    if (errCria) return json({ error: 'Falha ao criar jobs', detail: errCria.message }, 500);
    jobsCriados = data?.length || 0;
  }

  // Marca as redes em andamento ('rodando' não existe na check da tabela — a
  // gravação falhava calada e a rede ficava 'pendente' para sempre). O tick
  // fecha o status (ok/parcial/erro) quando os jobs terminam.
  const agora = new Date().toISOString();
  for (const redeId of redeIds) {
    await supabase.from('cci_webposto_sync_config_rede').upsert({
      chave_api_id: redeId,
      ultima_sync_em: agora,
      status: 'em_progresso',
      erro_mensagem: null,
    }, { onConflict: 'chave_api_id' });
  }

  // Pede a verificação de dias incompletos (roda no tick, sem o timeout do
  // PostgREST) e acorda a fila agora, sem esperar o próximo minuto.
  const { error: errVerif } = await supabase.rpc('cci_webposto_sync_solicitar_verificacao', { p_dias: 90 });
  const { data: tick, error: errTick } = await supabase.rpc('cci_webposto_sync_tick', { p_verificar: false });

  return json({
    ok: true,
    jobs_criados: jobsCriados,
    ja_na_fila: jaNaFila.size,
    redes_ativas: redeIds.length,
    empresas_alvo: empresas.length,
    disparados_agora: tick?.disparados ?? 0,
    avisos: [errVerif?.message, errTick?.message].filter(Boolean),
    mensagem: 'Jobs na fila. O servidor processa até 3 empresas por vez — acompanhe pelo histórico.',
  });
});
