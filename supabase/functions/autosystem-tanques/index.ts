// ============================================================
// Edge Function: autosystem-tanques
//
// Tanques de combustível de UMA empresa, com o produto de cada um. Usada na nota
// fiscal do cliente (litros por tanque — migration 278, D43).
//
// No Autosystem o tanque é um `deposito` com produto fixo (deposito.produto); os
// depósitos da loja não têm. Só ativos (flag 'A').
//   deposito.empresa = empresa.grid = clientes.empresa_codigo (NÃO é empresa.codigo)
//
// Só CONSULTA (SELECT). Autorização: autorizarAcesso com 'notas_fiscais' e a empresa.
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import {
  obterRede, executarQuery, decodeRowText, autorizarAcesso,
  RedeNaoAutorizadaError, PermissaoNegadaError, EmpresaNaoAutorizadaError,
} from '../_shared/autosystem-query.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  const replacer = (_k: string, v: unknown) => {
    if (typeof v === 'bigint') {
      return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER)
        ? Number(v) : v.toString();
    }
    return v;
  };
  return new Response(JSON.stringify(body, replacer), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const TEXT_COLUMNS = new Set(['nome', 'produto_nome']);

const SQL_TANQUES = `
  select
    d.grid,
    d.codigo,
    convert_to(coalesce(d.nome, ''), 'LATIN1') as nome,
    d.capacidade,
    d.produto,
    p.codigo                                   as produto_codigo,
    convert_to(coalesce(p.nome, ''), 'LATIN1') as produto_nome,
    p.codigo_barra                             as produto_codigo_barra
  from deposito d
  join produto p on p.grid = d.produto
  where d.empresa = $1::bigint
    and d.flag = 'A'
    and p.flag = 'A'
  order by d.codigo
  limit 100
`;

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST')    return json({ error: 'Método não permitido' }, 405);

  let body: { rede_id?: string; empresa_codigo?: string | number };
  try { body = await req.json(); } catch { return json({ error: 'Body JSON inválido' }, 400); }

  const redeId = body.rede_id;
  const empresa = Number(body.empresa_codigo);
  if (!redeId) return json({ error: 'rede_id é obrigatório' }, 400);
  if (!Number.isSafeInteger(empresa) || empresa <= 0) return json({ error: 'empresa_codigo é obrigatório' }, 400);

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey  = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados' }, 500);
  }
  const supabase = createClient(supabaseUrl, serviceKey, { auth: { persistSession: false } });

  try {
    await autorizarAcesso(supabase, req, redeId, {
      permissoes: ['notas_fiscais'], empresasCodigos: [empresa], exigirEmpresas: true,
    });
    const rede = await obterRede(supabase, redeId);
    const linhas = await executarQuery(rede, SQL_TANQUES, [empresa], { encoding: 'SQL_ASCII' });
    return json({ tanques: linhas.map((l: any) => decodeRowText(l, TEXT_COLUMNS, 'windows-1252')) });
  } catch (err) {
    if (err instanceof RedeNaoAutorizadaError || err instanceof PermissaoNegadaError || err instanceof EmpresaNaoAutorizadaError) {
      return json({ error: err.message }, 403);
    }
    return json(
      { error: 'Falha ao consultar o servidor Autosystem', detail: err instanceof Error ? err.message : String(err) },
      502,
    );
  }
});
