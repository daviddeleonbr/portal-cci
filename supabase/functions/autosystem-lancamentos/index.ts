// ============================================================
// Edge Function: autosystem-lancamentos
//
// Retorna lançamentos do `movto` cujo `conta_debitar` OU
// `conta_creditar` esteja em uma lista de contas informada. Usado
// pelo RelatorioDRE Autosystem para popular as contas mapeadas em
// `mapeamento_manual_contas` (receitas e despesas).
//
// Body:
//   - rede_id: uuid
//   - empresa_codigos: bigint[]
//   - data_de / data_ate: YYYY-MM-DD
//   - contas_codigos: string[]  (códigos do plano de contas Autosystem)
//
// Cada linha retornada vem com `lado: 'debito' | 'credito' | 'ambos'`
// indicando em qual dos lados a conta foi encontrada (orienta o sinal
// no front: + p/ credito, − p/ debito).
// ============================================================

// deno-lint-ignore-file no-explicit-any
import { serve } from 'https://deno.land/std@0.224.0/http/server.ts';
import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { obterRede, executarQuery, decodeRowText, autorizarAcesso } from '../_shared/autosystem-query.ts';

const corsHeaders = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers':
    'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

function json(body: unknown, status = 200) {
  const replacer = (_k: string, v: unknown) => {
    if (typeof v === 'bigint') {
      return v <= BigInt(Number.MAX_SAFE_INTEGER) && v >= BigInt(Number.MIN_SAFE_INTEGER)
        ? Number(v)
        : v.toString();
    }
    return v;
  };
  return new Response(JSON.stringify(body, replacer), {
    status,
    headers: { ...corsHeaders, 'Content-Type': 'application/json' },
  });
}

const TEXT_COLUMNS = new Set([
  'motivo_nome', 'debito_nome', 'credito_nome',
  'pessoa_nome', 'documento', 'obs',
  'usuario', 'usuario_nome', 'responsavel_nome',
]);

serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: corsHeaders });
  if (req.method !== 'POST') return json({ error: 'Método não permitido' }, 405);

  let body: {
    rede_id?: string;
    empresa_codigos?: (string | number)[];
    data_de?: string;
    data_ate?: string;
    contas_codigos?: string[];
    resumo?: boolean;
    caixas?: boolean;
  };
  try {
    body = await req.json();
  } catch {
    return json({ error: 'Body JSON inválido' }, 400);
  }

  const { rede_id: redeId, empresa_codigos: empresaCodigos, data_de, data_ate, contas_codigos, resumo, caixas } = body;
  if (!redeId) return json({ error: 'rede_id é obrigatório' }, 400);
  if (!Array.isArray(empresaCodigos) || empresaCodigos.length === 0) {
    return json({ error: 'empresa_codigos deve ser um array não-vazio' }, 400);
  }
  if (!data_de || !data_ate) {
    return json({ error: 'data_de e data_ate são obrigatórios' }, 400);
  }
  if (!resumo && !caixas && (!Array.isArray(contas_codigos) || contas_codigos.length === 0)) {
    // Nada mapeado → retorna vazio (sem precisar consultar o Autosystem)
    return json({ lancamentos: [] });
  }

  const supabaseUrl = Deno.env.get('SUPABASE_URL');
  const serviceKey = Deno.env.get('SUPABASE_SERVICE_ROLE_KEY');
  if (!supabaseUrl || !serviceKey) {
    return json({ error: 'SUPABASE_URL/SUPABASE_SERVICE_ROLE_KEY não configurados' }, 500);
  }

  const supabase = createClient(supabaseUrl, serviceKey, {
    auth: { persistSession: false },
  });

  try {
    // Rede + empresas_permitidas (usuário restrito só consulta as empresas liberadas).
    await autorizarAcesso(supabase, req, redeId, { empresasCodigos: Array.isArray(empresaCodigos) ? empresaCodigos : [], exigirEmpresas: true });
    const rede = await obterRede(supabase, redeId);

    // Normaliza códigos como TEXT (campo `conta_debitar`/`conta_creditar` em
    // `movto` é varchar/text com formato "1.1.2.001").
    const codigos = (contas_codigos || []).map(c => String(c));
    const empresasNum = (empresaCodigos || []).map(e => Number(e)).filter(n => Number.isFinite(n));

    // ── Modo RESUMO: totais por conta de TODAS as contas com movimento no
    //    período (sem filtro de mapeamento). Usado pela seção "Contas não
    //    mapeadas" do DRE para listar tudo que não está vinculado a um grupo.
    if (resumo) {
      const sqlResumo = `
        select
          btrim(t.conta_codigo)                                 as codigo,
          convert_to(coalesce(c.nome, ''), 'LATIN1')            as nome,
          sum(case when t.tipo = 'D' then m.valor else 0 end)   as total_debito,
          sum(case when t.tipo = 'C' then m.valor else 0 end)   as total_credito,
          count(*)                                              as qtd
        from movto m
        cross join lateral (values ('D'::text, m.conta_debitar), ('C'::text, m.conta_creditar)) as t(tipo, conta_codigo)
        left join conta c on c.codigo = t.conta_codigo
        where m.empresa = any($1::bigint[])
          and m.data between $2 and $3
          and t.conta_codigo is not null
          and btrim(t.conta_codigo) <> ''
        group by btrim(t.conta_codigo), c.nome
        order by 1
      `;
      const rowsResumo = await executarQuery(rede, sqlResumo, [empresasNum, data_de, data_ate], { encoding: 'SQL_ASCII' });
      const contas = rowsResumo.map((row) => {
        const out = decodeRowText(row, new Set(['nome']), 'windows-1252');
        return {
          codigo: String(out.codigo ?? '').trim(),
          nome: out.nome ?? '',
          total_debito: Number(out.total_debito ?? 0),
          total_credito: Number(out.total_credito ?? 0),
          qtd: Number(out.qtd ?? 0),
        };
      });
      return json({ resumoContas: contas });
    }

    // ── Modo CAIXAS: todos os movtos em que um dos lados é conta de caixa/PDV
    //    (1.1.2.*). Usado pela planilha "Movimentos dos caixas" da Conciliação
    //    de Caixas. A conta exibida é a CONTRAPARTIDA do caixa; o valor sai
    //    com sinal (+ entrada no caixa / − saída). Transferência entre dois
    //    caixas: conta = caixa creditado, valor positivo (entrada no debitado).
    if (caixas) {
      const sqlCaixas = `
        select
          m.data,
          to_char(m.hora, 'HH24:MI:SS')                          as hora,
          m.valor,
          (m.conta_debitar like '1.1.2%')                       as entrada,
          convert_to(coalesce(mm.nome, ''), 'LATIN1')           as motivo_nome,
          convert_to(coalesce(case when m.conta_debitar like '1.1.2%' then cc.nome else cd.nome end, ''), 'LATIN1') as conta_nome,
          convert_to(coalesce(m.documento::text, ''), 'LATIN1') as documento,
          convert_to(coalesce(m.usuario::text, ''), 'LATIN1')   as usuario,
          convert_to(coalesce(pf.nome::text, ''),   'LATIN1')   as usuario_nome,
          convert_to(coalesce(pr.nome::text, ''),   'LATIN1')   as responsavel_nome,
          m.grid                                                as lancamento_id
        from movto m
        left join conta         cd on cd.codigo = m.conta_debitar
        left join conta         cc on cc.codigo = m.conta_creditar
        left join motivo_movto  mm on mm.grid   = m.motivo
        left join usuario       u  on u.nome    = m.usuario
        left join pessoa        pf on pf.grid   = u.pessoa
        left join caixa         cx on cx.empresa = m.empresa and cx.data = m.data and cx.turno = m.turno
                                  and cx.conta = case when m.conta_debitar like '1.1.2%'
                                                      then m.conta_debitar else m.conta_creditar end
        left join pessoa        pr on pr.grid   = cx.pessoa
        where m.empresa = any($1::bigint[])
          and m.data between $2 and $3
          and (m.conta_debitar like '1.1.2%' or m.conta_creditar like '1.1.2%')
        order by m.data, m.hora, m.grid
      `;
      const rowsCx = await executarQuery(rede, sqlCaixas, [empresasNum, data_de, data_ate], { encoding: 'SQL_ASCII' });
      const movtos = rowsCx.map((row) => {
        const out = decodeRowText(row, new Set(['motivo_nome', 'conta_nome', 'documento', 'usuario', 'usuario_nome', 'responsavel_nome']), 'windows-1252');
        const v = Number(out.valor ?? 0);
        const entrada = out.entrada === true || out.entrada === 't';
        return {
          lancamento_id: out.lancamento_id,
          data: out.data,
          hora: out.hora ?? '',
          motivo: out.motivo_nome ?? '',
          conta: out.conta_nome ?? '',
          documento: out.documento ?? '',
          // Quem lançou; sem usuário (frentista), cai pro responsável do PDV/turno
          funcionario: out.usuario_nome || out.responsavel_nome || out.usuario || '',
          valor: entrada ? v : -v,
        };
      });
      return json({ movtos });
    }

    const sql = `
      select
        m.empresa,
        m.data,
        m.turno,
        m.valor,
        m.conta_debitar                                       as debito_codigo,
        convert_to(coalesce(cd.nome, ''), 'LATIN1')           as debito_nome,
        m.conta_creditar                                      as credito_codigo,
        convert_to(coalesce(cc.nome, ''), 'LATIN1')           as credito_nome,
        m.motivo                                              as motivo_codigo,
        convert_to(coalesce(mm.nome, ''), 'LATIN1')           as motivo_nome,
        m.pessoa                                              as pessoa_codigo,
        convert_to(coalesce(p.nome,  ''), 'LATIN1')           as pessoa_nome,
        convert_to(coalesce(m.documento::text, ''), 'LATIN1') as documento,
        convert_to(coalesce(m.obs::text, ''),       'LATIN1') as obs,
        -- Funcionário: quem lançou (movto.usuario = login) → usuario → pessoa.nome
        convert_to(coalesce(m.usuario::text, ''), 'LATIN1')   as usuario,
        convert_to(coalesce(pf.nome::text, ''),   'LATIN1')   as usuario_nome,
        -- Responsável pelo PDV/turno: caixa (empresa, data, turno, conta do PDV
        -- = contrapartida do cartão em conta_creditar) → pessoa.nome. Preenche
        -- quando o lançamento não tem usuário (frentista não é o responsável).
        convert_to(coalesce(pr.nome::text, ''),   'LATIN1')   as responsavel_nome,
        m.grid                                                as lancamento_id
      from movto m
      left join conta         cd on cd.codigo = m.conta_debitar
      left join conta         cc on cc.codigo = m.conta_creditar
      left join pessoa        p  on p.grid    = m.pessoa
      left join motivo_movto  mm on mm.grid   = m.motivo
      left join usuario       u  on u.nome    = m.usuario
      left join pessoa        pf on pf.grid   = u.pessoa
      left join caixa         cx on cx.empresa = m.empresa and cx.data = m.data
                                and cx.turno = m.turno and cx.conta = m.conta_creditar
      left join pessoa        pr on pr.grid   = cx.pessoa
      where m.empresa = any($1::bigint[])
        and m.data between $2 and $3
        and (m.conta_debitar  = any($4::text[])
          or m.conta_creditar = any($4::text[]))
      order by m.data, m.grid
    `;

    const result = await executarQuery(rede, sql, [empresasNum, data_de, data_ate, codigos], { encoding: 'SQL_ASCII' });

    const codigoSet = new Set(codigos);
    const linhas = result.map((row) => {
      const out = decodeRowText(row, TEXT_COLUMNS, 'windows-1252');
      // Anota o lado em que a conta mapeada aparece
      const isDeb = codigoSet.has(String(out.debito_codigo ?? ''));
      const isCre = codigoSet.has(String(out.credito_codigo ?? ''));
      out.lado = isDeb && isCre ? 'ambos' : isDeb ? 'debito' : 'credito';
      return out;
    });

    return json({ lancamentos: linhas });
  } catch (err) {
    return json(
      {
        error: 'Falha ao consultar o servidor Autosystem',
        detail: err instanceof Error ? err.message : String(err),
      },
      502,
    );
  }
});
